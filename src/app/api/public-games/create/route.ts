import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { autoFinalizeExpiredEvidenceMatchesForUser } from '@/lib/matches/verification';
import { createPublicGameListing, MatchmakingError } from '@/lib/matches/matchmaking';
import { isValidGameMode } from '@/lib/matches/constants';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { entryFee, roomCode, gameMode, roomCodeWarningConfirmed } = await req.json();

    if (!isValidGameMode(gameMode)) {
      return NextResponse.json(
        { error: 'Valid gameMode (CLASSIC or ONE_KILL) is required.', code: 'INVALID_GAME_MODE' },
        { status: 400 }
      );
    }

    await autoFinalizeExpiredEvidenceMatchesForUser(adminDb, userId).catch(() => { });

    const game = await createPublicGameListing(adminDb, {
      userId,
      entryFee,
      roomCode: roomCode ?? undefined,
      gameMode,
      roomCodeWarningConfirmed: Boolean(roomCodeWarningConfirmed),
    });

    return NextResponse.json({ success: true, game });
  } catch (error: any) {
    console.error('Create public game error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof MatchmakingError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
