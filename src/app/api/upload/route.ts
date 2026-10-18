import { NextRequest, NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { verifyRequestUser } from '@/lib/auth/server';

cloudinary.config({
  cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || 'ludo1972',
  api_key: process.env.CLOUDINARY_API_KEY || '652245734956822',
  api_secret: process.env.CLOUDINARY_API_SECRET || 'GXjfy1l2VJiOf6W9tmZX5yv1cXw',
  secure: true,
});

export async function POST(req: NextRequest) {
  try {
    await verifyRequestUser(req);
    const contentType = req.headers.get('content-type') || '';

    let fileToUpload: string;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File;
      if (!file) {
        return NextResponse.json({ error: 'No image file provided' }, { status: 400 });
      }

      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const base64Data = buffer.toString('base64');
      const mimeType = file.type || 'image/png';
      fileToUpload = `data:${mimeType};base64,${base64Data}`;
    } else {
      const body = await req.json();
      fileToUpload = body.image || body.file;
      if (!fileToUpload) {
        return NextResponse.json({ error: 'No image data provided' }, { status: 400 });
      }
    }

    const uploadRes = await cloudinary.uploader.upload(fileToUpload, {
      folder: 'kgf_ludo/match_proofs',
      resource_type: 'image',
    });

    return NextResponse.json({ 
      success: true, 
      url: uploadRes.secure_url,
      publicId: uploadRes.public_id
    });
  } catch (error: any) {
    console.error('[Upload API] Error uploading match screenshot:', error);
    return NextResponse.json({ error: error.message || 'Image upload failed' }, { status: 500 });
  }
}
