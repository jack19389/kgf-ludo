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

    // 1. Delete from Cloud Firestore users collection
    const userRef = adminDb.collection('users').doc(targetUserId);
    const userDoc = await userRef.get();
    
    if (userDoc.exists) {
      await userRef.delete();
    }

    // 2. Delete from Firebase Authentication (if exists in Auth)
    try {
      await adminAuth.deleteUser(targetUserId);
    } catch (authErr: any) {
      // If user was already deleted from Auth or user-not-found, ignore and proceed
      if (authErr.code !== 'auth/user-not-found') {
        console.warn('Firebase Auth user delete warning:', authErr);
      }
    }

    // 3. Clean up any WAITING public games created by this user
    try {
      const publicGames = await adminDb.collection('publicGames')
        .where('creatorId', '==', targetUserId)
        .where('status', '==', 'WAITING')
        .get();
      
      const batch = adminDb.batch();
      publicGames.forEach((doc) => {
        batch.delete(doc.ref);
      });
      await batch.commit();
    } catch (cleanupErr) {
      console.warn('Public games cleanup warning:', cleanupErr);
    }

    // 4. Log admin audit
    try {
      await adminDb.collection('auditLogs').add({
        action: 'DELETE_USER',
        targetUserId,
        adminUserId,
        adminName: adminDoc.data()?.displayName || 'Admin',
        timestamp: Date.now()
      });
    } catch (auditErr) {
      console.warn('Audit log write error:', auditErr);
    }

    return NextResponse.json({
      success: true,
      message: `User ${targetUserId} permanently deleted from both Firestore and Authentication.`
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
