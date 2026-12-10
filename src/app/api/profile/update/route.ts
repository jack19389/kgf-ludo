import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';
import { FieldValue } from 'firebase-admin/firestore';
import { toIndiaE164Phone } from '@/lib/utils/phone';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const updates = await req.json();

    let normalizedPhone: string | undefined;
    if (updates.phoneNumber !== undefined && String(updates.phoneNumber).trim() !== '') {
      const parsedPhone = toIndiaE164Phone(String(updates.phoneNumber));
      if (!parsedPhone) {
        return NextResponse.json(
          { error: 'Please enter a valid 10-digit phone number.' },
          { status: 400 }
        );
      }
      normalizedPhone = parsedPhone;
    }

    const result = await adminDb.runTransaction(async (transaction) => {
      const userRef = adminDb.collection('users').doc(userId);
      const userDoc = await transaction.get(userRef);

      if (!userDoc.exists) {
        throw new Error('User not found');
      }

      const oldData = userDoc.data()!;
      const newUpdates: any = {};
      const changes: string[] = [];

      if (updates.displayName !== undefined && updates.displayName !== oldData.displayName) {
        newUpdates.displayName = updates.displayName;
        changes.push(`Name changed from '${oldData.displayName || 'None'}' to '${updates.displayName}'`);
      }

      if (normalizedPhone !== undefined && normalizedPhone !== oldData.phoneNumber) {
        newUpdates.phoneNumber = normalizedPhone;
        changes.push(`Phone changed from '${oldData.phoneNumber || 'None'}' to '${normalizedPhone}'`);
      }

      if (updates.photoURL !== undefined && updates.photoURL !== oldData.photoURL) {
        newUpdates.photoURL = updates.photoURL;
        changes.push(`Profile photo updated`);
      }

      // Special dev shortcut handling
      if (updates.role === 'ADMIN' && oldData.role !== 'ADMIN') {
        newUpdates.role = 'ADMIN';
        changes.push(`Dev shortcut used to upgrade role to ADMIN`);
      }

      if (Object.keys(newUpdates).length === 0) {
        return { success: true, message: 'No changes made' };
      }

      // Apply updates to user profile
      transaction.update(userRef, newUpdates);

      // Save to audit logs for Admin visibility
      const logRef = adminDb.collection('auditLogs').doc();
      transaction.set(logRef, {
        id: logRef.id,
        admin: userId, // User acting on their own account
        action: 'USER_PROFILE_UPDATE',
        target: userId,
        details: changes.join(' | '),
        createdAt: FieldValue.serverTimestamp(),
        timestamp: Date.now()
      });

      return { success: true, message: 'Profile updated successfully' };
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Profile update error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update profile' }, { status: 500 });
  }
}
