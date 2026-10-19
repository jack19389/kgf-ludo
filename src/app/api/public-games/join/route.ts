import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import crypto from 'crypto';
import { getLudoProvider } from '@/lib/ludo/provider';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { gameId } = await req.json();

    if (!gameId) {
      return NextResponse.json({ error: 'Missing gameId' }, { status: 400 });
    }

    const result = await adminDb.runTransaction(async (transaction) => {
      // 1. Get Settings for maintenance mode
      const settingsRef = adminDb.collection('settings').doc('platform');
      const settingsDoc = await transaction.get(settingsRef);
      if (settingsDoc.exists) {
        const data = settingsDoc.data();
        if (data?.maintenanceMode || data?.emergencyFreezes?.platform) {
          throw new Error('Platform is under maintenance. Cannot join games right now.');
        }
        if (data?.emergencyFreezes?.matches) {
          throw new Error('Matchmaking is currently frozen. Cannot join games.');
        }
      }

      // 2. Get the Public Game
      const gameRef = adminDb.collection('publicGames').doc(gameId);
      const gameDoc = await transaction.get(gameRef);

      if (!gameDoc.exists) throw new Error('Game not found');
      
      const gameData = gameDoc.data()!;
      
      if (gameData.status !== 'WAITING') {
        throw new Error(`This game has already been joined or cancelled.`);
      }

      if (gameData.expiresAt < Date.now()) {
        throw new Error('This game has expired.');
      }

      if (gameData.creatorId === userId) {
        throw new Error('You cannot join your own game.');
      }

      const entryFee = gameData.entryFee;

      // 2. Lock both users' balances (READ ALL DOCS FIRST)
      const creatorRef = adminDb.collection('users').doc(gameData.creatorId);
      const joinerRef = adminDb.collection('users').doc(userId);
      
      const [creatorDoc, joinerDoc] = await Promise.all([
        transaction.get(creatorRef),
        transaction.get(joinerRef)
      ]);

      if (!creatorDoc.exists) throw new Error('Creator not found');
      if (!joinerDoc.exists) throw new Error('Joiner not found');

      const creatorData = creatorDoc.data()!;
      const joinerData = joinerDoc.data()!;

      const creatorCoinsAlreadyLocked = gameData.coinsLocked === true;
      if (!creatorCoinsAlreadyLocked && creatorData.balance < entryFee) {
        throw new Error('Creator no longer has sufficient balance.');
      }
      if (joinerData.balance < entryFee) {
        throw new Error(`Insufficient balance. You need ${entryFee} coins to join.`);
      }

      // WRITES START HERE
      // 3. Deduct/Lock balances
      if (!creatorCoinsAlreadyLocked) {
        transaction.update(creatorRef, {
          balance: creatorData.balance - entryFee,
          lockedBalance: (creatorData.lockedBalance || 0) + entryFee
        });
      }

      const newJoinerBalance = joinerData.balance - entryFee;
      const newJoinerLocked = (joinerData.lockedBalance || 0) + entryFee;

      transaction.update(joinerRef, {
        balance: newJoinerBalance,
        lockedBalance: newJoinerLocked
      });

      // Log joiner lock to coinTransactions
      const coinTxRef = adminDb.collection('coinTransactions').doc();
      transaction.set(coinTxRef, {
        id: coinTxRef.id,
        userId,
        type: 'MATCH_JOIN_LOCK',
        amount: -entryFee,
        balanceBefore: joinerData.balance,
        balanceAfter: newJoinerBalance,
        referenceId: gameId,
        description: `Entry fee locked for Public Game ${gameId}`,
        createdAt: Date.now(),
        status: 'COMPLETED'
      });

      // 4. Create the actual Match document
      const matchId = `M_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const matchRef = adminDb.collection('matches').doc(matchId);
      
      transaction.set(matchRef, {
        matchId,
        playerA: gameData.creatorId,
        playerB: userId,
        
        entryAmount: entryFee,
        poolAmount: gameData.potentialTotalStack,
        winnerPrize: gameData.potentialWinnerPrize,
        platformFee: gameData.potentialPlatformFee,
        
        feeRate: gameData.feeRate,
        feePercent: gameData.feePercent,
        feePerPlayer: gameData.feePerPlayer,
        feeRuleVersion: "entry-fee-tier-v1",
        
        status: 'MATCHED',
        resultStatus: 'PENDING',
        createdAt: Date.now()
      });

      // 5. Update Public Game
      transaction.update(gameRef, {
        status: 'MATCHED',
        joinedBy: userId,
        joinedByName: joinerData.displayName || joinerData.phoneNumber || 'Player',
        joinedAt: Date.now(),
        matchId: matchId
      });

      return { matchId, entryAmount: entryFee };
    });

    // 6. Generate Room Code async after transaction succeeds
    const ludoProvider = getLudoProvider();
    const roomResult = await ludoProvider.createRoom(result.entryAmount);

    await adminDb.collection('matches').doc(result.matchId).update({
      roomCode: roomResult.roomCode,
      providerMatchId: roomResult.providerMatchId,
      status: 'ROOM_READY',
      roomCreatedAt: Date.now()
    });
    
    // Also update public game with room code so clients can redirect easily if needed
    await adminDb.collection('publicGames').doc(gameId).update({
      roomCode: roomResult.roomCode
    });
    
    return NextResponse.json({ 
      success: true, 
      matchId: result.matchId,
      roomCode: roomResult.roomCode,
      status: 'ROOM_READY'
    });

  } catch (error: any) {
    console.error('Join public game error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
