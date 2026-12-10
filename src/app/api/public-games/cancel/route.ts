import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { cancelPublicGameListing, MatchmakingError } from '@/lib/matches/matchmaking';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { gameId, expectedGameMode } = await req.json();

    const cancelResult = await cancelPublicGameListing(adminDb, {
      gameId,
      userId,
      expectedGameMode,
      reason: 'USER_CANCELLED',
    });

    return NextResponse.json({
      success: true,
      message: cancelResult.alreadyCancelled
        ? 'Game already cancelled.'
        : `Game cancelled and 🪙 ${cancelResult.refundedAmount} coins refunded`,
      ...cancelResult,
    });
  } catch (error: any) {
    console.error('Cancel public game error:', error);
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
