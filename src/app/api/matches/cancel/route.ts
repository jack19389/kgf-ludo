import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const { matchId, reason } = await req.json();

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

      // If already cancelled or settled
      if (matchData.status === 'CANCELLED') {
        return { success: true, alreadyCancelled: true, refundedAmount: 0 };
      }

      // If an opponent already joined and match started, cannot cancel
      if (matchData.status !== 'WAITING') {
        return { 
          success: false, 
          opponentJoined: true, 
          message: 'An opponent has already joined this match! Starting game...',
          roomCode: matchData.roomCode,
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
      const playerDoc = await transaction.get(playerRef);

      // WRITES AFTER ALL READS
      let newBalance = 0;
      if (playerDoc.exists) {
        const playerData = playerDoc.data()!;
        newBalance = (playerData.balance || 0) + entryAmount;
        const newLockedBalance = Math.max(0, (playerData.lockedBalance || 0) - entryAmount);

        transaction.update(playerRef, {
          balance: newBalance,
          lockedBalance: newLockedBalance
        });

        // 3. Log refund transaction in coinTransactions and transactions
        const coinTxRef = adminDb.collection('coinTransactions').doc();
        transaction.set(coinTxRef, {
          id: coinTxRef.id,
          userId: matchData.playerA,
          type: 'MATCH_REFUND',
          amount: entryAmount,
          balanceBefore: playerData.balance || 0,
          balanceAfter: newBalance,
          referenceId: matchData.matchId || matchId,
          description: `Refund: Match ${matchData.matchId || matchId} cancelled (${reason || 'Timeout/User cancel'})`,
          createdAt: Date.now(),
          status: 'COMPLETED'
        });
      }

      // 2. Mark match as CANCELLED
      transaction.update(matchRef, {
        status: 'CANCELLED',
        cancelledReason: reason || (isExpired ? 'TIMEOUT_NO_OPPONENT' : 'USER_CANCELLED'),
        settlement: 'REFUNDED',
        settled: true,
        cancelledAt: Date.now(),
        settledAt: Date.now(),
        cancelledBy: callerId
      });

      return { 
        success: true, 
        refundedAmount: entryAmount,
        newBalance,
        matchId: matchData.matchId || matchId 
      };
    });

    return NextResponse.json(cancelResult);
  } catch (error: any) {
    console.error('[Matches] Auto-cancel error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
