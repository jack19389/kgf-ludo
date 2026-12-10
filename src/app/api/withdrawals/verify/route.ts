import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';
import { applyWalletCredit } from '@/lib/wallet/balance';

export async function POST(req: NextRequest) {
  try {
    const adminUid = await verifyRequestUser(req);
    const { requestId, action } = await req.json();

    if (!requestId || !action || !['APPROVE', 'REJECT', 'UNDO'].includes(action)) {
      return NextResponse.json({ error: 'Invalid request data' }, { status: 400 });
    }

    // Check if caller is admin
    const adminRef = adminDb.collection('users').doc(adminUid);
    const adminDoc = await adminRef.get();
    if (!adminDoc.exists || !['ADMIN', 'SUPER_ADMIN'].includes(adminDoc.data()?.role)) {
      return NextResponse.json({ error: 'Access Denied: Admin only' }, { status: 403 });
    }

    const requestRef = adminDb.collection('withdrawRequests').doc(requestId);

    const responseMessage = await adminDb.runTransaction(async (transaction) => {
      const requestDoc = await transaction.get(requestRef);
      if (!requestDoc.exists) {
        throw new Error('Withdrawal request not found');
      }

      const requestData = requestDoc.data()!;
      const userRef = adminDb.collection('users').doc(requestData.userId);
      const userDoc = await transaction.get(userRef);

      if (!userDoc.exists) {
        throw new Error('User not found');
      }

      const userData = userDoc.data()!;
      const now = Date.now();
      const actionRef = adminDb.collection('withdrawalActions').doc();

      if (action === 'APPROVE') {
        if (requestData.status !== 'PENDING') {
          throw new Error(`Request has already been processed (${requestData.status})`);
        }

        const currentBalance = Number(userData.balance || 0);
        const amount = Number(requestData.amount || 0);
        // Only deduct balance when approving since we don't lock balance on request creation yet
        if (currentBalance <= 0 || currentBalance < amount) {
          throw new Error(
            currentBalance < 0
              ? `User has an outstanding negative balance (${currentBalance}) and cannot withdraw.`
              : `User does not have enough balance (Has: ${currentBalance}, Requested: ${amount})`
          );
        }

        const newBalance = currentBalance - amount;
        transaction.update(userRef, {
          balance: newBalance
        });

        transaction.update(requestRef, {
          status: 'APPROVED',
          previousStatus: requestData.status,
          deductedCoins: amount,
          undoAvailable: true,
          adminAction: 'APPROVE',
          adminId: adminUid,
          adminActionAt: now,
          processedAt: now,
          processedBy: adminUid,
          rejectedAt: null,
          rejectedBy: null
        });

        transaction.set(actionRef, {
          requestId,
          userId: requestData.userId,
          adminId: adminUid,
          action: 'APPROVE',
          previousStatus: requestData.status,
          newStatus: 'APPROVED',
          deductedCoins: amount,
          timestamp: now
        });

        // Log transaction for user
        const txRef = adminDb.collection('coinTransactions').doc();
        transaction.set(txRef, {
          id: txRef.id,
          userId: requestData.userId,
          amount: -amount,
          balanceBefore: currentBalance,
          balanceAfter: newBalance,
          type: 'WITHDRAW',
          status: 'COMPLETED',
          referenceId: requestId,
          description: `Withdrawal Approved to ${requestData.method || 'UPI'}: ${requestData.paymentAddress || requestData.upiId || 'Account'}`,
          createdAt: now
        });

        return 'Successfully approved withdrawal';
      } else if (action === 'REJECT') {
        if (requestData.status !== 'PENDING') {
          throw new Error(`Request has already been processed (${requestData.status})`);
        }

        const currentBalance = Number(userData.balance || 0);
        const amount = Number(requestData.amount || 0);

        transaction.update(requestRef, {
          status: 'REJECTED',
          previousStatus: requestData.status,
          deductedCoins: 0,
          undoAvailable: true,
          adminAction: 'REJECT',
          adminId: adminUid,
          adminActionAt: now,
          processedAt: now,
          processedBy: adminUid,
          rejectedAt: now,
          rejectedBy: adminUid
        });

        transaction.set(actionRef, {
          requestId,
          userId: requestData.userId,
          adminId: adminUid,
          action: 'REJECT',
          previousStatus: requestData.status,
          newStatus: 'REJECTED',
          deductedCoins: 0,
          timestamp: now
        });

        // Log rejected status entry
        const txRef = adminDb.collection('coinTransactions').doc();
        transaction.set(txRef, {
          id: txRef.id,
          userId: requestData.userId,
          amount,
          balanceBefore: currentBalance,
          balanceAfter: currentBalance,
          type: 'WITHDRAW',
          status: 'REJECTED',
          referenceId: requestId,
          description: 'Withdrawal Rejected by Admin',
          createdAt: now
        });

        return 'Successfully rejected withdrawal';
      } else if (action === 'UNDO') {
        if (requestData.status !== 'APPROVED' && requestData.status !== 'REJECTED') {
          throw new Error(`Cannot undo a request that is currently ${requestData.status}`);
        }
        if (requestData.undoAvailable === false) {
          throw new Error('Undo is not available for this request');
        }

        let refundedCoins = 0;
        if (requestData.status === 'APPROVED') {
          refundedCoins = Number(requestData.deductedCoins ?? requestData.amount ?? 0);
          const creditCalc = applyWalletCredit(userData.balance, refundedCoins);

          transaction.update(userRef, {
            balance: creditCalc.balanceAfter
          });

          const txRef = adminDb.collection('coinTransactions').doc();
          transaction.set(txRef, {
            id: txRef.id,
            userId: requestData.userId,
            amount: refundedCoins,
            balanceBefore: creditCalc.balanceBefore,
            balanceAfter: creditCalc.balanceAfter,
            debtBefore: creditCalc.debtBefore,
            debtAfter: creditCalc.debtAfter,
            debtRecovered: creditCalc.debtRecovered,
            netCreditedToAvailable: creditCalc.netCreditedToAvailable,
            type: 'ADMIN_REVERSAL',
            status: 'COMPLETED',
            referenceId: requestId,
            description: `Withdrawal Reversal (Admin Undo)`,
            createdAt: now
          });
        }

        transaction.update(requestRef, {
          status: 'PENDING',
          previousStatus: requestData.status,
          deductedCoins: 0,
          undoAvailable: false,
          adminAction: 'UNDO',
          adminId: adminUid,
          adminActionAt: now,
          processedAt: null,
          processedBy: null,
          rejectedAt: null,
          rejectedBy: null,
          undoneAt: now,
          undoneBy: adminUid
        });

        transaction.set(actionRef, {
          requestId,
          userId: requestData.userId,
          adminId: adminUid,
          action: requestData.status === 'APPROVED' ? 'UNDO_APPROVE' : 'UNDO_REJECT',
          previousStatus: requestData.status,
          newStatus: 'PENDING',
          refundedCoins,
          timestamp: now
        });

        return requestData.status === 'APPROVED'
          ? `Withdrawal approval undone and 🪙${refundedCoins} refunded back to user balance`
          : 'Withdrawal rejection undone and moved back to Pending';
      }

      throw new Error('Invalid action');
    });

    return NextResponse.json({ success: true, message: responseMessage });
  } catch (error: any) {
    console.error('Withdrawal verify error:', error);
    // Remove "Error: " prefix from transaction throws if it exists
    const message = error.message.replace(/^Error:\s*/, '');
    return NextResponse.json({ error: message || 'Failed to process request' }, { status: 500 });
  }
}
