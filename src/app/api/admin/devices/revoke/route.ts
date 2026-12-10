import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyAdminSession } from '@/lib/auth/server';
import { ADMIN_SESSION_COOKIE } from '@/lib/admin/sessions';
import { revokeAdminSessionsInBackend } from '@/lib/admin/sessionServer';

export async function POST(req: NextRequest) {
  try {
    const authCtx = await verifyAdminSession(req, { requireSuperAdmin: true });
    const body = await req.json().catch(() => ({}));

    const action = body?.action;
    const targetSessionId = typeof body?.sessionId === 'string' ? body.sessionId.trim() : undefined;

    if (action !== 'REVOKE_ONE' && action !== 'REVOKE_ALL_OTHER') {
      return NextResponse.json({ error: 'Invalid revoke action' }, { status: 400 });
    }
    if (action === 'REVOKE_ONE' && !targetSessionId) {
      return NextResponse.json({ error: 'sessionId is required' }, { status: 400 });
    }

    const callerEmail = String(authCtx.userData.email || authCtx.sessionData.adminEmail || 'superadmin@kgfludo.com');
    const result = await revokeAdminSessionsInBackend({
      callerUid: authCtx.uid,
      callerEmail,
      callerSessionId: authCtx.sessionId,
      action,
      targetSessionId,
    });

    const auditRef = adminDb.collection('auditLogs').doc();
    await auditRef.set({
      id: auditRef.id,
      admin: authCtx.uid,
      adminName: authCtx.userData.displayName || callerEmail,
      action: action === 'REVOKE_ALL_OTHER' ? 'ADMIN_REMOTE_LOGOUT_ALL_OTHER' : 'ADMIN_REMOTE_LOGOUT_DEVICE',
      target: targetSessionId || 'ALL_OTHER_DEVICES',
      details: `Revoked ${result.revokedCount} admin session(s): ${result.revokedSessionIds.join(', ') || 'none'}`,
      timestamp: Date.now(),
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
    const msg = error?.message || 'Failed to revoke session';
    if (msg.startsWith('FORBIDDEN:')) {
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    if (msg.startsWith('NOT_FOUND:')) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
    if (msg.startsWith('BAD_REQUEST:')) {
      return NextResponse.json({ error: msg }, { status: 400 });
    }
    console.error('[Admin Devices Revoke Error]:', error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
