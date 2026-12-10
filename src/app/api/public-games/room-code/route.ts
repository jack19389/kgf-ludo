import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { getCreatorListingRoomCode, MatchmakingError } from '@/lib/matches/matchmaking';

/**
 * Creator-only pre-match room code access for open public game listings.
 * Never exposes room codes on publicGames or to non-creators before matchmaking.
 */
export async function GET(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const gameId = req.nextUrl.searchParams.get('gameId') || '';
    const expectedGameMode = req.nextUrl.searchParams.get('expectedGameMode') ?? undefined;

    if (!gameId) {
      return NextResponse.json({ error: 'Missing gameId' }, { status: 400 });
    }

    const result = await getCreatorListingRoomCode(adminDb, {
      gameId,
      userId,
      expectedGameMode,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Get creator listing room code error:', error);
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
