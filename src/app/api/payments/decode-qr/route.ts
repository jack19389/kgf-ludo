import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { adminDb } from '@/lib/firebase/admin';
import { v2 as cloudinary } from 'cloudinary';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { 
  MultiFormatReader, 
  BinaryBitmap, 
  HybridBinarizer, 
  DecodeHintType, 
  BarcodeFormat 
} from '@zxing/library';

cloudinary.config({
  cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || 'ludo1972',
  api_key: process.env.CLOUDINARY_API_KEY || '652245734956822',
  api_secret: process.env.CLOUDINARY_API_SECRET || 'GXjfy1l2VJiOf6W9tmZX5yv1cXw',
  secure: true,
});

function decodeFromRawPixels(data: Buffer, width: number, height: number): string | null {
  // 1. Try jsQR
  try {
    const clamped = new Uint8ClampedArray(data);
    const code = jsQR(clamped, width, height, { inversionAttempts: 'attemptBoth' });
    if (code && code.data) return code.data;
  } catch (e) {}

  // 2. Try ZXing HybridBinarizer
  try {
    const len = width * height;
    const luminances = new Uint8ClampedArray(len);
    for (let i = 0; i < len; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      luminances[i] = ((r * 19595 + g * 38469 + b * 7472) >> 16);
    }

    const lumSource = {
      getRow: (y: number, r: Uint8ClampedArray | null) => {
        const offset = y * width;
        const row = r || new Uint8ClampedArray(width);
        for (let x = 0; x < width; x++) row[x] = luminances[offset + x];
        return row;
      },
      getMatrix: () => luminances,
      getWidth: () => width,
      getHeight: () => height,
      isCropSupported: () => false,
      isRotateSupported: () => false,
      crop: () => lumSource,
      invert: () => lumSource
    };

    const bitmap = new BinaryBitmap(new HybridBinarizer(lumSource as any));
    const reader = new MultiFormatReader();
    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE]);
    hints.set(DecodeHintType.TRY_HARDER, true);
    reader.setHints(hints);
    const result = reader.decode(bitmap);
    if (result && result.getText()) return result.getText();
  } catch (e) {}

  return null;
}

async function scanBufferMultiPass(inputBuffer: Buffer): Promise<{ text: string; pass: string } | null> {
  const meta = await sharp(inputBuffer).metadata();
  const origW = meta.width || 1000;
  const origH = meta.height || 1000;

  // Pass 1: Standard normalized 800px resize (for standard cropped QRs)
  try {
    const { data, info } = await sharp(inputBuffer)
      .resize(800, 800, { fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    
    const text = decodeFromRawPixels(data, info.width, info.height);
    if (text) return { text, pass: 'Direct 800px' };
  } catch (e) {}

  // Pass 2: Smart Mobile Screenshot Slices (PhonePe, Paytm, Google Pay, BHIM)
  // In 99% of phone screenshots (aspect ratio > 1.2), the QR code is in the upper 15% to 65% of the screen.
  const isTall = origH > origW * 1.15;
  const boxSizes = isTall ? [Math.round(origW * 0.92), Math.round(origW * 0.80)] : [Math.round(Math.min(origW, origH) * 0.85)];
  const topOffsets = isTall 
    ? [0.08, 0.14, 0.20, 0.26, 0.32, 0.38, 0.45, 0.52] 
    : [0.05, 0.15, 0.25];

  for (const boxSize of boxSizes) {
    const left = Math.max(0, Math.round((origW - boxSize) / 2));
    for (const topPct of topOffsets) {
      const top = Math.round(origH * topPct);
      if (top + boxSize <= origH) {
        try {
          const { data, info } = await sharp(inputBuffer)
            .extract({ left, top, width: boxSize, height: boxSize })
            .resize(650, 650)
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });

          const text = decodeFromRawPixels(data, info.width, info.height);
          if (text) return { text, pass: `Mobile Slice (${(topPct * 100).toFixed(0)}% top)` };
        } catch (e) {}
      }
    }
  }

  // Pass 3: Grayscale + Normalise + High-Contrast Binarization on Mobile Slices (Solves purple/blue backgrounds)
  for (const topPct of [0.12, 0.20, 0.28, 0.36]) {
    const boxSize = Math.round(Math.min(origW, origH) * 0.88);
    const left = Math.max(0, Math.round((origW - boxSize) / 2));
    const top = Math.round(origH * topPct);
    if (top + boxSize <= origH) {
      try {
        const { data, info } = await sharp(inputBuffer)
          .extract({ left, top, width: boxSize, height: boxSize })
          .resize(650, 650)
          .grayscale()
          .normalise()
          .threshold(128)
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });

        const text = decodeFromRawPixels(data, info.width, info.height);
        if (text) return { text, pass: `Binarized Slice (${(topPct * 100).toFixed(0)}% top)` };
      } catch (e) {}
    }
  }

  // Pass 4: Global Binarized Scan
  try {
    const { data, info } = await sharp(inputBuffer)
      .resize(800, 800, { fit: 'inside' })
      .grayscale()
      .normalise()
      .threshold(128)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const text = decodeFromRawPixels(data, info.width, info.height);
    if (text) return { text, pass: 'Global Binarized' };
  } catch (e) {}

  // Pass 5: Original resolution
  try {
    const { data, info } = await sharp(inputBuffer)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const text = decodeFromRawPixels(data, info.width, info.height);
    if (text) return { text, pass: 'Original Resolution' };
  } catch (e) {}

  return null;
}

