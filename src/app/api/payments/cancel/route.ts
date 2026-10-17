import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';
import { FieldValue } from 'firebase-admin/firestore';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { orderId } = await req.json();

    if (!orderId) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }

    const result = await adminDb.runTransaction(async (transaction) => {
      const paymentRef = adminDb.collection('paymentRequests').doc(orderId);
      const paymentDoc = await transaction.get(paymentRef);

      if (!paymentDoc.exists) {
        throw new Error('Payment request not found');
      }

      const paymentData = paymentDoc.data()!;

      if (paymentData.userId !== userId) {
        throw new Error('Unauthorized: You can only cancel your own requests');
      }

      if (paymentData.status !== 'PENDING') {
        throw new Error(`Cannot cancel a request that is currently ${paymentData.status}`);
      }

      // Free up the active payment amount slot if it exists
      const amountKey = paymentData.paymentAmount.toFixed(2);
      const slotRef = adminDb.collection('activePaymentAmounts').doc(amountKey);
      const slotDoc = await transaction.get(slotRef);
      
      // Update the status to CANCELLED
      transaction.update(paymentRef, {
        status: 'CANCELLED',
        cancelledAt: Date.now()
      });

      if (slotDoc.exists) {
        const slotData = slotDoc.data();
        if (slotData?.orderId === orderId) {
          transaction.delete(slotRef);
        }
      }

      return { success: true, message: 'Request cancelled successfully' };
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Cancel payment error:', error);
    return NextResponse.json({ error: error.message || 'Failed to cancel payment' }, { status: 500 });
  }
}
