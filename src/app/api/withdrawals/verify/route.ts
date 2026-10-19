import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';

export async function POST(req: NextRequest) {
  try {
    const adminUid = await verifyRequestUser(req);
    const { requestId, action } = await req.json();

    if (!requestId || !action || !['APPROVE', 'REJECT'].includes(action)) {
      return NextResponse.json({ error: 'Invalid request data' }, { status: 400 });
    }

    // Check if caller is admin
    const adminRef = adminDb.collection('users').doc(adminUid);
    const adminDoc = await adminRef.get();
    if (!adminDoc.exists || adminDoc.data()?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Access Denied: Admin only' }, { status: 403 });
    }

    const requestRef = adminDb.collection('withdrawRequests').doc(requestId);

    await adminDb.runTransaction(async (transaction) => {
      const requestDoc = await transaction.get(requestRef);
      if (!requestDoc.exists) {
        throw new Error('Withdrawal request not found');
      }

      const requestData = requestDoc.data()!;
      if (requestData.status !== 'PENDING') {
        throw new Error(`Request has already been processed (${requestData.status})`);
      }

      const userRef = adminDb.collection('users').doc(requestData.userId);
      const userDoc = await transaction.get(userRef);
      
      if (!userDoc.exists) {
        throw new Error('User not found');
      }

      const userData = userDoc.data()!;

      if (action === 'APPROVE') {
        // Only deduct balance when approving since we don't lock balance on request creation yet
        if (userData.balance < requestData.amount) {
          throw new Error(`User does not have enough balance (Has: ${userData.balance}, Requested: ${requestData.amount})`);
        }
        
        transaction.update(userRef, {
          balance: userData.balance - requestData.amount
        });
        
        transaction.update(requestRef, {
          status: 'APPROVED',
          processedAt: Date.now(),
          processedBy: adminUid
        });
        
        // Also log a transaction for the user
        const txRef = adminDb.collection('coinTransactions').doc();
        transaction.set(txRef, {
          id: txRef.id,
          userId: requestData.userId,
          amount: -requestData.amount,
          balanceBefore: userData.balance,
          balanceAfter: userData.balance - requestData.amount,
          type: 'WITHDRAW',
          status: 'COMPLETED',
          referenceId: requestId,
          description: `Withdrawal Approved to ${requestData.method || 'UPI'}: ${requestData.paymentAddress || requestData.upiId || 'Account'}`,
          createdAt: Date.now()
        });
        
      } else if (action === 'REJECT') {
        transaction.update(requestRef, {
          status: 'REJECTED',
          processedAt: Date.now(),
          processedBy: adminUid
        });
        
        // Optionally notify user via a transaction log
        const txRef = adminDb.collection('coinTransactions').doc();
        transaction.set(txRef, {
          id: txRef.id,
          userId: requestData.userId,
          amount: requestData.amount,
          balanceBefore: userData.balance,
          balanceAfter: userData.balance,
          type: 'WITHDRAW',
          status: 'REJECTED',
          referenceId: requestId,
          description: 'Withdrawal Rejected by Admin',
          createdAt: Date.now()
        });
      }
    });

    return NextResponse.json({ success: true, message: `Successfully ${action.toLowerCase()}ed withdrawal` });
  } catch (error: any) {
    console.error('Withdrawal verify error:', error);
    // Remove "Error: " prefix from transaction throws if it exists
    const message = error.message.replace(/^Error:\s*/, '');
    return NextResponse.json({ error: message || 'Failed to process request' }, { status: 500 });
  }
}
