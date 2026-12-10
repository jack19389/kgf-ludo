import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyAdminSession, UnauthorizedError } from '@/lib/auth/server';
import { getReferralSettings } from '@/lib/referral/service';

export async function GET(req: NextRequest) {
  try {
    await verifyAdminSession(req);

    const settings = await getReferralSettings();

    // 1. Count Total Referrals
    const referralsSnap = await adminDb.collection('referrals').get();
    const totalReferrals = referralsSnap.size;

    let activeReferrals = 0;
    let totalReferredProfit = 0;
    referralsSnap.forEach((doc) => {
      const data = doc.data();
      if ((data.matchesPlayed || 0) > 0) activeReferrals++;
      totalReferredProfit += (data.totalWinningsProfit || 0);
    });

    // 2. Aggregate Transactions
    const txSnap = await adminDb.collection('referralTransactions')
      .orderBy('createdAt', 'desc')
      .limit(1000)
      .get();

    let totalCommissionIssued = 0;
    let totalPlatformFeeDeducted = 0;
    txSnap.forEach((doc) => {
      const data = doc.data();
      if (data.status === 'CREDITED') {
        totalCommissionIssued += (data.commissionAmount || 0);
        totalPlatformFeeDeducted += (data.commissionAmount || 0);
      }
    });

    // 3. Aggregate Withdrawals
    const withdrawalsSnap = await adminDb.collection('referralWithdrawals').get();
    let pendingWithdrawalsCount = 0;
    let pendingWithdrawalsAmount = 0;
    let totalPaidCommissions = 0;

    withdrawalsSnap.forEach((doc) => {
      const data = doc.data();
      if (data.status === 'PENDING') {
        pendingWithdrawalsCount++;
        pendingWithdrawalsAmount += (data.amount || 0);
      } else if (data.status === 'APPROVED') {
        totalPaidCommissions += (data.amount || 0);
      }
    });

    return NextResponse.json({
      success: true,
      stats: {
        totalReferrals,
        activeReferrals,
        totalCommissionIssued: Number(totalCommissionIssued.toFixed(2)),
        pendingWithdrawalsCount,
        pendingWithdrawalsAmount: Number(pendingWithdrawalsAmount.toFixed(2)),
        totalPaidCommissions: Number(totalPaidCommissions.toFixed(2)),
        totalReferredProfit: Number(totalReferredProfit.toFixed(2)),
        totalPlatformFeeDeducted: Number(totalPlatformFeeDeducted.toFixed(2))
      },
      settings
    });
  } catch (error: any) {
    console.error('[Admin Referral Stats Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode || 403 });
    }
    return NextResponse.json({ error: error.message || 'Failed to fetch admin referral stats' }, { status: 500 });
  }
}

