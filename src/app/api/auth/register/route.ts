import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(req: Request) {
  try {
    const ip = req.headers.get('x-forwarded-for') || 'unknown';
    if (!checkRateLimit(ip, 5, 60000)) { // 5 requests per minute
      return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });
    }

    const { fullName, phoneNumber, email, password } = await req.json();

    if (!fullName || !phoneNumber || !email || !password) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Normalize phone number to consistent E.164 international format
    let cleanPhone = phoneNumber.replace(/[^0-9+]/g, '');
    if (!cleanPhone.startsWith('+')) {
      if (cleanPhone.length === 10) cleanPhone = '+91' + cleanPhone;
      else if (cleanPhone.length === 12 && cleanPhone.startsWith('91')) cleanPhone = '+' + cleanPhone;
      else cleanPhone = '+91' + cleanPhone;
    }

    // Use a Firestore transaction for atomic phone-number uniqueness mapping
    // This strictly prevents concurrent registration race conditions
    const phoneMappingRef = adminDb.collection('phoneMappings').doc(cleanPhone);
    const emailMappingRef = adminDb.collection('emailMappings').doc(email.toLowerCase());

    const result = await adminDb.runTransaction(async (transaction) => {
      const phoneDoc = await transaction.get(phoneMappingRef);
      if (phoneDoc.exists) {
        throw new Error('PHONE_ALREADY_REGISTERED');
      }
      
      const emailDoc = await transaction.get(emailMappingRef);
      if (emailDoc.exists) {
        throw new Error('EMAIL_ALREADY_REGISTERED');
      }

      // If checks pass, we can safely create the Auth account
      // (This will also atomically enforce uniqueness, but we use the mapping doc as requested for absolute certainty)
      const userRecord = await adminAuth.createUser({
        email,
        emailVerified: false,
        phoneNumber: cleanPhone,
        password,
        displayName: fullName,
        disabled: false,
      });

      // Provision user profile preserving existing schema + explicitly unverified phone
      const userRef = adminDb.collection('users').doc(userRecord.uid);
      transaction.set(userRef, {
        uid: userRecord.uid,
        phoneNumber: userRecord.phoneNumber,
        phoneVerified: false, // Explicitly false as requested
        email: userRecord.email,
        displayName: userRecord.displayName,
        balance: 0,
        lockedBalance: 0,
        role: 'USER',
        createdAt: Date.now(),
        status: 'ACTIVE'
      });

      // Commit the unique mappings
      transaction.set(phoneMappingRef, { uid: userRecord.uid, createdAt: Date.now() });
      transaction.set(emailMappingRef, { uid: userRecord.uid, createdAt: Date.now() });

      return userRecord;
    });

    // Generate secure custom token to authenticate on frontend
    const customToken = await adminAuth.createCustomToken(result.uid);
    return NextResponse.json({ customToken });

  } catch (error: any) {
    console.error('Registration error:', error);
    let message = 'Failed to create account. Please try again.';
    
    if (error.message === 'PHONE_ALREADY_REGISTERED' || error.code === 'auth/phone-number-already-exists') {
      message = 'This phone number is already registered. Please sign in or use another number.';
    } else if (error.message === 'EMAIL_ALREADY_REGISTERED' || error.code === 'auth/email-already-exists') {
      message = 'Email is already in use.';
    } else if (error.code === 'auth/invalid-password') {
      message = 'Password must be at least 6 characters.';
    }

    return NextResponse.json({ error: message }, { status: 400 });
  }
}
