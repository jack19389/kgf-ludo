import { NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { checkRateLimit } from '@/lib/rate-limit';
import { generateRandomReferralCode, registerReferralInTransaction, resolveActiveReferrerByCode } from '@/lib/referral/service';
import { toIndiaE164Phone } from '@/lib/utils/phone';
import crypto from 'crypto';

export async function POST(req: Request) {
  try {
    const ip = req.headers.get('x-forwarded-for') || 'unknown';
    if (!checkRateLimit(ip, 5, 60000)) { // 5 requests per minute
      return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });
    }

    const { fullName, phoneNumber, email, password, referralCode } = await req.json();

    if (!fullName || !phoneNumber || !email || !password) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const cleanPhone = toIndiaE164Phone(String(phoneNumber));
    if (!cleanPhone) {
      return NextResponse.json({ error: 'Please enter a valid 10-digit mobile number.' }, { status: 400 });
    }

    // 1. Verify existence against Firebase Auth first
    let existingAuthByEmail = false;
    try {
      await adminAuth.getUserByEmail(email);
      existingAuthByEmail = true;
    } catch (e: any) {
      if (e.code !== 'auth/user-not-found') throw e;
    }

    if (existingAuthByEmail) {
      return NextResponse.json({ error: 'Email is already in use.' }, { status: 400 });
    }

    let existingAuthByPhone = false;
    try {
      await adminAuth.getUserByPhoneNumber(cleanPhone);
      existingAuthByPhone = true;
    } catch (e: any) {
      if (e.code !== 'auth/user-not-found') throw e;
    }

    if (existingAuthByPhone) {
      return NextResponse.json({ error: 'This phone number is already registered. Please sign in or use another number.' }, { status: 400 });
    }

    // Validate submitted referral code before creating Auth user
    const cleanReferralCode = typeof referralCode === 'string' ? referralCode.trim().toUpperCase() : '';
    if (cleanReferralCode) {
      const resolvedReferrer = await resolveActiveReferrerByCode(cleanReferralCode);
      if (!resolvedReferrer) {
        return NextResponse.json(
          { error: 'Invalid or inactive referral code. Please check the code or clear it to create an account.' },
          { status: 400 }
        );
      }
    }

    // Use a Firestore transaction for atomic phone-number and email uniqueness mapping
    // This strictly prevents concurrent registration race conditions
    const phoneMappingRef = adminDb.collection('phoneMappings').doc(cleanPhone);
    const emailMappingRef = adminDb.collection('emailMappings').doc(email.toLowerCase());

    const result = await adminDb.runTransaction(async (transaction) => {
      const phoneDoc = await transaction.get(phoneMappingRef);
      // Only block if mapping exists AND Auth user is valid (orphans are allowed to overwrite)
      if (phoneDoc.exists && existingAuthByPhone) {
        throw new Error('PHONE_ALREADY_REGISTERED');
      }

      const emailDoc = await transaction.get(emailMappingRef);
      if (emailDoc.exists && existingAuthByEmail) {
        throw new Error('EMAIL_ALREADY_REGISTERED');
      }

      // If checks pass, create the Auth account
      const userRecord = await adminAuth.createUser({
        email,
        emailVerified: false,
        phoneNumber: cleanPhone,
        password,
        displayName: fullName,
        disabled: false,
      });

      // Generate a unique personal referral code for the new user
      let myReferralCode = generateRandomReferralCode();
      const existingCodeDoc = await transaction.get(adminDb.collection('referralCodes').doc(myReferralCode));
      if (existingCodeDoc.exists) {
        myReferralCode = `KGF${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      }

      // Check and process referral link relationship if a referral code was submitted
      let referredBy: string | null = null;
      if (referralCode) {
        const referralResult = await registerReferralInTransaction(transaction, {
          newUserId: userRecord.uid,
          newUserName: fullName,
          newUserPhone: cleanPhone,
          referralCode
        });
        if (referralResult) {
          referredBy = referralResult.referrerId;
        }
      }

      // Provision user profile preserving existing schema + referral attributes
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
        status: 'ACTIVE',
        referralCode: myReferralCode,
        referredBy: referredBy || null,
        referralCount: 0
      });

      // Map referral code to user UID
      transaction.set(adminDb.collection('referralCodes').doc(myReferralCode), {
        uid: userRecord.uid,
        createdAt: Date.now()
      });

      // Initialize the new user's own separate referral wallet
      const walletRef = adminDb.collection('referralWallets').doc(userRecord.uid);
      transaction.set(walletRef, {
        userId: userRecord.uid,
        totalEarned: 0,
        availableBalance: 0,
        pendingBalance: 0,
        withdrawnBalance: 0,
        status: 'ACTIVE',
        createdAt: Date.now(),
        updatedAt: Date.now()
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
