import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyIdTokenWithRevocationCheck } from '@/lib/auth/server';
import {
  ADMIN_SESSION_COOKIE,
  AdminSessionRecord,
  extractAdminSessionIdFromRequest,
  parseDeviceMetadata,
} from '@/lib/admin/sessions';
import { recordAdminLoginHistory } from '@/lib/admin/sessionServer';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const sessionId =
      (typeof body?.sessionId === 'string' && body.sessionId.trim()) ||
      extractAdminSessionIdFromRequest(req);

    let callerUid: string | null = null;
    try {
      const decoded = await verifyIdTokenWithRevocationCheck(req, false);
      callerUid = decoded.uid;
    } catch {
      callerUid = null;
    }

    if (sessionId) {
      const sessionRef = adminDb.collection('adminSessions').doc(sessionId);
      const snap = await sessionRef.get();
      if (snap.exists) {
        const s = snap.data() as AdminSessionRecord;
        if (!callerUid || s.adminUid === callerUid) {
          const now = Date.now();
          if (s.status === 'ACTIVE') {
            await sessionRef.set(
              {
                status: 'EXPIRED',
                revokeReason: 'USER_LOGOUT',
                updatedAt: now,
              },
              { merge: true }
            );
            await recordAdminLoginHistory({
              eventType: 'LOGOUT',
              adminUid: s.adminUid,
              adminName: s.adminName,
              adminEmail: s.adminEmail,
              adminRole: s.adminRole,
              sessionId: s.sessionId,
              deviceId: s.deviceId,
              deviceMeta: parseDeviceMetadata(req.headers),
              details: 'Admin logged out manually.',
              timestamp: now,
            });
          }
        }
      }
    }

    const res = NextResponse.json({ success: true });
    res.cookies.delete(ADMIN_SESSION_COOKIE);
    return res;
  } catch (error: any) {
    console.error('[Admin Session Logout Error]:', error);
    const res = NextResponse.json({ success: true });
    res.cookies.delete(ADMIN_SESSION_COOKIE);
    return res;
  }
}
