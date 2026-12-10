import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyRequestUser } from '@/lib/auth/server';
import { expireRoomCodeTimeoutMatch, MatchmakingError } from '@/lib/matches/matchmaking';

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const { matchId, expectedGameMode } = await req.json();

    const result = await expireRoomCodeTimeoutMatch(adminDb, {
      matchId,
      callerId,
      expectedGameMode,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[Matches] Room code timeout expire error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof MatchmakingError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: error.message || 'Failed to cancel expired room-code match' },
      { status: 500 }
    );
  }
}
