
import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { writeNotificationInTransaction } from '@/lib/matches/notifications';
import { syncLiveMatchInTx } from '@/lib/matches/liveMatches';
import {
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  MATCH_STATUSES,
  ROOM_CODE_ALLOWED_STATUSES,
  RoomCodeHistoryEntry,
  WAITING_MATCH_STATUSES,
  getGameModeLabel,
  getRoomCodeDeadlineAt,
  getVerifiedGameMode,
  isRecordAmbiguousGameMode,
  isValidGameMode,
  normalizeGameMode,
  validateLudoRoomCode,
} from '@/lib/matches/constants';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'MODERATOR', 'REVIEWER'];

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const { matchId, roomCode, roomCodeWarningConfirmed, expectedGameMode } = await req.json();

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

    const validation = validateLudoRoomCode(roomCode);
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const cleanCode = validation.code;

    const result = await adminDb.runTransaction(async (transaction) => {
      const matchRef = adminDb.collection('matches').doc(matchId);
      const callerRef = adminDb.collection('users').doc(callerId);

      // All reads BEFORE writes
      const [matchDoc, callerDoc] = await Promise.all([
        transaction.get(matchRef),
        transaction.get(callerRef),
      ]);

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
      const matchGameMode = getVerifiedGameMode(matchData.gameMode) ?? normalizeGameMode(matchData.gameMode);
      const callerData = callerDoc.exists ? callerDoc.data() : null;
      const callerRole = callerData?.role;
      const isAdmin = Boolean(callerRole && ADMIN_ROLES.includes(callerRole));
      const isCreator = matchData.playerA === callerId;
      const isParticipant = isCreator || matchData.playerB === callerId;

      if (!isAdmin && roomCodeWarningConfirmed !== true) {
        throw new Error(
          `You must confirm the ${getGameModeLabel(matchGameMode)} room-code warning before submitting a room code.`
        );
      }

      if (!isAdmin && !isParticipant) {
        throw new UnauthorizedError('You are not a participant of this match');
      }

      if (
        FINALIZED_MATCH_STATUSES.includes(matchData.status) ||
        matchData.settled === true
      ) {
        throw new Error('Cannot submit or edit room code for a completed or cancelled match.');
      }

      const hasExistingCode = Boolean(matchData.roomCode);
      const isWaitingForOpponent =
        !matchData.playerB || WAITING_MATCH_STATUSES.includes(matchData.status);

      if (isWaitingForOpponent && !hasExistingCode) {
        throw new Error('Wait until an opponent joins before submitting a room code.');
      }

      // Strict permission enforcement:
      // - Only the match creator (Player A) can initially submit the room code.
      // - Player B and unauthorized users can never submit or change the room code.
      // - Match creator can update typo before gameplay starts (including pre-join WAITING_FOR_PLAYER or ROOM_CODE_SUBMITTED); Admins can always override pre-settlement.
      if (!isAdmin && !isCreator) {
        throw new UnauthorizedError(
          hasExistingCode
            ? 'Only the match creator or an admin can change the room code.'
            : 'Only the match creator can submit the initial room code.'
        );
      }

      if (
        !isAdmin &&
        !ROOM_CODE_ALLOWED_STATUSES.includes(matchData.status) &&
        !(isWaitingForOpponent && hasExistingCode)
      ) {
        throw new Error(
          'Room code is locked once match play or result verification has started.'
        );
      }

      if (matchData.roomCode === cleanCode) {
        return {
          matchId,
          roomCode: cleanCode,
          status: matchData.status,
          unchanged: true,
        };
      }

      const now = Date.now();
      const roomCodeDeadlineAt = getRoomCodeDeadlineAt(matchData);
      if (
        !isAdmin &&
        !hasExistingCode &&
        Boolean(matchData.playerB) &&
        roomCodeDeadlineAt &&
        now > roomCodeDeadlineAt
      ) {
        throw new Error(
          'The 4-minute room code upload timer has expired. This match has been cancelled.'
        );
      }
      const historyEntry: RoomCodeHistoryEntry = {
        roomCode: cleanCode,
        previousRoomCode: matchData.roomCode || null,
        action: hasExistingCode ? 'UPDATED' : 'SUBMITTED',
        submittedBy: callerId,
        submittedByName:
          callerData?.displayName || callerData?.phoneNumber || (isAdmin ? 'Admin' : 'Creator'),
        submittedByRole: isAdmin && !isCreator ? 'ADMIN' : 'CREATOR',
        timestamp: now,
      };

      const prevHistory = Array.isArray(matchData.roomCodeHistory)
        ? matchData.roomCodeHistory
        : [];
      const nextHistory = [...prevHistory, historyEntry];

      const nextStatus =
        isWaitingForOpponent
          ? matchData.status
          : matchData.status === MATCH_STATUSES.MATCH_READY ||
            matchData.status === MATCH_STATUSES.WAITING_FOR_ROOM_CODE ||
            !hasExistingCode
            ? MATCH_STATUSES.ROOM_CODE_SUBMITTED
            : matchData.status;

      const prevStatusHistory = Array.isArray(matchData.statusHistory)
        ? matchData.statusHistory
        : [];
      const nextStatusHistory =
        nextStatus !== matchData.status
          ? [...prevStatusHistory, { status: nextStatus, changedBy: callerId, timestamp: now }]
          : prevStatusHistory;

      transaction.update(matchRef, {
        roomCode: cleanCode,
        status: nextStatus,
        roomCodeWarningConfirmedByCreator: isAdmin
          ? Boolean(matchData.roomCodeWarningConfirmedByCreator)
          : true,
        roomCodeSubmittedAt: matchData.roomCodeSubmittedAt || now,
        roomCodeSubmittedBy: matchData.roomCodeSubmittedBy || callerId,
        roomCodeUpdatedAt: now,
        roomCodeUpdatedBy: callerId,
        roomCodeHistory: nextHistory,
        statusHistory: nextStatusHistory,
      });
      syncLiveMatchInTx(transaction, adminDb, {
        matchId,
        matchData: {
          ...matchData,
          roomCode: cleanCode,
          status: nextStatus,
          roomCodeSubmittedAt: matchData.roomCodeSubmittedAt || now,
        },
        now,
      });

      // Notify opponent (Player B) immediately when Creator shares or updates the room code
      if (matchData.playerB && !String(matchData.playerB).startsWith('MOCK_')) {
        writeNotificationInTransaction(
          transaction,
          adminDb,
          {
            userId: matchData.playerB,
            recipientRole: 'USER',
            type: 'ROOM_CODE_SUBMITTED',
            title: hasExistingCode ? '🔑 Room Code Updated' : '🔑 Room Code Ready!',
            message: `Ludo King room code ${cleanCode} has been shared by ${historyEntry.submittedByName}. Join the match now!`,
            matchId,
            metadata: { gameMode: matchGameMode, roomCode: cleanCode },
          },
          now
        );
      }

      return {
        matchId,
        roomCode: cleanCode,
        status: nextStatus,
        action: historyEntry.action,
        roomCodeSubmittedAt: matchData.roomCodeSubmittedAt || now,
        roomCodeUpdatedAt: now,
      };
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('[Match Room Code API Error]:', error);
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
    return NextResponse.json(
      { error: error.message || 'Failed to save room code' },
      { status: 400 }
    );
  }
}
