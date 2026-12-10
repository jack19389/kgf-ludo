import { NextRequest, NextResponse } from 'next/server';
import { UnauthorizedError, verifyIdTokenWithRevocationCheck } from '@/lib/auth/server';
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_MS,
  extractAdminSessionIdFromRequest,
} from '@/lib/admin/sessions';
import { registerOrVerifyAdminSession } from '@/lib/admin/sessionServer';

export async function POST(req: NextRequest) {
  try {
    const decoded = await verifyIdTokenWithRevocationCheck(req, true);
    const body = await req.json().catch(() => ({}));

    const deviceId = typeof body?.deviceId === 'string' ? body.deviceId : '';
    const explicitLogin = Boolean(body?.explicitLogin);
    const existingSessionId =
      (typeof body?.existingSessionId === 'string' && body.existingSessionId.trim()) ||
      extractAdminSessionIdFromRequest(req) ||
      null;

    const result = await registerOrVerifyAdminSession({
      uid: decoded.uid,
      tokenAuthTimeSec: typeof decoded.auth_time === 'number' ? decoded.auth_time : undefined,
      deviceId,
      existingSessionId,
      explicitLogin,
      headers: req.headers,
      clientHint: body?.clientHint && typeof body.clientHint === 'object' ? body.clientHint : null,
    });

    if (!result.ok) {
      const res = NextResponse.json(
        { error: result.error, code: result.code },
        { status: result.statusCode }
      );
      if (result.statusCode === 401) {
        res.cookies.delete(ADMIN_SESSION_COOKIE);
      }
      return res;
    }

    const res = NextResponse.json({
      success: true,
      created: result.created,
      sessionId: result.session.sessionId,
      session: result.session,
    });

    res.cookies.set(ADMIN_SESSION_COOKIE, result.session.sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: Math.floor(ADMIN_SESSION_TTL_MS / 1000),
    });

    return res;
  } catch (error: any) {
    if (error instanceof UnauthorizedError) {
      const res = NextResponse.json(
        { error: error.message, code: error.code || 'UNAUTHORIZED' },
        { status: error.statusCode || 401 }
      );
      res.cookies.delete(ADMIN_SESSION_COOKIE);
      return res;
    }
    console.error('[Admin Session Register Error]:', error);
    return NextResponse.json({ error: error.message || 'Failed to register admin session' }, { status: 500 });
  }
}
