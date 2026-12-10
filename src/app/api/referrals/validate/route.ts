import { NextRequest, NextResponse } from 'next/server';
import { resolveActiveReferrerByCode } from '@/lib/referral/service';

export async function GET(req: NextRequest) {
  try {
    const code = req.nextUrl.searchParams.get('code') || '';
    const referrer = await resolveActiveReferrerByCode(code);

    if (!referrer) {
      return NextResponse.json({ valid: false });
    }

    return NextResponse.json({
      valid: true,
      referrerName: referrer.displayName,
    });
  } catch (error) {
    console.error('[Referral Validate API Error]:', error);
    return NextResponse.json({ valid: false }, { status: 500 });
  }
}
