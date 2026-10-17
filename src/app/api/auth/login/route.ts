import { NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase/admin';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(req: Request) {
  try {
    const ip = req.headers.get('x-forwarded-for') || 'unknown';
    if (!checkRateLimit(ip, 10, 60000)) { // 10 login attempts per minute
      return NextResponse.json({ error: 'Too many attempts. Please try again later.' }, { status: 429 });
    }

    const { phoneNumber, password } = await req.json();

    if (!phoneNumber || !password) {
      return NextResponse.json({ error: 'Missing phone number or password' }, { status: 400 });
    }

    let cleanPhone = phoneNumber.replace(/[^0-9+]/g, '');
    if (!cleanPhone.startsWith('+')) {
      if (cleanPhone.length === 10) cleanPhone = '+91' + cleanPhone;
      else if (cleanPhone.length === 12 && cleanPhone.startsWith('91')) cleanPhone = '+' + cleanPhone;
      else cleanPhone = '+91' + cleanPhone;
    }

    // 1. Lookup user by phone number to get their email
    let userRecord;
    try {
      userRecord = await adminAuth.getUserByPhoneNumber(cleanPhone);
    } catch (err: any) {
      if (err.code === 'auth/user-not-found') {
        return NextResponse.json({ error: 'Account not found. Please sign up first.' }, { status: 404 });
      }
      throw err;
    }

    if (!userRecord.email) {
      return NextResponse.json({ 
        error: 'This account was created without a password. Please contact support to link an email and set a password.' 
      }, { status: 403 });
    }

    // 2. Verify password securely using Identity Toolkit REST API
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    if (!apiKey) {
      console.error('Missing NEXT_PUBLIC_FIREBASE_API_KEY in environment variables');
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
    }

    const signInRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: userRecord.email,
        password: password,
        returnSecureToken: true
      })
    });

    const signInData = await signInRes.json();

    if (!signInRes.ok) {
      let message = 'Invalid phone number or password.';
      if (signInData.error?.message === 'INVALID_LOGIN_CREDENTIALS') {
        message = 'Invalid phone number or password.';
      } else if (signInData.error?.message === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
        message = 'Too many failed login attempts. Please try again later.';
      }
      return NextResponse.json({ error: message }, { status: 401 });
    }

    // 3. Password is valid! Mint a custom token for the frontend to sign in
    const customToken = await adminAuth.createCustomToken(userRecord.uid);
    return NextResponse.json({ customToken });
    
  } catch (error: any) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'An unexpected error occurred during login.' }, { status: 500 });
  }
}
