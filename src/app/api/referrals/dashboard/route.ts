import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { getReferralDashboard } from '@/lib/referral/service';

export async function GET(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const origin = req.nextUrl.origin || '';

    const dashboardData = await getReferralDashboard(userId, origin);
    return NextResponse.json({
      success: true,
      data: dashboardData
    });
  } catch (error: any) {
    console.error('[Referrals Dashboard API Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json({ error: error.message || 'Failed to load referral dashboard' }, { status: 500 });
  }
}

