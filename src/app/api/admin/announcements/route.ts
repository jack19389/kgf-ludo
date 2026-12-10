import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

const ADMIN_ANNOUNCEMENT_TYPE = 'ADMIN_ANNOUNCEMENT';

async function requireAdmin(req: NextRequest): Promise<string> {
  const callerId = await verifyRequestUser(req);
  const callerDoc = await adminDb.collection('users').doc(callerId).get();
  if (!callerDoc.exists || !['ADMIN', 'SUPER_ADMIN'].includes(callerDoc.data()?.role)) {
    throw new UnauthorizedError('Administrative privileges required to manage announcements.');
  }
  return callerId;
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);

    const [notifSnap, usersSnap] = await Promise.all([
      adminDb
        .collection('notifications')
        .where('type', '==', ADMIN_ANNOUNCEMENT_TYPE)
        .get(),
      adminDb.collection('users').get(),
    ]);

    const userMap = new Map<string, { name: string; phone?: string; email?: string }>();
    usersSnap.forEach((doc) => {
      const d = doc.data();
      userMap.set(doc.id, {
        name: d.displayName || d.fullName || 'Player',
        phone: d.phoneNumber || d.phone || undefined,
        email: d.email || undefined,
      });
    });

    const items = notifSnap.docs
      .map((doc) => {
        const d = doc.data();
        const target = d.userId ? userMap.get(String(d.userId)) : undefined;
        return {
          id: doc.id,
          userId: d.userId || '',
          userName: target?.name || 'Unknown User',
          userPhone: target?.phone || null,
          userEmail: target?.email || null,
          title: d.title || 'Personal Announcement',
          message: d.message || '',
          read: Boolean(d.read),
          sentBy: d.sentBy || null,
          createdAt: Number(d.createdAt || 0),
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 60);

    return NextResponse.json({ success: true, announcements: items });
  } catch (error: any) {
    console.error('[Admin Announcements GET] Error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Failed to fetch user announcements' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminId = await requireAdmin(req);
    const body = await req.json();

    const targetUserId = typeof body?.targetUserId === 'string' ? body.targetUserId.trim() : '';
    const title =
      typeof body?.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : 'Personal Announcement from Admin';
    const message = typeof body?.message === 'string' ? body.message.trim() : '';

    if (!targetUserId) {
      return NextResponse.json({ error: 'Target user is required.' }, { status: 400 });
    }
    if (!message || message.length > 1000) {
      return NextResponse.json(
        { error: 'Announcement message is required (max 1000 characters).' },
        { status: 400 }
      );
    }

    const userDoc = await adminDb.collection('users').doc(targetUserId).get();
    if (!userDoc.exists) {
      return NextResponse.json({ error: 'Target user not found.' }, { status: 404 });
    }

    const now = Date.now();
    const notifRef = adminDb.collection('notifications').doc();
    const payload = {
      id: notifRef.id,
      userId: targetUserId,
      type: ADMIN_ANNOUNCEMENT_TYPE,
      title,
      message,
      matchId: null,
      read: false,
      sentBy: adminId,
      createdAt: now,
    };

    const auditRef = adminDb.collection('auditLogs').doc();
    const batch = adminDb.batch();
    batch.set(notifRef, payload);
    batch.set(auditRef, {
      id: auditRef.id,
      admin: adminId,
      action: 'SEND_USER_ANNOUNCEMENT',
      target: targetUserId,
      details: `${title}: ${message.slice(0, 140)}`,
      createdAt: FieldValue.serverTimestamp(),
      timestamp: now,
    });
    await batch.commit();

    const userData = userDoc.data() || {};
    return NextResponse.json({
      success: true,
      message: 'Announcement sent to user!',
      announcement: {
        ...payload,
        userName: userData.displayName || userData.fullName || 'Player',
        userPhone: userData.phoneNumber || userData.phone || null,
        userEmail: userData.email || null,
      },
    });
  } catch (error: any) {
    console.error('[Admin Announcements POST] Error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Failed to send announcement' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireAdmin(req);
    const idParam = req.nextUrl.searchParams.get('id');
    let targetId = idParam ? idParam.trim() : '';
    if (!targetId) {
      try {
        const body = await req.json();
        if (typeof body?.id === 'string') targetId = body.id.trim();
      } catch {
        // Ignore empty body
      }
    }

    if (!targetId) {
      return NextResponse.json({ error: 'Announcement ID is required.' }, { status: 400 });
    }

    const docRef = adminDb.collection('notifications').doc(targetId);
    const snap = await docRef.get();
    if (!snap.exists || snap.data()?.type !== ADMIN_ANNOUNCEMENT_TYPE) {
      return NextResponse.json({ error: 'Announcement not found.' }, { status: 404 });
    }

    await docRef.delete();
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[Admin Announcements DELETE] Error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Failed to delete announcement' }, { status: 500 });
  }
}
