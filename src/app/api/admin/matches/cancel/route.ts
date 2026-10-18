import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'REVIEWER'];

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    
    // Verify caller is admin
    const callerRef = adminDb.collection('users').doc(callerId);
    const callerDoc = await callerRef.get();
    const callerRole = callerDoc.data()?.role;
    if (!callerDoc.exists || !callerRole || !ADMIN_ROLES.includes(callerRole)) {
      throw new UnauthorizedError('Only admins can cancel matches');
    }

    const { matchId } = await req.json();

    if (!matchId) {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    await adminDb.runTransaction(async (transaction) => {
      // 1. ALL READS FIRST
      const matchRef = adminDb.collection('matches').doc(matchId);
      const matchDoc = await transaction.get(matchRef);

      if (!matchDoc.exists) {
        throw new Error('Match not found');
      }

      const matchData = matchDoc.data()!;

      if (matchData.status === 'CANCELLED' || matchData.status === 'SETTLED' || matchData.settled) {
        throw new Error(`Cannot cancel match in status: ${matchData.status}`);
      }

      const entryAmount = Number(matchData.entryAmount || 0);
      const isMockOpponent = (id?: string) => !id || id.startsWith('MOCK_');

      // Prepare player refs
      const playerARef = matchData.playerA && !isMockOpponent(matchData.playerA) 
        ? adminDb.collection('users').doc(matchData.playerA) 
        : null;

      const playerBRef = matchData.playerB && !isMockOpponent(matchData.playerB) 
        ? adminDb.collection('users').doc(matchData.playerB) 
        : null;

      // Execute ALL reads before any writes
      const [playerADoc, playerBDoc] = await Promise.all([
        playerARef ? transaction.get(playerARef) : Promise.resolve(null),
        playerBRef ? transaction.get(playerBRef) : Promise.resolve(null)
      ]);

      // 2. ALL WRITES AFTER ALL READS ARE COMPLETE
      const now = Date.now();

      // Refund Player A
      if (playerARef && playerADoc && playerADoc.exists) {
        const pAData = playerADoc.data()!;
        const newBalanceA = (pAData.balance || 0) + entryAmount;
        const newLockedA = Math.max(0, (pAData.lockedBalance || 0) - entryAmount);

        transaction.update(playerARef, {
          balance: newBalanceA,
          lockedBalance: newLockedA
        });

        // Record refund ledger
        const txRefA = adminDb.collection('coinTransactions').doc();
        transaction.set(txRefA, {
          id: txRefA.id,
          userId: matchData.playerA,
          type: 'MATCH_REFUND',
          amount: entryAmount,
          balanceBefore: pAData.balance || 0,
          balanceAfter: newBalanceA,
          referenceId: matchId,
          description: `Admin Refund: Match ${matchData.matchId || matchId} cancelled`,
          createdAt: now
        });
      }

      // Refund Player B
      if (playerBRef && playerBDoc && playerBDoc.exists) {
        const pBData = playerBDoc.data()!;
        const newBalanceB = (pBData.balance || 0) + entryAmount;
        const newLockedB = Math.max(0, (pBData.lockedBalance || 0) - entryAmount);

        transaction.update(playerBRef, {
          balance: newBalanceB,
          lockedBalance: newLockedB
        });

        // Record refund ledger
        const txRefB = adminDb.collection('coinTransactions').doc();
        transaction.set(txRefB, {
          id: txRefB.id,
          userId: matchData.playerB,
          type: 'MATCH_REFUND',
          amount: entryAmount,
          balanceBefore: pBData.balance || 0,
          balanceAfter: newBalanceB,
          referenceId: matchId,
          description: `Admin Refund: Match ${matchData.matchId || matchId} cancelled`,
          createdAt: now
        });
      }

      // Update Match Status to CANCELLED
      transaction.update(matchRef, {
        status: 'CANCELLED',
        settlement: 'REFUNDED',
        settled: true,
        settledAt: now,
        cancelledAt: now,
        cancelledBy: callerId,
        cancelledReason: 'ADMIN_FORCE_CANCEL'
      });
    });

    return NextResponse.json({ success: true, message: 'Match cancelled and refunded successfully' });
  } catch (error: any) {
    console.error('Match cancel error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
