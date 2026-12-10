import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export async function GET(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const callerDoc = await adminDb.collection('users').doc(callerId).get();
    if (!callerDoc.exists || !ADMIN_ROLES.includes(callerDoc.data()?.role)) {
      throw new UnauthorizedError('Unauthorized');
    }

    const snap = await adminDb.collection('referralWithdrawals')
      .orderBy('createdAt', 'desc')
      .limit(200)
      .get();

    const withdrawals: any[] = [];
    snap.forEach((doc) => {
      withdrawals.push({ id: doc.id, ...doc.data() });
    });

    return NextResponse.json({
      success: true,
      withdrawals
    });
  } catch (error: any) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const callerDoc = await adminDb.collection('users').doc(callerId).get();
    const callerData = callerDoc.data();
    if (!callerDoc.exists || !ADMIN_ROLES.includes(callerData?.role)) {
      throw new UnauthorizedError('Administrative privileges required');
    }

    const { withdrawalId, action, reason } = await req.json();

    if (!withdrawalId || !action || !['APPROVE', 'REJECT'].includes(action)) {
      return NextResponse.json({ error: 'Missing withdrawalId or invalid action (APPROVE/REJECT)' }, { status: 400 });
    }

    const withdrawalRef = adminDb.collection('referralWithdrawals').doc(withdrawalId);

    const result = await adminDb.runTransaction(async (transaction) => {
      const withdrawalDoc = await transaction.get(withdrawalRef);
      if (!withdrawalDoc.exists) {
        throw new Error('Withdrawal request not found');
      }

      const wData = withdrawalDoc.data()!;
      if (wData.status !== 'PENDING') {
        throw new Error(`Withdrawal is already ${wData.status}`);
      }

      const walletRef = adminDb.collection('referralWallets').doc(wData.userId);
      const walletDoc = await transaction.get(walletRef);

      const amount = Number(wData.amount || 0);
      const now = Date.now();

      if (action === 'APPROVE') {
        transaction.update(withdrawalRef, {
          status: 'APPROVED',
          processedAt: now,
          processedBy: callerId,
          adminNote: reason || 'Approved by admin'
        });

        if (walletDoc.exists) {
          const wal = walletDoc.data()!;
          const newPending = Math.max(0, Number(((wal.pendingBalance || 0) - amount).toFixed(2)));
          const newWithdrawn = Number(((wal.withdrawnBalance || 0) + amount).toFixed(2));
          transaction.update(walletRef, {
            pendingBalance: newPending,
            withdrawnBalance: newWithdrawn,
            updatedAt: now
          });
        }

        // Audit log
        const logRef = adminDb.collection('auditLogs').doc();
        transaction.set(logRef, {
          id: logRef.id,
          admin: callerId,
          adminName: callerData?.displayName || callerData?.email || 'Admin',
          action: 'APPROVE_REFERRAL_WITHDRAWAL',
          target: withdrawalId,
          details: `Approved referral withdrawal of 🪙${amount} for user ${wData.userId}`,
          timestamp: now
        });

        return { message: `Withdrawal of 🪙${amount} approved successfully.` };
      } else {
        // REJECT -> Refund back to available balance
        transaction.update(withdrawalRef, {
          status: 'REJECTED',
          processedAt: now,
          processedBy: callerId,
          adminNote: reason || 'Rejected by admin'
        });

        if (walletDoc.exists) {
          const wal = walletDoc.data()!;
          const newPending = Math.max(0, Number(((wal.pendingBalance || 0) - amount).toFixed(2)));
          const newAvailable = Number(((wal.availableBalance || 0) + amount).toFixed(2));
          transaction.update(walletRef, {
            pendingBalance: newPending,
            availableBalance: newAvailable,
            updatedAt: now
          });
        }

        // Audit log
        const logRef = adminDb.collection('auditLogs').doc();
        transaction.set(logRef, {
          id: logRef.id,
          admin: callerId,
          adminName: callerData?.displayName || callerData?.email || 'Admin',
          action: 'REJECT_REFERRAL_WITHDRAWAL',
          target: withdrawalId,
          details: `Rejected referral withdrawal of 🪙${amount} for user ${wData.userId}. Reason: ${reason || 'N/A'}. Refunded to available referral balance.`,
          timestamp: now
        });

        return { message: `Withdrawal rejected. 🪙${amount} refunded back to user's referral balance.` };
      }
    });

    return NextResponse.json({ success: true, ...result });

  } catch (error: any) {
    console.error('[Admin Process Referral Withdrawal Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Failed to process withdrawal' }, { status: 500 });
  }
}

