import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { gameId } = await req.json();

    if (!gameId) {
      return NextResponse.json({ error: 'Missing gameId' }, { status: 400 });
    }

    const cancelResult = await adminDb.runTransaction(async (transaction) => {
      // 1. ALL READS FIRST
      const gameRef = adminDb.collection('publicGames').doc(gameId);
      const gameDoc = await transaction.get(gameRef);

      if (!gameDoc.exists) throw new Error('Game not found');
      
      const gameData = gameDoc.data()!;
      
      if (gameData.creatorId !== userId) {
        throw new Error('You can only cancel your own games');
      }

      if (gameData.status !== 'WAITING') {
        throw new Error(`Cannot cancel game in status: ${gameData.status}`);
      }

      const userRef = adminDb.collection('users').doc(userId);
      const userDoc = await transaction.get(userRef);

      // 2. ALL WRITES AFTER ALL READS
      const entryFee = Number(gameData.entryFee || 0);
      let newBalance = 0;

      if (userDoc.exists && entryFee > 0) {
        const userData = userDoc.data()!;
        newBalance = (userData.balance || 0) + entryFee;
        const newLockedBalance = Math.max(0, (userData.lockedBalance || 0) - entryFee);

        transaction.update(userRef, {
          balance: newBalance,
          lockedBalance: newLockedBalance
        });

        // Record refund ledger log
        const txRef = adminDb.collection('coinTransactions').doc();
        transaction.set(txRef, {
          id: txRef.id,
          userId,
          type: 'GAME_CANCEL_REFUND',
          amount: entryFee,
          balanceBefore: userData.balance || 0,
          balanceAfter: newBalance,
          referenceId: gameId,
          description: `Refund: Public Game ${gameId} cancelled`,
          createdAt: Date.now(),
          status: 'COMPLETED'
        });
      }

      transaction.update(gameRef, {
        status: 'CANCELLED',
        cancelledAt: Date.now(),
        updatedAt: Date.now()
      });

      return {
        refundedAmount: entryFee,
        newBalance
      };
    });

    return NextResponse.json({ 
      success: true, 
      message: `Game cancelled and 🪙 ${cancelResult.refundedAmount} coins refunded`,
      ...cancelResult
    });

  } catch (error: any) {
    console.error('Cancel public game error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
