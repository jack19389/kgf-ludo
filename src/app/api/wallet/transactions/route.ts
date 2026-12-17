import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { sanitizeUserTransactionDescription } from '@/lib/payments/sanitizeTransactionDisplay';
import { isDepositRequestExpired } from '@/lib/payments/depositRules';
import { expireStaleDepositOrders } from '@/lib/payments/depositWorkflow';

export async function GET(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);

    // Ensure any deposit request older than 15 minutes without admin verify/reject is persisted as CANCELLED
    await expireStaleDepositOrders(adminDb, { userId }).catch((err) => {
      console.warn('Lazy payment expiry sweep failed:', err);
    });

    // Fetch coinTransactions, paymentRequests, and withdrawRequests in parallel
    const [coinTxSnap, paymentsSnap, withdrawSnap] = await Promise.all([
      adminDb.collection('coinTransactions').where('userId', '==', userId).get(),
      adminDb.collection('paymentRequests').where('userId', '==', userId).get(),
      adminDb.collection('withdrawRequests').where('userId', '==', userId).get(),
    ]);

    const paymentStatusMap = new Map<string, string>();
    paymentsSnap.forEach((doc) => {
      const data = doc.data();
      const orderId = data.orderId || doc.id;
      if (data.status) paymentStatusMap.set(orderId, data.status);
    });

    const withdrawStatusMap = new Map<string, string>();
    withdrawSnap.forEach((doc) => {
      const data = doc.data();
      if (data.status) withdrawStatusMap.set(doc.id, data.status);
    });

    const transactions: any[] = [];
    const recordedReferenceIds = new Set<string>();

    coinTxSnap.forEach((doc) => {
      const data = doc.data();
      const rawType = data.type || '';

      // User requirement: Show deposit, withdraw, and penalty/debt-recovery history in user wallet
      const isDeposit = rawType === 'DEPOSIT' || rawType === 'ADMIN_ADD' || rawType === 'BONUS';
      const isPenalty = rawType === 'ADMIN_PENALTY' || rawType === 'PENALTY_ONE_KILL_WRONG_MODE';
      const isWithdraw = rawType === 'WITHDRAW' || rawType === 'ADMIN_DEDUCT' || rawType === 'ADMIN_REVERSAL' || rawType === 'ADJUSTMENT' || rawType === 'REVERSAL' || isPenalty;

      if (!isDeposit && !isWithdraw) {
        return; // Exclude MATCH_JOIN_LOCK, MATCH_WIN, MATCH_REFUND, and other game transactions
      }

      // If an admin undid a rejection back to PENDING, hide the stale REJECTED entry from user history
      if (data.referenceId && data.status === 'REJECTED') {
        const currentWithdrawStatus = withdrawStatusMap.get(data.referenceId);
        const currentPaymentStatus = paymentStatusMap.get(data.referenceId);
        if (
          currentWithdrawStatus === 'PENDING' ||
          currentPaymentStatus === 'PENDING' ||
          currentPaymentStatus === 'AWAITING_ADMIN'
        ) {
          return;
        }
      }

      const rawCreatedAt = data.createdAt;
      let createdAt = Date.now();
      if (rawCreatedAt && typeof rawCreatedAt === 'object' && 'toMillis' in rawCreatedAt) {
        createdAt = rawCreatedAt.toMillis();
      } else if (typeof rawCreatedAt === 'number') {
        createdAt = rawCreatedAt;
      }

      const id = data.id || doc.id;
      if (data.referenceId) {
        recordedReferenceIds.add(data.referenceId);
      }

      // Sanitize description and type so NO admin UID, admin reference, order ID, or internal transaction ID is exposed to users
      const safeDescription = sanitizeUserTransactionDescription(
        data.description,
        isDeposit ? 'Coin Deposit' : 'Wallet Withdrawal'
      );

      let safeType = data.type || (isDeposit ? 'DEPOSIT' : 'WITHDRAW');
      if (safeType === 'ADMIN_ADD') safeType = 'BONUS';
      if (safeType === 'ADMIN_DEDUCT') safeType = 'WITHDRAW';
      if (safeType === 'ADMIN_REVERSAL') safeType = 'REVERSAL';
      if (safeType === 'ADJUSTMENT') safeType = 'WITHDRAW';
      if (isPenalty) safeType = 'PENALTY';

      transactions.push({
        id,
        userId: data.userId,
        type: safeType,
        amount: data.amount,
        balanceBefore: data.balanceBefore ?? null,
        balanceAfter: data.balanceAfter ?? null,
        debtRecovered: data.debtRecovered ?? null,
        status: data.status || 'COMPLETED',
        description: safeDescription,
        createdAt
      });
    });

    // 2. Fetch payment requests to capture pending, verified, or cancelled QR deposit records
    paymentsSnap.forEach((doc) => {
      const data = doc.data();
      const orderId = data.orderId || doc.id;

      const isActivePending = data.status === 'PENDING' || data.status === 'AWAITING_ADMIN';
      // Skip finalized records already recorded in coinTransactions (keep active PENDING/AWAITING_ADMIN/CANCELLED visible after Undo)
      if (recordedReferenceIds.has(orderId) && !isActivePending && data.status !== 'CANCELLED') return;

      const rawCreatedAt = data.createdAt;
      let createdAt = Date.now();
      if (rawCreatedAt && typeof rawCreatedAt === 'object' && 'toMillis' in rawCreatedAt) {
        createdAt = rawCreatedAt.toMillis();
      } else if (typeof rawCreatedAt === 'number') {
        createdAt = rawCreatedAt;
      }

      const nowMs = Date.now();
      const isExpired = isDepositRequestExpired(data, nowMs);

      let status = 'PENDING';
      if (data.status === 'VERIFIED' || data.status === 'PAID') {
        status = 'COMPLETED';
      } else if (data.status === 'REJECTED') {
        status = 'REJECTED';
      } else if (data.status === 'CANCELLED' || data.status === 'EXPIRED' || isExpired) {
        status = 'CANCELLED';
      } else if (data.status === 'AWAITING_ADMIN') {
        status = 'AWAITING_ADMIN';
      }

      const isManualUpi = data.depositMethod === 'UPI_ID_MANUAL';
      const methodLabel = isManualUpi ? 'UPI Deposit' : 'QR Deposit';

      transactions.push({
        id: `PAY_${orderId}`,
        userId,
        type: 'DEPOSIT',
        amount: Number(data.creditedCoins || data.requestedCoins || data.paymentAmount || 0),
        status,
        description: status === 'COMPLETED'
          ? `${methodLabel} Verified`
          : status === 'AWAITING_ADMIN'
            ? `${methodLabel} Submitted - Pending Admin Verification`
            : status === 'REJECTED'
              ? `${methodLabel} Rejected${data.rejectionReason ? `: ${data.rejectionReason}` : ''}`
              : status === 'CANCELLED'
                ? data.autoCancelled || isExpired
                  ? `${methodLabel} Cancelled (15-min admin verification timeout)`
                  : `${methodLabel} Cancelled`
                : `${methodLabel} Request`,
        createdAt: data.cancelledAt || data.undoneAt || data.verifiedAt || data.submittedAt || createdAt
      });
    });

    // 3. Fetch withdrawal requests to capture pending, cancelled, or rejected withdrawals
    withdrawSnap.forEach((doc) => {
      const data = doc.data();
      const reqId = doc.id;

      const rawCreatedAt = data.createdAt;
      let createdAt = typeof rawCreatedAt === 'number' ? rawCreatedAt : Date.now();

      if (data.status === 'PENDING') {
        // Always show currently pending withdrawal (even if a previous admin action was undone)
        transactions.push({
          id: `WITHDRAW_REQ_${reqId}`,
          userId,
          type: 'WITHDRAW',
          amount: -Number(data.amount || 0),
          status: 'PENDING',
          description: `Withdrawal Pending Approval (${data.method || 'UPI'})`,
          createdAt: data.undoneAt || createdAt
        });
      } else if (data.status === 'CANCELLED') {
        transactions.push({
          id: `WITHDRAW_REQ_${reqId}`,
          userId,
          type: 'WITHDRAW',
          amount: -Number(data.amount || 0),
          status: 'CANCELLED',
          description: `Withdrawal Request Cancelled`,
          createdAt: data.cancelledAt || createdAt
        });
      } else if (data.status === 'REJECTED' && !recordedReferenceIds.has(reqId)) {
        transactions.push({
          id: `WITHDRAW_${reqId}`,
          userId,
          type: 'WITHDRAW',
          amount: -Number(data.amount || 0),
          status: 'REJECTED',
          description: `Withdrawal Rejected`,
          createdAt: data.processedAt || createdAt
        });
      }
    });

    // 4. Sort descending by createdAt
    transactions.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    return NextResponse.json({
      success: true,
      transactions
    });
  } catch (error: any) {
    console.error('Wallet transactions error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json(
      { error: error.message || 'Failed to fetch transactions' },
      { status: 500 }
    );
  }
}
