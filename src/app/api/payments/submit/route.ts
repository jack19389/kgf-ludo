import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { orderId, utr, screenshotUrl } = await req.json();

    if (!orderId) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }
    

    const result = await adminDb.runTransaction(async (transaction) => {
      const paymentRef = adminDb.collection('paymentRequests').doc(orderId);
      const paymentDoc = await transaction.get(paymentRef);

      if (!paymentDoc.exists) {
        throw new Error('Payment request not found');
      }

      const data = paymentDoc.data()!;

      // Security: Only the user who created it can submit it
      if (data.userId !== userId) {
        throw new Error('Unauthorized');
      }

      if (data.status !== 'PENDING') {
        throw new Error(`Cannot submit proof. Payment is currently ${data.status}`);
      }

      transaction.update(paymentRef, {
        utr: utr || null,
        screenshotUrl: screenshotUrl || null,
        submittedAt: Date.now(),
        status: 'AWAITING_ADMIN',
        paymentStatus: 'USER_CLAIMED_PAID',
        userSubmittedAt: Date.now()
      });

      return true;
    });

    return NextResponse.json({ success: true });

  } catch (error: any) {
    console.error('Payment submit error:', error);
    if (error.message === 'Unauthorized') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
