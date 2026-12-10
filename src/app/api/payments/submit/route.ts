import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyRequestUser } from '@/lib/auth/server';
import { DepositWorkflowError, submitDepositProof } from '@/lib/payments/depositWorkflow';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { orderId, utr, screenshotUrl } = await req.json();

    const result = await submitDepositProof(adminDb, {
      userId,
      orderId,
      utr,
      screenshotUrl,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Payment submit error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof DepositWorkflowError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    if (error.message === 'Unauthorized') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
