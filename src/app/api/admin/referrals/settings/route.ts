import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { getReferralSettings } from '@/lib/referral/service';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export async function GET(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const callerDoc = await adminDb.collection('users').doc(callerId).get();
    if (!callerDoc.exists || !ADMIN_ROLES.includes(callerDoc.data()?.role)) {
      throw new UnauthorizedError('Unauthorized');
    }

    const settings = await getReferralSettings();
    return NextResponse.json({ success: true, settings });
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

    const body = await req.json();
    const { enabled, commissionPercentage, minWithdrawal, maxBudget } = body;

    const updatePayload: any = {
      updatedAt: Date.now(),
      updatedBy: callerId
    };

    if (typeof enabled === 'boolean') updatePayload.enabled = enabled;
    if (typeof commissionPercentage === 'number') {
      if (commissionPercentage < 0 || commissionPercentage > 50) {
        return NextResponse.json({ error: 'Commission percentage must be between 0% and 50%' }, { status: 400 });
      }
      updatePayload.commissionPercentage = commissionPercentage;
    }
    if (typeof minWithdrawal === 'number') {
      if (minWithdrawal < 10) {
        return NextResponse.json({ error: 'Minimum withdrawal must be at least 🪙10' }, { status: 400 });
      }
      updatePayload.minWithdrawal = minWithdrawal;
    }
    if (maxBudget !== undefined) {
      updatePayload.maxBudget = maxBudget === null ? null : Math.max(0, Number(maxBudget) || 0);
    }

    await adminDb.collection('settings').doc('referrals').set(updatePayload, { merge: true });

    // Log admin action to auditLogs
    const logRef = adminDb.collection('auditLogs').doc();
    await logRef.set({
      id: logRef.id,
      admin: callerId,
      adminName: callerData?.displayName || callerData?.email || 'Admin',
      action: 'UPDATE_REFERRAL_SETTINGS',
      target: 'settings/referrals',
      details: `Updated referral settings: enabled=${updatePayload.enabled}, comm=${updatePayload.commissionPercentage}%, min=${updatePayload.minWithdrawal}`,
      timestamp: Date.now()
    });

    return NextResponse.json({
      success: true,
      message: 'Referral settings updated successfully',
      settings: updatePayload
    });
  } catch (error: any) {
    console.error('[Admin Referral Settings Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Failed to update referral settings' }, { status: 500 });
  }
}