function extractUpiDetails(text: string): { upiId: string; payeeName: string } {
  let upiId = "";
  let payeeName = "";

  // 1. Check pa= parameter (standard UPI URI)
  const paMatch = text.match(/[?&]pa=([^&]+)/i);
  if (paMatch && paMatch[1]) {
    upiId = decodeURIComponent(paMatch[1]).trim();
  }

  // 2. Check pn= parameter (Payee Name)
  const pnMatch = text.match(/[?&]pn=([^&]+)/i);
  if (pnMatch && pnMatch[1]) {
    payeeName = decodeURIComponent(pnMatch[1]).replace(/\+/g, " ").trim();
  }

  // 3. Fallback: Search for any UPI VPA / Handle pattern
  if (!upiId) {
    const vpaMatch = text.match(/[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z0-9]{2,32}/);
    if (vpaMatch) {
      upiId = vpaMatch[0].trim();
    }
  }

  return { upiId, payeeName };
}

export async function POST(req: NextRequest) {
  try {
    const adminId = await verifyRequestUser(req);
    const adminUser = await adminDb.collection('users').doc(adminId).get();
    if (adminUser.data()?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized. Admin only.' }, { status: 403 });
    }

    const contentType = req.headers.get('content-type') || '';
    let imageBuffer: Buffer;
    let base64ForUpload: string;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file') as File;
      if (!file) {
        return NextResponse.json({ error: 'No image file provided' }, { status: 400 });
      }

      const arrayBuffer = await file.arrayBuffer();
      imageBuffer = Buffer.from(arrayBuffer);
      const mimeType = file.type || 'image/png';
      base64ForUpload = `data:${mimeType};base64,${imageBuffer.toString('base64')}`;
    } else {
      const body = await req.json();
      const dataUrl = body.image || body.file;
      if (!dataUrl) {
        return NextResponse.json({ error: 'No image data provided' }, { status: 400 });
      }

      base64ForUpload = dataUrl;
      const base64Clean = dataUrl.replace(/^data:image\/\w+;base64,/, '');
      imageBuffer = Buffer.from(base64Clean, 'base64');
    }

    // 1. Run server-side multi-pass decode with sharp + jsQR + ZXing
    const scanResult = await scanBufferMultiPass(imageBuffer);

    let upiId = "";
    let payeeName = "";
    let rawText = "";

    if (scanResult && scanResult.text) {
      rawText = scanResult.text;
      const extracted = extractUpiDetails(rawText);
      upiId = extracted.upiId;
      payeeName = extracted.payeeName;
    }

    // 2. Upload to Cloudinary for permanent storage
    let uploadedUrl = base64ForUpload;
    try {
      const uploadRes = await cloudinary.uploader.upload(base64ForUpload, {
        folder: 'kgf_ludo/admin_qr',
        resource_type: 'image',
      });
      if (uploadRes.secure_url) {
        uploadedUrl = uploadRes.secure_url;
      }
    } catch (uploadErr) {
      console.warn('[Decode QR API] Cloudinary upload warning, using data URI:', uploadErr);
    }

    return NextResponse.json({
      success: true,
      found: !!upiId,
      upiId: upiId || '',
      payeeName: payeeName || '',
      rawText: rawText || '',
      pass: scanResult?.pass || null,
      qrImageUrl: uploadedUrl
    });

  } catch (error: any) {
    console.error('[Decode QR API] Error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json({ error: error.message || 'Failed to process QR image' }, { status: 500 });
  }
}
