import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyAdminSession } from '@/lib/auth/server';
import {
  ADMIN_SESSION_COOKIE,
  AdminLoginHistoryRecord,
  AdminSessionRecord,
} from '@/lib/admin/sessions';
import { cleanupExpiredAdminSessions } from '@/lib/admin/sessionServer';

export async function GET(req: NextRequest) {
  try {
    const authCtx = await verifyAdminSession(req, { requireSuperAdmin: true });
    const now = Date.now();

    await cleanupExpiredAdminSessions(adminDb, now);

    const [adminsSnap, sessionsSnap, historySnap] = await Promise.all([
      adminDb.collection('users').where('role', 'in', ['ADMIN', 'SUPER_ADMIN']).get(),
      adminDb.collection('adminSessions').orderBy('lastActiveAt', 'desc').limit(200).get(),
      adminDb.collection('adminLoginHistory').orderBy('timestamp', 'desc').limit(300).get(),
    ]);

    const adminAccounts = adminsSnap.docs.map((d) => {
      const u = d.data();
      return {
        uid: d.id,
        displayName: u.displayName || u.email || 'Admin',
        email: u.email || '',
        role: u.role || 'ADMIN',
        status: u.status || 'ACTIVE',
      };
    });

    const sessions = sessionsSnap.docs.map((d) => {
      const s = d.data() as AdminSessionRecord;
      const effectiveStatus =
        s.status === 'ACTIVE' && Number(s.expiresAt || 0) <= now ? 'EXPIRED' : s.status;
      return {
        ...s,
        id: d.id,
        status: effectiveStatus,
        isCurrentSession: d.id === authCtx.sessionId,
      };
    });

    const history = historySnap.docs.map((d) => ({
      ...(d.data() as AdminLoginHistoryRecord),
      id: d.id,
    }));

    const activeSessionsList = sessions.filter((s) => s.status === 'ACTIVE');
    const uniqueDevices = new Set(activeSessionsList.map((s) => s.deviceId || s.id));
    const cutoff24h = now - 24 * 60 * 60 * 1000;
    const recentHistory = history.filter((h) => Number(h.timestamp || 0) >= cutoff24h);
    const recentLoginAttempts = recentHistory.filter(
      (h) => h.eventType === 'LOGIN_SUCCESS' || h.eventType === 'LOGIN_FAILED'
    ).length;
    const failedLoginAttempts = recentHistory.filter((h) => h.eventType === 'LOGIN_FAILED').length;

    return NextResponse.json({
      success: true,
      currentSessionId: authCtx.sessionId,
      stats: {
        totalAdminAccounts: adminAccounts.length,
        activeSessions: activeSessionsList.length,
        loggedInDevices: uniqueDevices.size,
        recentLoginAttempts,
        failedLoginAttempts,
      },
      adminAccounts,
      sessions,
      history,
    });
  } catch (error: any) {
    if (error instanceof UnauthorizedError) {
      const res = NextResponse.json(
        { error: error.message, code: error.code || 'UNAUTHORIZED' },
        { status: error.statusCode || 403 }
      );
      if (error.statusCode === 401) {
        res.cookies.delete(ADMIN_SESSION_COOKIE);
      }
      return res;
    }
    console.error('[Admin Devices GET Error]:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch device sessions' }, { status: 500 });
  }
}
