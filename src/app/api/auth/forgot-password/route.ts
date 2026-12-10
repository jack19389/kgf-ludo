import { NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase/admin';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(req: Request) {
  try {
    const ip = req.headers.get('x-forwarded-for') || 'unknown';
    if (!checkRateLimit(ip, 5, 60000)) { // 5 requests per minute
      return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });
    }

    const { email } = await req.json();

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
    }

    const cleanEmail = email.trim().toLowerCase();

    // 1. Verify existence in Firebase Authentication
    try {
      await adminAuth.getUserByEmail(cleanEmail);
    } catch (err: any) {
      if (err.code === 'auth/user-not-found') {
        return NextResponse.json({ 
          error: 'No account found with this email address. Please check your email or register.' 
        }, { status: 404 });
      }
      console.error('[Forgot Password Auth Check Error]:', err);
      throw err;
    }

    // 2. User exists! Trigger the password reset email via Identity Toolkit REST API
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    if (!apiKey) {
      console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY in environment');
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
    }

    const resetRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestType: 'PASSWORD_RESET',
        email: cleanEmail
      })
    });

    const resetData = await resetRes.json();

    if (!resetRes.ok) {
      console.error('[Forgot Password Send Error]:', resetData);
      let errMsg = 'Failed to send password reset email. Please try again later.';
      if (resetData.error?.message === 'EMAIL_NOT_FOUND') {
        errMsg = 'No account found with this email address.';
        return NextResponse.json({ error: errMsg }, { status: 404 });
      }
      return NextResponse.json({ error: errMsg }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      message: 'Password reset email sent! Check your inbox.'
    });

  } catch (error: any) {
    console.error('[Forgot Password Error]:', error);
    return NextResponse.json({ error: 'An unexpected error occurred. Please try again.' }, { status: 500 });
  }
}

