import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const callerDoc = await adminDb.collection('users').doc(callerId).get();
    const callerData = callerDoc.data();
    if (!callerDoc.exists || !ADMIN_ROLES.includes(callerData?.role)) {
      throw new UnauthorizedError('Administrative privileges required');
    }

    const { targetUserId, status, reason } = await req.json();

    if (!targetUserId || !status || !['ACTIVE', 'SUSPENDED'].includes(status)) {
      return NextResponse.json({ error: 'Missing targetUserId or invalid status (ACTIVE/SUSPENDED)' }, { status: 400 });
    }

    const walletRef = adminDb.collection('referralWallets').doc(targetUserId);
    const relationRef = adminDb.collection('referrals').doc(targetUserId);

    await adminDb.runTransaction(async (transaction) => {
      // 1. ALL READS FIRST
      const relDoc = await transaction.get(relationRef);

      // 2. ALL WRITES AFTER
      transaction.set(walletRef, {
        status,
        updatedAt: Date.now()
      }, { merge: true });

      if (relDoc.exists) {
        transaction.update(relationRef, {
          status,
          updatedAt: Date.now()
        });
      }

      // Record in audit log
      const logRef = adminDb.collection('auditLogs').doc();
      transaction.set(logRef, {
        id: logRef.id,
        admin: callerId,
        adminName: callerData?.displayName || callerData?.email || 'Admin',
        action: `REFERRAL_USER_${status}`,
        target: targetUserId,
        details: `Referral status set to ${status}. Reason: ${reason || 'Admin action'}`,
        timestamp: Date.now()
      });
    });

    return NextResponse.json({
      success: true,
      message: `User referral privileges have been set to ${status}.`
    });
  } catch (error: any) {
    console.error('[Admin Toggle Referral User Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 });
  }
}

