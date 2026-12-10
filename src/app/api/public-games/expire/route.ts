import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { expirePublicGameListing, MatchmakingError } from '@/lib/matches/matchmaking';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { gameId, expectedGameMode } = await req.json();

    if (!gameId || typeof gameId !== 'string') {
      return NextResponse.json({ error: 'Missing gameId' }, { status: 400 });
    }

    const result = await expirePublicGameListing(adminDb, {
      gameId,
      callerId: userId,
      expectedGameMode,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Expire public game error:', error);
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
