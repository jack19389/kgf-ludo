import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyAdminSession, UnauthorizedError } from '@/lib/auth/server';
import { applyWalletCredit } from '@/lib/wallet/balance';
import {
  DEPOSIT_EXPIRY_MS,
  isDepositRequestExpired,
  QR_DEPOSIT_MAX_AMOUNT,
} from '@/lib/payments/depositRules';
import { expireDepositOrderIfNeeded } from '@/lib/payments/depositWorkflow';

export async function POST(req: NextRequest) {
  try {
    const { uid: adminId } = await verifyAdminSession(req);

    const { orderId, action, rejectionReason, verificationConfirmed } = await req.json();

    if (!orderId || !['VERIFY', 'REJECT', 'UNDO'].includes(action)) {
      return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
    }

    // Automatically cancel any pending/awaiting payment whose 15-minute admin window has expired
    // BEFORE allowing VERIFY or REJECT so the expired state is durably persisted.
    if (action === 'VERIFY' || action === 'REJECT') {
      const expiryCheck = await expireDepositOrderIfNeeded(adminDb, orderId);
      if (expiryCheck.expired) {
        return NextResponse.json(
          {
            error: 'Payment request expired after 15 minutes and was automatically cancelled.',
            expired: true,
          },
          { status: 400 }
        );
      }
    }

    const cleanReason = typeof rejectionReason === 'string' ? rejectionReason.trim() : '';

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
      const isManualLargeDeposit =
        data.depositMethod === 'UPI_ID_MANUAL' ||
        Number(data.requestedCoins || data.paymentAmount || 0) > QR_DEPOSIT_MAX_AMOUNT;
      const utrKey =
        typeof data.utrNormalized === 'string' && data.utrNormalized
          ? data.utrNormalized
          : typeof data.utr === 'string' && data.utr.trim()
            ? data.utr.trim().replace(/\s+/g, '').toUpperCase()
            : '';
      const utrRef = utrKey ? adminDb.collection('usedPaymentUtrs').doc(utrKey) : null;
      const utrDoc = utrRef ? await transaction.get(utrRef) : null;
      const slotRef =
        !isManualLargeDeposit && typeof data.paymentAmount === 'number'
          ? adminDb.collection('activePaymentAmounts').doc(data.paymentAmount.toFixed(2))
          : null;
      const slotDoc = slotRef ? await transaction.get(slotRef) : null;

      if (action === 'VERIFY') {
        if (data.status === 'VERIFIED' || data.status === 'PAID') throw new Error('Already verified');
        if (isDepositRequestExpired(data, now)) {
          throw new Error('Payment request expired after 15 minutes and was automatically cancelled.');
        }
        if (data.status !== 'AWAITING_ADMIN' && data.status !== 'PENDING') throw new Error('Cannot verify non-pending request');

        if (isManualLargeDeposit) {
          if (!data.utr || !data.screenshotUrl) {
            throw new Error('Cannot approve deposit above ₹2,000 without submitted UTR and payment screenshot.');
          }
          if (verificationConfirmed === false) {
            throw new Error('Bank/UPI record confirmation is required before approving deposit.');
          }
        }

        // Atomic Credit (recovers any negative penalty debt first)
        const creditAmount = Number(data.requestedCoins || 0);
        if (!Number.isFinite(creditAmount) || creditAmount <= 0) {
          throw new Error('Invalid requested deposit amount');
        }
        const creditCalc = applyWalletCredit(userData.balance, creditAmount);

        transaction.update(userRef, { balance: creditCalc.balanceAfter });

        transaction.update(paymentRef, {
          status: 'VERIFIED',
          previousStatus: data.status,
          creditedCoins: creditAmount,
          debtRecovered: creditCalc.debtRecovered,
          netCreditedToAvailable: creditCalc.netCreditedToAvailable,
          undoAvailable: true,
          adminAction: 'ACCEPT',
          adminId: adminId,
          adminActionAt: now,
          verifiedAt: now,
          verifiedBy: adminId,
          paidAt: now,
          qrStatus: !isManualLargeDeposit ? 'COMPLETED' : (data.qrStatus || 'NOT_APPLICABLE'),
          rejectedAt: null,
          rejectedBy: null,
          rejectionReason: null,
        });

        if (slotRef && slotDoc?.exists && slotDoc.data()?.orderId === orderId) {
          transaction.delete(slotRef);
        }

        if (utrRef && utrDoc?.exists) {
          transaction.update(utrRef, {
            status: 'VERIFIED',
            verifiedAt: now,
            verifiedBy: adminId,
          });
        }

        transaction.set(actionRef, {
          orderId,
          userId: data.userId,
          adminId,
          action: 'ACCEPT',
          depositMethod: data.depositMethod || 'QR_ONLY',
          previousStatus: data.status,
          newStatus: 'VERIFIED',
          creditedCoins: creditAmount,
          debtRecovered: creditCalc.debtRecovered,
          timestamp: now,
        });

        // Record Ledger Entry in coinTransactions
        const coinTxRef = adminDb.collection('coinTransactions').doc();
        const methodLabel = isManualLargeDeposit ? 'UPI Deposit' : 'QR Deposit';
        transaction.set(coinTxRef, {
          id: coinTxRef.id,
          userId: data.userId,
          type: 'DEPOSIT',
          amount: creditAmount,
          balanceBefore: creditCalc.balanceBefore,
          balanceAfter: creditCalc.balanceAfter,
          debtBefore: creditCalc.debtBefore,
          debtAfter: creditCalc.debtAfter,
          debtRecovered: creditCalc.debtRecovered,
          netCreditedToAvailable: creditCalc.netCreditedToAvailable,
          referenceId: orderId,
          description:
            creditCalc.debtRecovered > 0
              ? `${methodLabel} Approved (Debt recovered: 🪙${creditCalc.debtRecovered}, Available: 🪙${creditCalc.netCreditedToAvailable})`
              : `${methodLabel} Approved`,
          createdAt: now,
          status: 'COMPLETED',
        });

        // Notify User of verified credit
        const notifRef = adminDb.collection('notifications').doc();
        transaction.set(notifRef, {
          id: notifRef.id,
          userId: data.userId,
          recipientRole: 'USER',
          type: 'ADMIN_ACTION',
          title: 'Deposit Approved',
          message:
            creditCalc.debtRecovered > 0
              ? `Your deposit of ₹${creditAmount} has been verified. 🪙 ${creditCalc.debtRecovered} cleared outstanding penalty debt and 🪙 ${creditCalc.netCreditedToAvailable} was added to your balance.`
              : `Your deposit of ₹${creditAmount} has been verified and 🪙 ${creditAmount} coins have been credited to your wallet.`,
          matchId: null,
          metadata: { orderId, amount: creditAmount, depositMethod: data.depositMethod || 'QR_ONLY' },
          read: false,
          createdAt: now,
        });

      } else if (action === 'REJECT') {
        if (data.status === 'REJECTED') throw new Error('Already rejected');
        if (isDepositRequestExpired(data, now)) {
          throw new Error('Payment request expired after 15 minutes and was automatically cancelled.');
        }
        if (data.status !== 'AWAITING_ADMIN' && data.status !== 'PENDING') throw new Error('Cannot reject non-pending request');

        if (isManualLargeDeposit && !cleanReason) {
          throw new Error('Please enter a rejection reason for deposits above ₹2,000.');
        }

        const storedReason = cleanReason || 'Payment could not be verified by admin';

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
          rejectionReason: storedReason,
          qrStatus: !isManualLargeDeposit ? 'REJECTED' : (data.qrStatus || 'NOT_APPLICABLE'),
          verifiedAt: null,
          verifiedBy: null,
        });

        if (slotRef && slotDoc?.exists && slotDoc.data()?.orderId === orderId) {
          transaction.delete(slotRef);
        }

        if (utrRef && utrDoc?.exists) {
          transaction.update(utrRef, {
            status: 'REJECTED',
            rejectedAt: now,
            rejectedBy: adminId,
            rejectionReason: storedReason,
          });
        }

        transaction.set(actionRef, {
          orderId,
          userId: data.userId,
          adminId,
          action: 'REJECT',
          depositMethod: data.depositMethod || 'QR_ONLY',
          previousStatus: data.status,
          newStatus: 'REJECTED',
          rejectionReason: storedReason,
          creditedCoins: 0,
          timestamp: now,
        });

        // Record Ledger Entry for Rejected Deposit (zero credit)
        const coinTxRef = adminDb.collection('coinTransactions').doc();
        const methodLabel = isManualLargeDeposit ? 'UPI Deposit' : 'QR Deposit';
        transaction.set(coinTxRef, {
          id: coinTxRef.id,
          userId: data.userId,
          type: 'DEPOSIT',
          amount: data.requestedCoins || 0,
          balanceBefore: userData.balance || 0,
          balanceAfter: userData.balance || 0,
          referenceId: orderId,
          description: `${methodLabel} Rejected: ${storedReason}`,
          createdAt: now,
          status: 'REJECTED',
        });

        // Notify User of rejection and reason
        const notifRef = adminDb.collection('notifications').doc();
        transaction.set(notifRef, {
          id: notifRef.id,
          userId: data.userId,
          recipientRole: 'USER',
          type: 'ADMIN_ACTION',
          title: 'Deposit Rejected',
          message: `Your deposit request of ₹${data.requestedCoins || data.paymentAmount} was rejected. Reason: ${storedReason}`,
          matchId: null,
          metadata: { orderId, reason: storedReason, depositMethod: data.depositMethod || 'QR_ONLY' },
          read: false,
          createdAt: now,
        });

      } else if (action === 'UNDO') {
        if (!data.undoAvailable) throw new Error('Undo not available for this request');

        let newBalance = userData.balance || 0;
        if (data.status === 'VERIFIED') {
          // Atomic Reversal
          const currentBalance = Number(userData.balance || 0);
          newBalance = Number((currentBalance - (data.creditedCoins || 0)).toFixed(2));
          transaction.update(userRef, { balance: newBalance });

          const coinTxRef = adminDb.collection('coinTransactions').doc();
          transaction.set(coinTxRef, {
            id: coinTxRef.id,
            userId: data.userId,
            type: 'ADMIN_REVERSAL',
            amount: -1 * (data.creditedCoins || 0),
            balanceBefore: currentBalance,
            balanceAfter: newBalance,
            referenceId: orderId,
            description: 'Deposit Reversal (Admin Undo)',
            createdAt: now,
            status: 'COMPLETED',
          });
        }

        const returnStatus = data.userSubmittedAt ? 'AWAITING_ADMIN' : 'PENDING';

        transaction.update(paymentRef, {
          status: returnStatus,
          expiresAt: now + DEPOSIT_EXPIRY_MS,
          undoAvailable: false,
          adminAction: 'UNDO',
          adminId: adminId,
          adminActionAt: now,
          undoneAt: now,
          undoneBy: adminId,
          rejectionReason: null,
          creditedCoins: 0,
        });

        if (utrRef && utrDoc?.exists) {
          transaction.update(utrRef, {
            status: returnStatus,
            undoneAt: now,
          });
        }

        transaction.set(actionRef, {
          orderId,
          userId: data.userId,
          adminId,
          action: data.status === 'VERIFIED' ? 'UNDO_ACCEPT' : 'UNDO_REJECT',
          previousStatus: data.status,
          newStatus: returnStatus,
          creditedCoins: -1 * (data.creditedCoins || 0),
          timestamp: now,
        });
      }
    });

    return NextResponse.json({ success: true });

  } catch (error: any) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode || 401 });
    }
    console.error('Payment verification error:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
