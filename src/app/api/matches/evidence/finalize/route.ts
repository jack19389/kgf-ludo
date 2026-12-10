import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import {
  ADMIN_SETTLEMENT_ROLES,
  MatchVerificationError,
  finalizeEvidenceSubmission,
} from '@/lib/matches/verification';

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const { matchId, expectedGameMode } = await req.json();

    if (!matchId || typeof matchId !== 'string') {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    // Verify caller is a participant or staff
    const [matchSnap, callerSnap] = await Promise.all([
      adminDb.collection('matches').doc(matchId).get(),
      adminDb.collection('users').doc(callerId).get(),
    ]);

    if (!matchSnap.exists) {
      return NextResponse.json({ error: 'Match not found' }, { status: 404 });
    }

    const matchData = matchSnap.data()!;
    const callerRole = callerSnap.exists ? callerSnap.data()?.role : undefined;
    const isAdmin = Boolean(callerRole && ADMIN_SETTLEMENT_ROLES.includes(callerRole));
    const isParticipant = matchData.playerA === callerId || matchData.playerB === callerId;

    if (!isAdmin && !isParticipant) {
      return NextResponse.json(
        { error: 'Unauthorized to finalize this match.' },
        { status: 403 }
      );
    }

    const result = await finalizeEvidenceSubmission(adminDb, {
      matchId,
      expectedGameMode,
      triggerSource: isAdmin ? `ADMIN:${callerId}` : `DEADLINE_SYNC:${callerId}`,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('[Finalize Evidence API Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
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
    return NextResponse.json(
      { error: error.message || 'Failed to finalize evidence submission' },
      { status: 500 }
    );
  }
}
