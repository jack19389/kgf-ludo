import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    
    // Verify caller is admin
    const callerRef = adminDb.collection('users').doc(callerId);
    const callerDoc = await callerRef.get();
    if (!callerDoc.exists || (callerDoc.data()?.role !== 'ADMIN' && callerDoc.data()?.role !== 'REVIEWER')) {
      throw new UnauthorizedError('Only admins can cancel matches');
    }

    const { matchId } = await req.json();

    if (!matchId) {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    await adminDb.runTransaction(async (transaction) => {
      const matchRef = adminDb.collection('matches').doc(matchId);
      const matchDoc = await transaction.get(matchRef);

      if (!matchDoc.exists) {
        throw new Error('Match not found');
      }

      const matchData = matchDoc.data()!;

      if (matchData.status === 'CANCELLED' || matchData.status === 'SETTLED' || matchData.settled) {
        throw new Error(`Cannot cancel match in status: ${matchData.status}`);
      }

      const entryAmount = matchData.entryAmount || 0;
      const isMockOpponent = (id: string) => id.startsWith('MOCK_');

      // Helper to refund a player
      const refundPlayer = async (playerId: string | undefined) => {
        if (!playerId || isMockOpponent(playerId)) return;
        
        const playerRef = adminDb.collection('users').doc(playerId);
        const playerDoc = await transaction.get(playerRef);
        
        if (playerDoc.exists) {
          const playerData = playerDoc.data()!;
          const newBalance = playerData.balance + entryAmount;
          const newLockedBalance = Math.max(0, (playerData.lockedBalance || 0) - entryAmount);
          
          transaction.update(playerRef, {
            balance: newBalance,
            lockedBalance: newLockedBalance
          });
        }
      };

      // Refund both players
      await refundPlayer(matchData.playerA);
      await refundPlayer(matchData.playerB);

      // Update match status
      transaction.update(matchRef, {
        status: 'CANCELLED',
        settlement: 'REFUNDED',
        settled: true,
        settledAt: Date.now(),
        cancelledBy: callerId
      });
    });

    return NextResponse.json({ success: true, message: 'Match cancelled and refunded' });
  } catch (error: any) {
    console.error('Match cancel error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
