import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyAdminSession } from '@/lib/auth/server';
import { ADMIN_SESSION_COOKIE } from '@/lib/admin/sessions';

export async function POST(req: NextRequest) {
  try {
    const authCtx = await verifyAdminSession(req, { touchActivity: false });
    const now = Date.now();
    if (now - Number(authCtx.sessionData.lastActiveAt || 0) >= 20_000) {
      await adminDb.collection('adminSessions').doc(authCtx.sessionId).set(
        {
          lastActiveAt: now,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    return NextResponse.json({
      success: true,
      active: true,
      sessionId: authCtx.sessionId,
      isSuperAdmin: authCtx.isSuperAdmin,
      lastActiveAt: now,
    });
  } catch (error: any) {
    if (error instanceof UnauthorizedError) {
      const res = NextResponse.json(
        { active: false, error: error.message, code: error.code || 'SESSION_REVOKED' },
        { status: error.statusCode || 401 }
      );
      if (error.statusCode === 401) {
        res.cookies.delete(ADMIN_SESSION_COOKIE);
      }
      return res;
    }
    return NextResponse.json({ active: false, error: 'Session heartbeat failed' }, { status: 500 });
  }
}
