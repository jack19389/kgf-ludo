import { NextRequest, NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { ServerConfigError } from '@/lib/firebase/admin';
import { inspectImageBuffer } from '@/lib/matches/antifraud';

cloudinary.config({
  cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || 'ludo1972',
  api_key: process.env.CLOUDINARY_API_KEY || '652245734956822',
  api_secret: process.env.CLOUDINARY_API_SECRET || 'GXjfy1l2VJiOf6W9tmZX5yv1cXw',
  secure: true,
});

function parseBase64DataUri(raw: string): { buffer: Buffer; declaredMime?: string } {
  const match = raw.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (match) {
    return {
      declaredMime: match[1],
      buffer: Buffer.from(match[2], 'base64'),
    };
  }
  return { buffer: Buffer.from(raw, 'base64') };
}

export async function POST(req: NextRequest) {
  try {
    await verifyRequestUser(req);
    const contentType = req.headers.get('content-type') || '';

    let buffer: Buffer;
    let declaredMime: string | undefined;
    let folder = 'kgf_ludo/match_proofs';

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      const purpose = formData.get('purpose');
      if (purpose === 'profile') {
        folder = 'kgf_ludo/profile_photos';
      }
      if (!file) {
        return NextResponse.json({ error: 'No image file provided' }, { status: 400 });
      }
      declaredMime = file.type || undefined;
      const arrayBuffer = await file.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
    } else {
      const body = await req.json();
      if (body.purpose === 'profile') {
        folder = 'kgf_ludo/profile_photos';
      }
      const rawData = body.image || body.file;
      if (!rawData || typeof rawData !== 'string') {
        return NextResponse.json({ error: 'No image data provided' }, { status: 400 });
      }
      const parsed = parseBase64DataUri(rawData);
      buffer = parsed.buffer;
      declaredMime = parsed.declaredMime;
    }

    const inspection = inspectImageBuffer(buffer, { declaredMime });
    if (!inspection.valid || !inspection.mimeType) {
      return NextResponse.json(
        { error: inspection.error || 'Invalid image file' },
        { status: 400 }
      );
    }

    const base64Data = buffer.toString('base64');
    const dataUri = `data:${inspection.mimeType};base64,${base64Data}`;

    const uploadRes = await cloudinary.uploader.upload(dataUri, {
      folder,
      resource_type: 'image',
    });

    return NextResponse.json({
      success: true,
      url: uploadRes.secure_url,
      publicId: uploadRes.public_id,
      fileHash: inspection.sha256,
      mimeType: inspection.mimeType,
      byteSize: inspection.byteSize,
      width: inspection.width || uploadRes.width || null,
      height: inspection.height || uploadRes.height || null,
      flags: inspection.flags,
    });
  } catch (error: any) {
    console.error('[Upload API] Error uploading screenshot:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json({ error: error.message || 'Image upload failed' }, { status: 500 });
  }
}
