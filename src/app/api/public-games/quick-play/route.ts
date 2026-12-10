import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import {
  GAME_MODES,
  OPEN_PUBLIC_GAME_STATUSES,
  getGameModeLabel,
  isValidGameMode,
  normalizeGameMode,
  validateGameEntryAmount,
  validateLudoRoomCode,
} from '@/lib/matches/constants';
import {
  createPublicGameListing,
  joinPublicGameListing,
  MatchmakingError,
} from '@/lib/matches/matchmaking';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { entryFee, roomCode, gameMode: rawGameMode, roomCodeWarningConfirmed } = await req.json();

    if (!isValidGameMode(rawGameMode)) {
      return NextResponse.json(
        { error: 'Valid gameMode (CLASSIC or ONE_KILL) is required.', code: 'INVALID_GAME_MODE' },
        { status: 400 }
      );
    }
    const gameMode = rawGameMode;

    const amountCheck = validateGameEntryAmount(entryFee);
    if (!amountCheck.valid) {
      return NextResponse.json({ error: amountCheck.error || 'Invalid entry fee' }, { status: 400 });
    }

    const now = Date.now();
    const candidatesSnap = await adminDb
      .collection('publicGames')
      .where('status', 'in', OPEN_PUBLIC_GAME_STATUSES)
      .where('entryFee', '==', amountCheck.amount)
      .limit(10)
      .get();

    const eligibleGames = candidatesSnap.docs.filter((doc) => {
      const g = doc.data();
      return (
        g.gameMode === gameMode &&
        !g.gameModeNeedsAdminReview &&
        g.creatorId !== userId &&
        !g.joinedBy &&
        (!g.expiresAt || Number(g.expiresAt) > now)
      );
    });

    for (const candidate of eligibleGames) {
      try {
        const joined = await joinPublicGameListing(adminDb, {
          gameId: candidate.id,
          joinerId: userId,
          expectedGameMode: gameMode,
          roomCodeWarningConfirmed: Boolean(roomCodeWarningConfirmed),
          now,
        });
        return NextResponse.json({
          success: true,
          action: 'JOINED',
          matchId: joined.matchId,
          gameMode: joined.gameMode,
          status: joined.status,
          roomCodeReady: joined.roomCodeReady,
        });
      } catch (err: any) {
        if (err instanceof MatchmakingError && err.code === 'LISTING_UNAVAILABLE') {
          continue; // Race-lost candidate; try next open listing cleanly
        }
        throw err;
      }
    }

    const hasSubmittedRoomCode =
      roomCode !== undefined && roomCode !== null && String(roomCode).trim() !== '';

    const created = await createPublicGameListing(adminDb, {
      userId,
      entryFee: amountCheck.amount,
      roomCode: hasSubmittedRoomCode ? roomCode : undefined,
      gameMode,
      roomCodeWarningConfirmed: Boolean(roomCodeWarningConfirmed),
      now,
    });

    return NextResponse.json({
      success: true,
      action: 'CREATED',
      gameId: created.gameId,
      gameMode,
    });
  } catch (error: any) {
    console.error('Quick play error:', error);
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
