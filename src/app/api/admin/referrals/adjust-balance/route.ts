import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyAdminSession, UnauthorizedError } from '@/lib/auth/server';

export async function POST(req: NextRequest) {
  try {
    const { uid: callerId, userData: callerData } = await verifyAdminSession(req);

    const { targetUserId, amount, type, reason } = await req.json();

    if (!targetUserId || typeof targetUserId !== 'string') {
      return NextResponse.json({ error: 'Missing targetUserId' }, { status: 400 });
    }
    if (!amount || typeof amount !== 'number' || amount <= 0) {
      return NextResponse.json({ error: 'Please enter a valid positive adjustment amount' }, { status: 400 });
    }
    if (!type || !['CREDIT', 'DEBIT'].includes(type)) {
      return NextResponse.json({ error: 'Adjustment type must be CREDIT or DEBIT' }, { status: 400 });
    }
    if (!reason || typeof reason !== 'string' || reason.trim().length < 3) {
      return NextResponse.json({ error: 'A mandatory reason of at least 3 characters is required for audit compliance' }, { status: 400 });
    }

    const walletRef = adminDb.collection('referralWallets').doc(targetUserId);

    const result = await adminDb.runTransaction(async (transaction) => {
      const walletDoc = await transaction.get(walletRef);
      let currentAvailable = 0;
      let currentTotal = 0;
      let currentPending = 0;
      let currentWithdrawn = 0;

      if (walletDoc.exists) {
        const w = walletDoc.data()!;
        currentAvailable = Number(w.availableBalance || 0);
        currentTotal = Number(w.totalEarned || 0);
        currentPending = Number(w.pendingBalance || 0);
        currentWithdrawn = Number(w.withdrawnBalance || 0);
      }

      let newAvailable = currentAvailable;
      let newTotal = currentTotal;

      if (type === 'CREDIT') {
        newAvailable = Number((currentAvailable + amount).toFixed(2));
        newTotal = Number((currentTotal + amount).toFixed(2));
      } else {
        if (currentAvailable < amount) {
          throw new Error(`Cannot debit 🪙${amount}. User only has 🪙${currentAvailable} available.`);
        }
        newAvailable = Number((currentAvailable - amount).toFixed(2));
      }

      transaction.set(walletRef, {
        userId: targetUserId,
        availableBalance: newAvailable,
        totalEarned: newTotal,
        pendingBalance: currentPending,
        withdrawnBalance: currentWithdrawn,
        status: walletDoc.exists ? (walletDoc.data()?.status || 'ACTIVE') : 'ACTIVE',
        updatedAt: Date.now()
      }, { merge: true });

      // Record Audit Log
      const logRef = adminDb.collection('auditLogs').doc();
      transaction.set(logRef, {
        id: logRef.id,
        admin: callerId,
        adminName: callerData?.displayName || callerData?.email || 'Admin',
        action: `REFERRAL_WALLET_${type}`,
        target: targetUserId,
        details: `Manual ${type} of 🪙${amount} to referral wallet. Balance: 🪙${currentAvailable} -> 🪙${newAvailable}. Mandatory Reason: "${reason.trim()}"`,
        timestamp: Date.now()
      });

      return {
        previousBalance: currentAvailable,
        newBalance: newAvailable,
        adjustedAmount: amount,
        type
      };
    });

    return NextResponse.json({
      success: true,
      message: `Successfully ${type === 'CREDIT' ? 'credited' : 'debited'} 🪙${amount} to referral wallet.`,
      result
    });
  } catch (error: any) {
    console.error('[Admin Adjust Referral Balance Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode || 403 });
    }
    return NextResponse.json({ error: error.message || 'Failed to adjust referral balance' }, { status: 500 });
  }
}

