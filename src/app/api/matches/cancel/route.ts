import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

import { WAITING_MATCH_STATUSES, getVerifiedGameMode, isRecordAmbiguousGameMode, isValidGameMode } from '@/lib/matches/constants';
import { getUserMatchmakingLockRef, releaseUserMatchmakingLockInTx } from '@/lib/matches/matchmaking';
import { syncLiveMatchInTransaction } from '@/lib/matches/runningBattles';
import { applyWalletCredit } from '@/lib/wallet/balance';

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const { matchId, reason, expectedGameMode } = await req.json();

    if (
      expectedGameMode !== undefined &&
      expectedGameMode !== null &&
      !isValidGameMode(expectedGameMode)
    ) {
      return NextResponse.json({ error: 'Invalid expectedGameMode specified.' }, { status: 400 });
    }

    if (!matchId) {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    const cancelResult = await adminDb.runTransaction(async (transaction) => {
      const matchRef = adminDb.collection('matches').doc(matchId);
      const matchDoc = await transaction.get(matchRef);

      if (!matchDoc.exists) {
        throw new Error('Match not found');
      }

      const matchData = matchDoc.data()!;
      if (expectedGameMode !== undefined && expectedGameMode !== null) {
        if (isRecordAmbiguousGameMode(matchData)) {
          return { mismatch: 'AMBIGUOUS_GAME_MODE' as const };
        }
        if (matchData.gameMode !== expectedGameMode) {
          return { mismatch: 'GAME_MODE_MISMATCH' as const };
        }
      }

      // If already cancelled or settled
      if (matchData.status === 'CANCELLED') {
        return { success: true, alreadyCancelled: true, refundedAmount: 0 };
      }

      // If an opponent already joined and match started, cannot auto-cancel
      if (!WAITING_MATCH_STATUSES.includes(matchData.status)) {
        return {
          success: false,
          opponentJoined: true,
          message: 'An opponent has already joined this match! Match is ready in Active Matches.',
          roomCode: matchData.roomCode || null,
          status: matchData.status
        };
      }

      // Check caller authorization: Player A (creator), or admin, or timer expired
      const isCreator = matchData.playerA === callerId;
      const isExpired = matchData.expiresAt ? matchData.expiresAt <= Date.now() : (Date.now() - (matchData.createdAt || 0) >= 120000);

      let isAdmin = false;
      if (!isCreator && !isExpired) {
        const callerRef = adminDb.collection('users').doc(callerId);
        const callerDoc = await transaction.get(callerRef);
        isAdmin = callerDoc.exists && (callerDoc.data()?.role === 'ADMIN' || callerDoc.data()?.role === 'SUPER_ADMIN');
        if (!isAdmin) {
          throw new UnauthorizedError('Unauthorized to cancel this match before timer expires');
        }
      }

      const entryAmount = Number(matchData.entryAmount || 0);

      // ALL READS FIRST
      const playerRef = adminDb.collection('users').doc(matchData.playerA);
      const playerLockRef = getUserMatchmakingLockRef(adminDb, matchData.playerA);
      const [playerDoc, playerLockDoc] = await Promise.all([
        transaction.get(playerRef),
        playerLockRef ? transaction.get(playerLockRef) : Promise.resolve(null),
      ]);

      // WRITES AFTER ALL READS
      let newBalance = 0;
      if (playerDoc.exists) {
        const playerData = playerDoc.data()!;
        const creditCalc = applyWalletCredit(playerData.balance, entryAmount);
        newBalance = creditCalc.balanceAfter;
        const newLockedBalance = Math.max(0, (playerData.lockedBalance || 0) - entryAmount);

        transaction.update(playerRef, {
          balance: creditCalc.balanceAfter,
          lockedBalance: newLockedBalance
        });

        // 3. Log refund transaction in coinTransactions and transactions
        const coinTxRef = adminDb.collection('coinTransactions').doc();
        const baseDesc = `Refund: Match ${matchData.matchId || matchId} cancelled (${reason || 'Timeout/User cancel'})`;
        transaction.set(coinTxRef, {
          id: coinTxRef.id,
          userId: matchData.playerA,
          type: 'MATCH_REFUND',
          amount: entryAmount,
          balanceBefore: creditCalc.balanceBefore,
          balanceAfter: creditCalc.balanceAfter,
          debtBefore: creditCalc.debtBefore,
          debtAfter: creditCalc.debtAfter,
          debtRecovered: creditCalc.debtRecovered,
          netCreditedToAvailable: creditCalc.netCreditedToAvailable,
          referenceId: matchData.matchId || matchId,
          gameMode: getVerifiedGameMode(matchData.gameMode),
          description:
            creditCalc.debtRecovered > 0
              ? `${baseDesc} (Debt recovered: 🪙${creditCalc.debtRecovered})`
              : baseDesc,
          createdAt: Date.now(),
          status: 'COMPLETED'
        });
      }

      // 2. Mark match as CANCELLED
      const cancelNow = Date.now();
      const cancelUpdates = {
        status: 'CANCELLED',
        cancelledReason: reason || (isExpired ? 'TIMEOUT_NO_OPPONENT' : 'USER_CANCELLED'),
        temporaryMatchmakingOnly: !matchData.playerB,
        settlement: 'REFUNDED',
        settled: true,
        cancelledAt: cancelNow,
        settledAt: cancelNow,
        cancelledBy: callerId,
        updatedAt: cancelNow,
      };
      transaction.update(matchRef, cancelUpdates);
      syncLiveMatchInTransaction(
        adminDb,
        transaction,
        matchId,
        { ...matchData, ...cancelUpdates },
        { now: cancelNow }
      );

      releaseUserMatchmakingLockInTx(transaction, adminDb, {
        userId: matchData.playerA,
        lockDoc: playerLockDoc,
        matchId,
        now: cancelNow,
      });

      return {
        success: true,
        refundedAmount: entryAmount,
        newBalance,
        matchId: matchData.matchId || matchId
      };
    });

    if ((cancelResult as any)?.mismatch === 'GAME_MODE_MISMATCH') {
      return NextResponse.json({ error: 'Game mode mismatch for this match.' }, { status: 409 });
    }
    if ((cancelResult as any)?.mismatch === 'AMBIGUOUS_GAME_MODE') {
      return NextResponse.json({ error: 'Legacy match requires admin game-mode review.' }, { status: 409 });
    }

    return NextResponse.json(cancelResult);
  } catch (error: any) {
    console.error('[Matches] Auto-cancel error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
