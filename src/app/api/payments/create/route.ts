import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import QRCode from 'qrcode';
import { createDepositOrder, DepositWorkflowError } from '@/lib/payments/depositWorkflow';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { amount } = await req.json();

    const payload = await createDepositOrder(adminDb, {
      userId,
      amount,
      generateQrDataUrl: (upiString) =>
        QRCode.toDataURL(upiString, {
          width: 360,
          margin: 2,
          color: {
            dark: '#000000',
            light: '#ffffff',
          },
          errorCorrectionLevel: 'M',
        }),
    });

    return NextResponse.json(payload);
  } catch (error: any) {
    console.error('Payment create error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof DepositWorkflowError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
