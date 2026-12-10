import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyRequestUser } from '@/lib/auth/server';
import { cancelDepositOrder, DepositWorkflowError } from '@/lib/payments/depositWorkflow';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { orderId } = await req.json();

    const result = await cancelDepositOrder(adminDb, { userId, orderId });
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Cancel payment error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof DepositWorkflowError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message || 'Failed to cancel payment' }, { status: 500 });
  }
}
