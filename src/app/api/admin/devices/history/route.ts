import { NextRequest, NextResponse } from 'next/server';
import { UnauthorizedError, verifyAdminSession } from '@/lib/auth/server';
import { ADMIN_SESSION_COOKIE } from '@/lib/admin/sessions';
import { clearAdminLoginHistoryInBackend } from '@/lib/admin/sessionServer';

async function handleClearHistory(req: NextRequest) {
  try {
    const authCtx = await verifyAdminSession(req, { requireSuperAdmin: true });
    const body = await req.json().catch(() => ({}));
    const includeEndedSessions = body?.includeEndedSessions !== false;

    const callerEmail = String(
      authCtx.userData.email || authCtx.sessionData.adminEmail || 'superadmin@kgfludo.com'
    );

    const result = await clearAdminLoginHistoryInBackend({
      callerUid: authCtx.uid,
      callerEmail,
      includeEndedSessions,
    });

    return NextResponse.json({
      success: true,
      ...result,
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
    const msg = error?.message || 'Failed to clear admin login history';
    if (msg.startsWith('FORBIDDEN:')) {
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    console.error('[Admin Clear Login History Error]:', error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  return handleClearHistory(req);
}

export async function POST(req: NextRequest) {
  return handleClearHistory(req);
}
