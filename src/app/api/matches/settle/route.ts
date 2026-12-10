import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import {
  ADMIN_SETTLEMENT_ROLES,
  MatchVerificationError,
  declareMatchWinnerOrResolveDispute,
} from '@/lib/matches/verification';

/**
 * Direct client match settlement is disabled by security policy.
 * Matches settle strictly via:
 *   1) The 7-minute screenshot verification workflow (/api/matches/complete -> /api/matches/evidence -> /api/matches/evidence/finalize)
 *   2) Authorized Administrator decision (/api/admin/matches/resolve)
 */
export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const body = await req.json();
    const { matchId, winnerId, action, reason } = body || {};

    if (!matchId || typeof matchId !== 'string') {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    const callerSnap = await adminDb.collection('users').doc(callerId).get();
    const callerRole = callerSnap.exists ? callerSnap.data()?.role : undefined;
    const isAdmin = Boolean(callerRole && ADMIN_SETTLEMENT_ROLES.includes(callerRole));

    if (!isAdmin) {
      return NextResponse.json(
        {
          error:
            'Clients cannot settle matches directly. Please mark the match completed and submit your Ludo King result screenshot under the 7-minute verification window.',
          code: 'CLIENT_SETTLEMENT_DISABLED',
        },
        { status: 403 }
      );
    }

    const result = await declareMatchWinnerOrResolveDispute(adminDb, {
      matchId,
      adminId: callerId,
      action: action || 'WINNER',
      winnerId,
      reason: reason || 'Direct admin match settlement',
    });

    return NextResponse.json({ success: true, result });
  } catch (error: any) {
    console.error('[Match Settlement API Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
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
