import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import {
  MatchVerificationError,
  startResultSubmissionTimer,
} from '@/lib/matches/verification';

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const { matchId, expectedGameMode } = await req.json();

    if (!matchId || typeof matchId !== 'string') {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    const result = await startResultSubmissionTimer(adminDb, {
      matchId,
      callerId,
      expectedGameMode,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('[Match Complete API Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof MatchVerificationError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message || 'Failed to mark match completed' }, { status: 500 });
  }
}
