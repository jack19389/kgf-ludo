import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminAuth } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';

export async function GET(req: NextRequest) {
  try {
    const adminUserId = await verifyRequestUser(req);

    // Verify admin role
    const adminDoc = await adminDb.collection('users').doc(adminUserId).get();
    if (!adminDoc.exists || !['ADMIN', 'SUPER_ADMIN'].includes(adminDoc.data()?.role)) {
      return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
    }

    const snapshot = await adminDb.collection('users').get();
    const users: any[] = [];
    
    snapshot.forEach((doc) => {
      users.push({ id: doc.id, ...doc.data() });
    });

    return NextResponse.json({ success: true, users });
  } catch (error: any) {
    console.error('Fetch users error:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch users' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const adminUserId = await verifyRequestUser(req);

    // Verify admin role
    const adminDoc = await adminDb.collection('users').doc(adminUserId).get();
    if (!adminDoc.exists || !['ADMIN', 'SUPER_ADMIN'].includes(adminDoc.data()?.role)) {
      return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const targetUserId = searchParams.get('userId');

    if (!targetUserId) {
      return NextResponse.json({ error: 'Missing userId parameter' }, { status: 400 });
    }

    // 1. Fetch user data from Firestore & Auth before deleting so we can clean up all mappings
    const userRef = adminDb.collection('users').doc(targetUserId);
    const userDoc = await userRef.get();
    const userData = userDoc.exists ? userDoc.data() : null;

    let authUser: any = null;
    try {
      authUser = await adminAuth.getUser(targetUserId);
    } catch (e: any) {
      if (e.code !== 'auth/user-not-found') {
        console.warn('Firebase Auth user lookup warning:', e);
      }
    }

    const email = userData?.email || authUser?.email;
    const phone = userData?.phoneNumber || authUser?.phoneNumber;
    const referralCode = userData?.referralCode;

    const batch = adminDb.batch();

    // 2. Delete user profile doc from 'users'
    if (userDoc.exists) {
      batch.delete(userRef);
    }

    // 3. Delete email mapping (by doc ID & by uid query)
    if (email) {
      batch.delete(adminDb.collection('emailMappings').doc(email.toLowerCase()));
    }
    const emailMappingsQuery = await adminDb.collection('emailMappings')
      .where('uid', '==', targetUserId)
      .get();
    emailMappingsQuery.forEach((doc) => {
      batch.delete(doc.ref);
    });

    // 4. Delete phone mapping (by doc ID & by uid query)
    if (phone) {
      batch.delete(adminDb.collection('phoneMappings').doc(phone));
    }
    const phoneMappingsQuery = await adminDb.collection('phoneMappings')
      .where('uid', '==', targetUserId)
      .get();
    phoneMappingsQuery.forEach((doc) => {
      batch.delete(doc.ref);
    });

    // 5. Delete referralCode mapping (by doc ID & by uid query)
    if (referralCode) {
      batch.delete(adminDb.collection('referralCodes').doc(referralCode));
    }
    const referralCodesQuery = await adminDb.collection('referralCodes')
      .where('uid', '==', targetUserId)
      .get();
    referralCodesQuery.forEach((doc) => {
      batch.delete(doc.ref);
    });

    // 6. Delete referral wallet doc
    batch.delete(adminDb.collection('referralWallets').doc(targetUserId));

    // 7. Delete referral relationship doc
    batch.delete(adminDb.collection('referrals').doc(targetUserId));

    // 8. Clean up any WAITING public games created by this user
    try {
      const publicGames = await adminDb.collection('publicGames')
        .where('creatorId', '==', targetUserId)
        .where('status', '==', 'WAITING')
        .get();
      publicGames.forEach((doc) => {
        batch.delete(doc.ref);
      });
    } catch (cleanupErr) {
      console.warn('Public games cleanup warning:', cleanupErr);
    }

    // Commit all Firestore deletes atomically
    await batch.commit();

    // 9. Delete from Firebase Authentication (if exists in Auth)
    try {
      await adminAuth.deleteUser(targetUserId);
    } catch (authErr: any) {
      if (authErr.code !== 'auth/user-not-found') {
        console.warn('Firebase Auth user delete warning:', authErr);
      }
    }

    // 10. Log admin audit
    try {
      await adminDb.collection('auditLogs').add({
        action: 'DELETE_USER',
        targetUserId,
        deletedEmail: email || null,
        deletedPhone: phone || null,
        deletedReferralCode: referralCode || null,
        adminUserId,
        adminName: adminDoc.data()?.displayName || 'Admin',
        timestamp: Date.now()
      });
    } catch (auditErr) {
      console.warn('Audit log write error:', auditErr);
    }

    return NextResponse.json({
      success: true,
      message: `User ${targetUserId} permanently deleted from Firestore (users, emailMappings, phoneMappings, referralCodes, wallets) and Authentication.`
    });
  } catch (error: any) {
    console.error('Delete user error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete user' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const adminUserId = await verifyRequestUser(req);

    // Verify admin role
    const adminDoc = await adminDb.collection('users').doc(adminUserId).get();
    if (!adminDoc.exists || !['ADMIN', 'SUPER_ADMIN'].includes(adminDoc.data()?.role)) {
      return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
    }

    const { targetUserId, status } = await req.json();

    if (!targetUserId || !['ACTIVE', 'SUSPENDED', 'BLOCKED'].includes(status)) {
      return NextResponse.json({ error: 'Invalid userId or status' }, { status: 400 });
    }

    await adminDb.collection('users').doc(targetUserId).update({
      status,
      statusUpdatedAt: Date.now(),
      statusUpdatedBy: adminUserId
    });

    return NextResponse.json({
      success: true,
      message: `User status updated to ${status}`
    });
  } catch (error: any) {
    console.error('Update user status error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update user status' }, { status: 500 });
  }
}
