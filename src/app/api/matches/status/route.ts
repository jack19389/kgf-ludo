import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import {
  FINALIZED_MATCH_STATUSES,
  MATCH_STATUSES,
  isRecordAmbiguousGameMode,
  isValidGameMode,
} from '@/lib/matches/constants';
import { syncLiveMatchInTransaction } from '@/lib/matches/runningBattles';

const ALLOWED_TARGET_STATUSES = [
  MATCH_STATUSES.WAITING_FOR_ROOM_CODE,
  MATCH_STATUSES.PLAYING,
  MATCH_STATUSES.RESULT_PENDING,
] as const;

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const { matchId, status, disputeNotes, expectedGameMode } = await req.json();

    if (
      expectedGameMode !== undefined &&
      expectedGameMode !== null &&
      !isValidGameMode(expectedGameMode)
    ) {
      return NextResponse.json({ error: 'Invalid expectedGameMode specified.' }, { status: 400 });
    }

    if (!matchId || typeof matchId !== 'string') {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    if (!ALLOWED_TARGET_STATUSES.includes(status)) {
      return NextResponse.json({ error: 'Invalid status transition target' }, { status: 400 });
    }

    const result = await adminDb.runTransaction(async (transaction) => {
      const matchRef = adminDb.collection('matches').doc(matchId);
      const matchDoc = await transaction.get(matchRef);

      if (!matchDoc.exists) {
        throw new Error('MATCH_NOT_FOUND');
      }

      const matchData = matchDoc.data()!;
      if (expectedGameMode !== undefined && expectedGameMode !== null) {
        if (isRecordAmbiguousGameMode(matchData)) {
          throw new Error('AMBIGUOUS_GAME_MODE');
        }
        if (matchData.gameMode !== expectedGameMode) {
          throw new Error('GAME_MODE_MISMATCH');
        }
      }
      const isCreator = matchData.playerA === callerId;
      const isParticipant = isCreator || matchData.playerB === callerId;

      if (!isParticipant) {
        throw new UnauthorizedError('You are not a participant of this match');
      }

      if (FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true) {
        throw new Error('Cannot change status of a completed or cancelled match.');
      }

      const now = Date.now();
      const currentStatus = matchData.status;

      if (currentStatus === status) {
        return { matchId, status: currentStatus, unchanged: true };
      }

      if (status === MATCH_STATUSES.WAITING_FOR_ROOM_CODE) {
        if (!isCreator) {
          throw new UnauthorizedError('Only the match creator can transition to room code entry');
        }
        if (currentStatus !== MATCH_STATUSES.MATCH_READY) {
          throw new Error(`Invalid transition from ${currentStatus} to ${status}`);
        }
      } else if (status === MATCH_STATUSES.PLAYING) {
        if (!matchData.roomCode) {
          throw new Error('Room code must be submitted before starting play.');
        }
        if (
          currentStatus !== MATCH_STATUSES.ROOM_CODE_SUBMITTED &&
          currentStatus !== 'ROOM_READY'
        ) {
          throw new Error(`Cannot start playing from status ${currentStatus}`);
        }
      } else if (status === MATCH_STATUSES.RESULT_PENDING) {
        if (!matchData.roomCode) {
          throw new Error('Room code must be submitted before moving to result pending.');
        }
        if (
          currentStatus !== MATCH_STATUSES.ROOM_CODE_SUBMITTED &&
          currentStatus !== MATCH_STATUSES.PLAYING &&
          currentStatus !== 'ROOM_READY'
        ) {
          throw new Error(`Cannot mark result pending from status ${currentStatus}`);
        }
      }

      const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];
      const updates: Record<string, any> = {
        status,
        statusHistory: [...prevHistory, { status, changedBy: callerId, timestamp: now }],
        updatedAt: now,
      };

      if (status === MATCH_STATUSES.PLAYING && !matchData.playingStartedAt) {
        updates.playingStartedAt = now;
        updates.playingStartedBy = callerId;
      }

      if (status === MATCH_STATUSES.RESULT_PENDING) {
        updates.resultPendingAt = now;
        updates.resultPendingBy = callerId;
        if (typeof disputeNotes === 'string' && disputeNotes.trim()) {
          updates.disputeNotes = disputeNotes.trim().slice(0, 500);
          updates.wasDisputed = true;
        }
      }

      transaction.update(matchRef, updates);
      syncLiveMatchInTransaction(
        adminDb,
        transaction,
        matchId,
        { ...matchData, ...updates },
        { now }
      );

      return { matchId, status, updatedAt: now };
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('[Match Status API Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error.message === 'MATCH_NOT_FOUND') {
      return NextResponse.json({ error: 'Match not found' }, { status: 404 });
    }
    if (error.message === 'GAME_MODE_MISMATCH') {
      return NextResponse.json(
        { error: 'Game mode mismatch for this match.', code: 'GAME_MODE_MISMATCH' },
        { status: 409 }
      );
    }
    if (error.message === 'AMBIGUOUS_GAME_MODE') {
      return NextResponse.json(
        { error: 'This legacy match requires admin game-mode review first.', code: 'AMBIGUOUS_GAME_MODE' },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: error.message || 'Failed to update match status' }, { status: 400 });
  }
}
