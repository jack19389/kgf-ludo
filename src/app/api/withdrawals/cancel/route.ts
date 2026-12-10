import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { requestId } = await req.json();

    if (!requestId) {
      return NextResponse.json({ error: 'Request ID is required' }, { status: 400 });
    }

    const result = await adminDb.runTransaction(async (transaction) => {
      const requestRef = adminDb.collection('withdrawRequests').doc(requestId);
      const requestDoc = await transaction.get(requestRef);

      if (!requestDoc.exists) {
        throw new Error('Withdrawal request not found');
      }

      const requestData = requestDoc.data()!;

      if (requestData.userId !== userId) {
        throw new Error('Unauthorized: You can only cancel your own withdrawal requests');
      }

      if (requestData.status === 'CANCELLED') {
        return { success: true, message: 'Withdrawal is already cancelled' };
      }

      if (requestData.status !== 'PENDING') {
        throw new Error(`Cannot cancel a withdrawal that is currently ${requestData.status}`);
      }

      transaction.update(requestRef, {
        status: 'CANCELLED',
        cancelledAt: Date.now()
      });

      return { success: true, message: 'Withdrawal request cancelled successfully' };
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Cancel withdrawal error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json({ error: error.message || 'Failed to cancel withdrawal' }, { status: 500 });
  }
}

