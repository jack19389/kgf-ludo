import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { autoFinalizeExpiredEvidenceMatchesForUser } from '@/lib/matches/verification';
import { joinPublicGameListing, MatchmakingError } from '@/lib/matches/matchmaking';
import { isValidGameMode } from '@/lib/matches/constants';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { gameId, expectedGameMode, roomCodeWarningConfirmed } = await req.json();

    if (!isValidGameMode(expectedGameMode)) {
      return NextResponse.json(
        {
          error: 'Valid expectedGameMode (CLASSIC or ONE_KILL) is required to join a listing.',
          code: 'INVALID_GAME_MODE',
        },
        { status: 400 }
      );
    }

    await autoFinalizeExpiredEvidenceMatchesForUser(adminDb, userId).catch(() => {});

    const result = await joinPublicGameListing(adminDb, {
      gameId,
      joinerId: userId,
      expectedGameMode,
      roomCodeWarningConfirmed: Boolean(roomCodeWarningConfirmed),
    });

    return NextResponse.json({
      success: true,
      matchId: result.matchId,
      gameMode: result.gameMode,
      status: result.status,
      roomCodeReady: result.roomCodeReady,
      idempotent: result.idempotent,
      cancelledOtherListings:
        result.cancelledCreatorListings + result.cancelledJoinerListings,
    });
  } catch (error: any) {
    console.error('Join public game error:', error);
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
