import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { getLudoProvider } from '@/lib/ludo/provider';
import crypto from 'crypto';

const SETTLEMENT_ROLES = ['ADMIN', 'REVIEWER'];

export async function POST(req: NextRequest) {
  try {
    // Identity comes from the verified Firebase ID token — never the body.
    const callerId = await verifyRequestUser(req);

    const { matchId } = await req.json();

    if (!matchId) {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    // Secure Firestore Transaction for Idempotent Match Settlement
    let settlementTxId: string | undefined;
    let awardedPrize: number | undefined;
    const result = await adminDb.runTransaction(async (transaction) => {
      const matchRef = adminDb.collection('matches').doc(matchId);
      const matchDoc = await transaction.get(matchRef);

      if (!matchDoc.exists) {
        throw new Error('Match not found');
      }

      const matchData = matchDoc.data()!;

      // 0. Authorization: only a participant or platform staff may settle
      const callerRef = adminDb.collection('users').doc(callerId);
      const callerDoc = await transaction.get(callerRef);
      const callerRole = callerDoc.data()?.role;
      const isStaff = callerRole !== undefined && SETTLEMENT_ROLES.includes(callerRole);
      const isParticipant = matchData.playerA === callerId || matchData.playerB === callerId;
      if (!isStaff && !isParticipant) {
        throw new UnauthorizedError('You are not a participant of this match');
      }

      // 1. Idempotency Check
      if (matchData.status === 'SETTLED' || matchData.settled === true) {
        throw new Error('Match already settled');
      }

      // 2. Fetch Result from Provider
      // NOTE: For real providers, fetch the result BEFORE opening the
      // transaction — external API calls inside Firestore transactions are
      // unreliable (transactions retry/timeout). Kept as-is for the mock
      // provider which resolves instantly.
      const ludoProvider = getLudoProvider();
      const gameResult = await ludoProvider.getResult(matchData.roomCode);

      if (gameResult.status !== 'VERIFIED') {
        transaction.update(matchRef, {
          status: 'RESULT_PENDING',
          resultStatus: gameResult.status
        });
        return { status: 'PENDING' };
      }

      // 3. Determine Winner ID
      const winnerId = gameResult.winner === 'PLAYER_A' ? matchData.playerA : matchData.playerB;
      const loserId = gameResult.winner === 'PLAYER_A' ? matchData.playerB : matchData.playerA;

      // Mock opponents (e.g. "MOCK_OPPONENT_ID") have no users doc and no
      // wallet — skip wallet updates for them so settlement can still complete.
      const isMockOpponent = (id: string) => id.startsWith('MOCK_');

      const winnerRef = adminDb.collection('users').doc(winnerId);
      const loserRef = adminDb.collection('users').doc(loserId);

      const needsWinnerUpdate = !isMockOpponent(winnerId);
      const needsLoserUpdate = !isMockOpponent(loserId);

      const [winnerDoc, loserDoc] = await Promise.all([
        needsWinnerUpdate ? transaction.get(winnerRef) : Promise.resolve(null),
        needsLoserUpdate ? transaction.get(loserRef) : Promise.resolve(null)
      ]);

      if (needsWinnerUpdate && (!winnerDoc || !winnerDoc.exists)) {
        throw new Error('Player records not found');
      }
      if (needsLoserUpdate && (!loserDoc || !loserDoc.exists)) {
        throw new Error('Player records not found');
      }

      const winnerData = winnerDoc?.data();
      const loserData = loserDoc?.data();

      // 4. Update Winner Balance (Unlock entry, add prize)
      if (needsWinnerUpdate && winnerData) {
        const newWinnerBalance = winnerData.balance + matchData.winnerPrize;
        const newWinnerLocked = (winnerData.lockedBalance || 0) - matchData.entryAmount;

        transaction.update(winnerRef, {
          balance: newWinnerBalance,
          lockedBalance: Math.max(0, newWinnerLocked) // Safety check
        });

        // 5. Create Ledger Transaction for Winner
        const txId = `TXN_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
        const ledgerRef = adminDb.collection('coinTransactions').doc(txId);

        transaction.set(ledgerRef, {
          id: txId,
          userId: winnerId,
          type: 'MATCH_WIN',
          amount: matchData.winnerPrize,
          balanceBefore: winnerData.balance,
          balanceAfter: newWinnerBalance,
          referenceId: matchId,
          description: `Won Match ${matchId}`,
          createdAt: Date.now()
        });

        settlementTxId = txId;
        awardedPrize = matchData.winnerPrize;
      }

      // 6. Unlock Loser's entry (coins were already deducted at join time)
      if (needsLoserUpdate && loserData) {
        const newLoserLocked = (loserData.lockedBalance || 0) - matchData.entryAmount;
        transaction.update(loserRef, {
          lockedBalance: Math.max(0, newLoserLocked)
        });
      }

      // 7. Update Match Status
      transaction.update(matchRef, {
        status: 'SETTLED',
        settled: true,
        verifiedWinner: winnerId,
        settledAt: Date.now(),
        settlementTransactionId: settlementTxId,
        rawResult: gameResult.rawResponse
      });

      return {
        status: 'SETTLED',
        winnerId,
        prize: awardedPrize,
        mockOpponent: isMockOpponent(winnerId) || isMockOpponent(loserId)
      };
    });

    return NextResponse.json({ success: true, result });

  } catch (error: any) {
    console.error('Match settlement error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
