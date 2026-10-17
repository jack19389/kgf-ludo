import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminAuth } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';

export async function POST(req: NextRequest) {
  try {
    const adminUserId = await verifyRequestUser(req);
    
    // Verify admin role
    const adminDoc = await adminDb.collection('users').doc(adminUserId).get();
    if (!adminDoc.exists || adminDoc.data()?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
    }

    const { targetUserId, email } = await req.json();

    if (!targetUserId || !email || !email.includes('@')) {
      return NextResponse.json({ error: 'Invalid payload: valid email is required' }, { status: 400 });
    }

    // 1. Update Firebase Auth (this throws if email is already in use)
    await adminAuth.updateUser(targetUserId, { email });

    // 2. Update Firestore user document
    await adminDb.collection('users').doc(targetUserId).update({ email });

    return NextResponse.json({ success: true, message: `Successfully attached email ${email} to user.` });
  } catch (error: any) {
    console.error('Attach Email Error:', error);
    let message = 'Failed to attach email';
    if (error.code === 'auth/email-already-exists') {
      message = 'This email is already linked to another account.';
    }
    return NextResponse.json(
      { error: error.message || message },
      { status: 500 }
    );
  }
}
