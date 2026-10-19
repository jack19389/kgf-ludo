import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';

export async function POST(req: NextRequest) {
  try {
    const adminId = await verifyRequestUser(req);
    
    // Verify admin role
    const adminUser = await adminDb.collection('users').doc(adminId).get();
    if (adminUser.data()?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized. Admin only.' }, { status: 403 });
    }

    const { orderId, action } = await req.json();

    if (!orderId || !['VERIFY', 'REJECT', 'UNDO'].includes(action)) {
      return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
    }

    await adminDb.runTransaction(async (transaction) => {
      const paymentRef = adminDb.collection('paymentRequests').doc(orderId);
      const paymentDoc = await transaction.get(paymentRef);

      if (!paymentDoc.exists) throw new Error('Payment request not found');
      const data = paymentDoc.data()!;

      const userRef = adminDb.collection('users').doc(data.userId);
      const userDoc = await transaction.get(userRef);
      if (!userDoc.exists) throw new Error('User not found');
      const userData = userDoc.data()!;

      const now = Date.now();
      const actionRef = adminDb.collection('paymentActions').doc();

      if (action === 'VERIFY') {
        if (data.status === 'VERIFIED' || data.status === 'PAID') throw new Error('Already verified');
        if (data.status !== 'AWAITING_ADMIN' && data.status !== 'PENDING') throw new Error('Cannot verify non-pending request');

        // Atomic Credit
        const currentBalance = userData.balance || 0;
        const newBalance = currentBalance + data.requestedCoins;
        
        transaction.update(userRef, { balance: newBalance });
        
        transaction.update(paymentRef, {
          status: 'VERIFIED',
          previousStatus: data.status,
          creditedCoins: data.requestedCoins,
          undoAvailable: true,
          adminAction: 'ACCEPT',
          adminId: adminId,
          adminActionAt: now,
          verifiedAt: now,
          verifiedBy: adminId,
          rejectedAt: null,
          rejectedBy: null
        });

        transaction.set(actionRef, {
          orderId, userId: data.userId, adminId, action: 'ACCEPT', previousStatus: data.status, newStatus: 'VERIFIED', creditedCoins: data.requestedCoins, timestamp: now
        });

        // Record Ledger Entry in coinTransactions
        const coinTxRef = adminDb.collection('coinTransactions').doc();
        transaction.set(coinTxRef, {
          id: coinTxRef.id,
          userId: data.userId,
          type: 'DEPOSIT',
          amount: data.requestedCoins,
          balanceBefore: currentBalance,
          balanceAfter: newBalance,
          referenceId: orderId,
          description: `QR Deposit Approved (Order ${orderId})`,
          createdAt: now,
          status: 'COMPLETED'
        });

      } else if (action === 'REJECT') {
        if (data.status === 'REJECTED') throw new Error('Already rejected');
        if (data.status !== 'AWAITING_ADMIN' && data.status !== 'PENDING') throw new Error('Cannot reject non-pending request');

        transaction.update(paymentRef, {
          status: 'REJECTED',
          previousStatus: data.status,
          creditedCoins: 0,
          undoAvailable: true,
          adminAction: 'REJECT',
          adminId: adminId,
          adminActionAt: now,
          rejectedAt: now,
          rejectedBy: adminId,
          verifiedAt: null,
          verifiedBy: null
        });

        transaction.set(actionRef, {
          orderId, userId: data.userId, adminId, action: 'REJECT', previousStatus: data.status, newStatus: 'REJECTED', creditedCoins: 0, timestamp: now
        });

        // Record Ledger Entry for Rejected Deposit
        const coinTxRef = adminDb.collection('coinTransactions').doc();
        transaction.set(coinTxRef, {
          id: coinTxRef.id,
          userId: data.userId,
          type: 'DEPOSIT',
          amount: data.requestedCoins || 0,
          balanceBefore: userData.balance || 0,
          balanceAfter: userData.balance || 0,
          referenceId: orderId,
          description: `QR Deposit Rejected by Admin (Order ${orderId})`,
          createdAt: now,
          status: 'REJECTED'
        });

      } else if (action === 'UNDO') {
        if (!data.undoAvailable) throw new Error('Undo not available for this request');
        
        let newBalance = userData.balance || 0;
        if (data.status === 'VERIFIED') {
           // Atomic Reversal
           const currentBalance = userData.balance || 0;
           // Subtract EXACTLY what was credited
           newBalance = Math.max(0, currentBalance - (data.creditedCoins || 0));
           transaction.update(userRef, { balance: newBalance });

           // Record Ledger Entry for Reversed Deposit
           const coinTxRef = adminDb.collection('coinTransactions').doc();
           transaction.set(coinTxRef, {
             id: coinTxRef.id,
             userId: data.userId,
             type: 'ADMIN_REVERSAL',
             amount: -1 * (data.creditedCoins || 0),
             balanceBefore: currentBalance,
             balanceAfter: newBalance,
             referenceId: orderId,
             description: `Deposit Reversal (Admin Undo) - Order ${orderId}`,
             createdAt: now,
             status: 'COMPLETED'
           });
        }
        
        const returnStatus = data.userSubmittedAt ? 'AWAITING_ADMIN' : 'PENDING';

        transaction.update(paymentRef, {
          status: returnStatus,
          undoAvailable: false,
          adminAction: 'UNDO',
          adminId: adminId,
          adminActionAt: now,
          undoneAt: now,
          undoneBy: adminId,
          creditedCoins: 0, // Reset credited coins tracking
        });

        transaction.set(actionRef, {
          orderId, userId: data.userId, adminId, action: data.status === 'VERIFIED' ? 'UNDO_ACCEPT' : 'UNDO_REJECT', previousStatus: data.status, newStatus: returnStatus, creditedCoins: -1 * (data.creditedCoins || 0), timestamp: now
        });
      }
    });

    return NextResponse.json({ success: true });

  } catch (error: any) {
    console.error('Payment verification error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
