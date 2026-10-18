import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { getLudoProvider } from '@/lib/ludo/provider';
import crypto from 'crypto';

const SETTLEMENT_ROLES = ['ADMIN', 'SUPER_ADMIN', 'REVIEWER'];

export async function POST(req: NextRequest) {
  try {
    // Identity comes from the verified Firebase ID token — never the body.
    const callerId = await verifyRequestUser(req);

    const { matchId, screenshotUrl, claim } = await req.json();

    if (!matchId) {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    // Pre-fetch match data to check room code and participants before transaction
    const matchSnap = await adminDb.collection('matches').doc(matchId).get();
    if (!matchSnap.exists) {
      return NextResponse.json({ error: 'Match not found' }, { status: 404 });
    }

    const preMatchData = matchSnap.data()!;

    // Check authorization: participant or staff
    const callerSnap = await adminDb.collection('users').doc(callerId).get();
    const callerRole = callerSnap.data()?.role;
    const isStaff = callerRole !== undefined && SETTLEMENT_ROLES.includes(callerRole);
    const isParticipant = preMatchData.playerA === callerId || preMatchData.playerB === callerId;

    if (!isStaff && !isParticipant) {
      throw new UnauthorizedError('You are not a participant of this match');
    }

    // If already settled, return current settlement state
    if (preMatchData.status === 'SETTLED' || preMatchData.settled === true) {
      return NextResponse.json({
        success: true,
        result: {
          status: 'SETTLED',
          alreadySettled: true,
          winnerId: preMatchData.verifiedWinner,
          prize: preMatchData.winnerPrize,
          won: preMatchData.verifiedWinner === callerId,
          screenshotUrl: preMatchData.screenshotUrl || preMatchData.winnerProofUrl || null
        }
      });
    }

    // Require winning screenshot if claiming win (unless staff or claiming loss)
    const normalizedClaim = claim === 'I_LOST' ? 'I_LOST' : 'I_WON';
    if (!isStaff && normalizedClaim === 'I_WON' && !screenshotUrl && !preMatchData.screenshotUrl) {
      return NextResponse.json({ 
        error: 'Please upload your Ludo King winning screenshot to verify the match result.' 
      }, { status: 400 });
    }

    // Fetch result from provider outside of transaction for maximum speed & stability
    let providerResult: any = null;
    if (preMatchData.roomCode) {
      try {
        const ludoProvider = getLudoProvider();
        providerResult = await ludoProvider.getResult(preMatchData.roomCode);
      } catch (err: any) {
        console.warn('[Settlement] Provider getResult failed or timed out:', err.message);
      }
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

      // Idempotency Check inside transaction
      if (matchData.status === 'SETTLED' || matchData.settled === true) {
        return {
          status: 'SETTLED',
          alreadySettled: true,
          winnerId: matchData.verifiedWinner,
          prize: matchData.winnerPrize,
          won: matchData.verifiedWinner === callerId,
          screenshotUrl: matchData.screenshotUrl || matchData.winnerProofUrl || null
        };
      }

      // Determine Winner ID
      let winnerId: string;
      let loserId: string;

      if (normalizedClaim === 'I_LOST') {
        // Player admitted defeat
        winnerId = matchData.playerA === callerId ? matchData.playerB : matchData.playerA;
        loserId = callerId;
      } else if (
        providerResult?.status === 'VERIFIED' && 
        !providerResult?.rawResponse?.mockFallback && 
        !providerResult?.rawResponse?.mock
      ) {
        // Real provider confirmed outcome
        winnerId = providerResult.winner === 'PLAYER_A' ? matchData.playerA : matchData.playerB;
        loserId = providerResult.winner === 'PLAYER_A' ? matchData.playerB : matchData.playerA;
      } else {
        // User submitted winning screenshot proof
        winnerId = callerId;
        loserId = matchData.playerA === callerId ? matchData.playerB : matchData.playerA;
      }

      // Mock opponents handling
      const isMockOpponent = (id: string) => !id || id.startsWith('MOCK_');

      const winnerRef = adminDb.collection('users').doc(winnerId);
      const loserRef = adminDb.collection('users').doc(loserId);

      const needsWinnerUpdate = !isMockOpponent(winnerId);
      const needsLoserUpdate = !isMockOpponent(loserId);

      const [winnerDoc, loserDoc] = await Promise.all([
        needsWinnerUpdate ? transaction.get(winnerRef) : Promise.resolve(null),
        needsLoserUpdate ? transaction.get(loserRef) : Promise.resolve(null)
      ]);

      if (needsWinnerUpdate && (!winnerDoc || !winnerDoc.exists)) {
        throw new Error('Winner player record not found');
      }
      if (needsLoserUpdate && (!loserDoc || !loserDoc.exists)) {
        throw new Error('Loser player record not found');
      }

      const winnerData = winnerDoc?.data();
      const loserData = loserDoc?.data();

      // Update Winner Balance (Credit prize, unlock entry)
      if (needsWinnerUpdate && winnerData) {
        const prizeAmount = Number(matchData.winnerPrize || matchData.entryAmount * 1.9);
        const newWinnerBalance = (winnerData.balance || 0) + prizeAmount;
        const newWinnerLocked = Math.max(0, (winnerData.lockedBalance || 0) - (matchData.entryAmount || 0));

        transaction.update(winnerRef, {
          balance: newWinnerBalance,
          lockedBalance: newWinnerLocked
        });

        // Create Ledger Transaction for Winner
        const txId = `TXN_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
        const ledgerRef = adminDb.collection('coinTransactions').doc(txId);

        transaction.set(ledgerRef, {
          id: txId,
          userId: winnerId,
          type: 'MATCH_WIN',
          amount: prizeAmount,
          balanceBefore: winnerData.balance || 0,
          balanceAfter: newWinnerBalance,
          referenceId: matchId,
          description: `Won Match ${matchData.matchId || matchId} (Verified via Screenshot)`,
          createdAt: Date.now()
        });

        settlementTxId = txId;
        awardedPrize = prizeAmount;
      }

      // Unlock Loser's entry (coins were locked at join time)
      if (needsLoserUpdate && loserData) {
        const newLoserLocked = Math.max(0, (loserData.lockedBalance || 0) - (matchData.entryAmount || 0));
        transaction.update(loserRef, {
          lockedBalance: newLoserLocked
        });
      }

      const finalScreenshot = screenshotUrl || matchData.screenshotUrl || null;

      // Update Match Status
      transaction.update(matchRef, {
        status: 'SETTLED',
        settled: true,
        settlement: 'SETTLED',
        verifiedWinner: winnerId,
        settledAt: Date.now(),
        settlementTransactionId: settlementTxId || null,
        screenshotUrl: finalScreenshot,
        winnerProofUrl: finalScreenshot,
        proofSubmittedBy: callerId,
        claimedOutcome: normalizedClaim,
        proofSubmittedAt: Date.now(),
        rawResult: providerResult?.rawResponse || { verifiedWithScreenshot: true, claim: normalizedClaim }
      });

      return {
        status: 'SETTLED',
        winnerId,
        prize: awardedPrize || matchData.winnerPrize,
        won: winnerId === callerId,
        screenshotUrl: finalScreenshot,
        settlementTransactionId: settlementTxId,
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
