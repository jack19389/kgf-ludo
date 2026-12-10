import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { requestReferralWithdrawal } from '@/lib/referral/service';
import { sanitizePhoneInput } from '@/lib/utils/phone';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const body = await req.json();

    const { amount, method, paymentAddress } = body;

    if (!amount || typeof amount !== 'number' || amount <= 0) {
      return NextResponse.json({ error: 'Please enter a valid positive withdrawal amount' }, { status: 400 });
    }

    if (!paymentAddress || typeof paymentAddress !== 'string' || paymentAddress.trim().length === 0) {
      return NextResponse.json({ error: 'Please enter your payment address or UPI ID' }, { status: 400 });
    }

    const payoutMethod = method || 'UPI';
    const cleanAddress =
      payoutMethod === 'PHONE' ? sanitizePhoneInput(paymentAddress) : paymentAddress.trim();

    if (payoutMethod === 'PHONE' && !/^\d{10}$/.test(cleanAddress)) {
      return NextResponse.json(
        { error: 'Please enter a valid 10-digit phone number.' },
        { status: 400 }
      );
    }

    const withdrawal = await requestReferralWithdrawal(userId, {
      amount,
      method: payoutMethod,
      paymentAddress: cleanAddress
    });

    return NextResponse.json({
      success: true,
      message: 'Referral withdrawal request submitted successfully',
      withdrawal
    });
  } catch (error: any) {
    console.error('[Referral Withdraw API Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json({ error: error.message || 'Failed to submit withdrawal request' }, { status: 400 });
  }
}

