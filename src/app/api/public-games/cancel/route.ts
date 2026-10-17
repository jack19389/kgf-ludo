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

    await adminDb.runTransaction(async (transaction) => {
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

      transaction.update(gameRef, {
        status: 'CANCELLED',
        updatedAt: Date.now()
      });
      // No refund needed because coins weren't deducted during creation
    });

    return NextResponse.json({ success: true, message: 'Game cancelled' });

  } catch (error: any) {
    console.error('Cancel public game error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
