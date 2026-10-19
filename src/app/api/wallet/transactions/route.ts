import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

export async function GET(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);

    // 1. Fetch direct coin ledger transactions
    const coinTxSnap = await adminDb
      .collection('coinTransactions')
      .where('userId', '==', userId)
      .get();

    const transactions: any[] = [];
    const recordedReferenceIds = new Set<string>();

    coinTxSnap.forEach((doc) => {
      const data = doc.data();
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

      // Sanitize referenceId, description, and type so NO admin UID or admin reference is ever exposed
      let safeReferenceId = data.referenceId || id;
      if (typeof safeReferenceId === 'string' && (safeReferenceId.startsWith('ADMIN_') || safeReferenceId.toLowerCase().includes('admin'))) {
        safeReferenceId = `TXN_${id.slice(-8).toUpperCase()}`;
      }

      let safeDescription = data.description || 'Wallet Transaction';
      if (typeof safeDescription === 'string') {
        safeDescription = safeDescription
          .replace(/ADMIN_[A-Za-z0-9_-]+/gi, 'Wallet Adjustment')
          .replace(/dev-admin[A-Za-z0-9_-]*/gi, '')
          .replace(/by Admin/gi, '')
          .replace(/Admin Refund/gi, 'Match Refund')
          .trim();
      }

      let safeType = data.type || 'ADJUSTMENT';
      if (safeType === 'ADMIN_ADD') safeType = 'BONUS';
      if (safeType === 'ADMIN_DEDUCT') safeType = 'ADJUSTMENT';
      if (safeType === 'ADMIN_REVERSAL') safeType = 'REVERSAL';

      transactions.push({
        id,
        userId: data.userId,
        type: safeType,
        amount: data.amount,
        balanceBefore: data.balanceBefore ?? null,
        balanceAfter: data.balanceAfter ?? null,
        status: data.status || 'COMPLETED',
        referenceId: safeReferenceId,
        description: safeDescription,
        createdAt
      });
    });

    // 2. Fetch payment requests to capture pending or legacy QR deposit records
    const paymentsSnap = await adminDb
      .collection('paymentRequests')
      .where('userId', '==', userId)
      .get();

    paymentsSnap.forEach((doc) => {
      const data = doc.data();
      const orderId = data.orderId || doc.id;

      // Skip if already recorded in coinTransactions
      if (recordedReferenceIds.has(orderId)) return;

      const rawCreatedAt = data.createdAt;
      let createdAt = Date.now();
      if (rawCreatedAt && typeof rawCreatedAt === 'object' && 'toMillis' in rawCreatedAt) {
        createdAt = rawCreatedAt.toMillis();
      } else if (typeof rawCreatedAt === 'number') {
        createdAt = rawCreatedAt;
      }

      let status = 'PENDING';
      if (data.status === 'VERIFIED' || data.status === 'PAID') {
        status = 'COMPLETED';
      } else if (data.status === 'REJECTED') {
        status = 'REJECTED';
      } else if (data.status === 'AWAITING_ADMIN') {
        status = 'AWAITING_ADMIN';
      }

      transactions.push({
        id: `PAY_${orderId}`,
        userId,
        type: 'DEPOSIT',
        amount: Number(data.creditedCoins || data.requestedCoins || data.paymentAmount || 0),
        status,
        referenceId: orderId,
        description: status === 'COMPLETED'
          ? `QR Deposit Verified (Order ${orderId})`
          : status === 'AWAITING_ADMIN'
          ? `QR Deposit Submitted - Awaiting Admin Approval`
          : status === 'REJECTED'
          ? `QR Deposit Rejected by Admin`
          : `QR Deposit Request (Order ${orderId})`,
        createdAt: data.verifiedAt || data.submittedAt || createdAt
      });
    });

    // 3. Fetch withdrawal requests to capture pending withdrawals
    const withdrawSnap = await adminDb
      .collection('withdrawRequests')
      .where('userId', '==', userId)
      .get();

    withdrawSnap.forEach((doc) => {
      const data = doc.data();
      const reqId = doc.id;

      // Skip if already recorded in coinTransactions
      if (recordedReferenceIds.has(reqId)) return;

      if (data.status === 'PENDING') {
        const rawCreatedAt = data.createdAt;
        let createdAt = typeof rawCreatedAt === 'number' ? rawCreatedAt : Date.now();

        transactions.push({
          id: `WITHDRAW_${reqId}`,
          userId,
          type: 'WITHDRAW',
          amount: -Number(data.amount || 0),
          status: 'PENDING',
          referenceId: reqId,
          description: `Withdrawal Pending Approval (${data.method || 'UPI'}: ${data.paymentAddress || data.upiId || 'Account'})`,
          createdAt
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
