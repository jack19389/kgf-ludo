import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyAdminSession, UnauthorizedError } from '@/lib/auth/server';
import {
  ADMIN_SETTLEMENT_ROLES,
  AdminDisputeAction,
  MatchVerificationError,
  declareMatchWinnerOrResolveDispute,
} from '@/lib/matches/verification';

export async function POST(req: NextRequest) {
  try {
    const { uid: callerId } = await verifyAdminSession(req, {
      allowedRoles: ADMIN_SETTLEMENT_ROLES,
    });
    const { matchId, action, winnerId, reason, extensionMinutes } = await req.json();

    if (!matchId || typeof matchId !== 'string') {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    if (!action || typeof action !== 'string') {
      return NextResponse.json({ error: 'Missing dispute action' }, { status: 400 });
    }

    const result = await declareMatchWinnerOrResolveDispute(adminDb, {
      matchId,
      adminId: callerId,
      action: action as AdminDisputeAction,
      winnerId,
      reason: typeof reason === 'string' ? reason : '',
      extensionMinutes: typeof extensionMinutes === 'number' ? extensionMinutes : undefined,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[Admin Dispute Resolve Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode || 403 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof MatchVerificationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
