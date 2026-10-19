import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import crypto from 'crypto';
import { calculateMatchFee } from '@/lib/utils/fee';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { entryFee } = await req.json();

    if (!entryFee || typeof entryFee !== 'number') {
      return NextResponse.json({ error: 'Invalid entry fee' }, { status: 400 });
    }

    const result = await adminDb.runTransaction(async (transaction) => {
      // 1. Get Settings for expiration
      const settingsRef = adminDb.collection('settings').doc('platform');
      const settingsDoc = await transaction.get(settingsRef);
      let expirationMinutes = 10;
      let feeConfig = null;
      
      if (settingsDoc.exists) {
        const data = settingsDoc.data();
        if (data?.maintenanceMode || data?.emergencyFreezes?.platform) {
          throw new Error('Platform is under maintenance. Cannot create new games.');
        }
        if (data?.emergencyFreezes?.matches) {
          throw new Error('Matchmaking is currently frozen. Cannot create new games.');
        }
        if (data?.publicGameExpirationMinutes) {
          expirationMinutes = data.publicGameExpirationMinutes;
        }
        if (data?.feeConfig) {
          feeConfig = data.feeConfig;
        }
      }

      if (entryFee < 10) {
        throw new Error('Minimum entry amount is 10 coins.');
      }

      // 2. Check user balance
      const userRef = adminDb.collection('users').doc(userId);
      const userDoc = await transaction.get(userRef);
      if (!userDoc.exists) throw new Error('User not found');
      
      const userData = userDoc.data()!;
      if (userData.balance < entryFee) {
        throw new Error(`Insufficient balance. You need ${entryFee} coins.`);
      }

      // 3. Check if user already has a WAITING game
      const existingQuery = adminDb.collection('publicGames')
        .where('creatorId', '==', userId)
        .where('status', '==', 'WAITING');
      
      const existingDocs = await transaction.get(existingQuery);
      if (!existingDocs.empty) {
        throw new Error('You already have a game waiting for an opponent. Please cancel it before creating a new one.');
      }

      // 3.1 Check if user is currently playing an active match
      const matchAQuery = adminDb.collection('matches')
        .where('playerA', '==', userId)
        .where('status', 'in', ['WAITING', 'ROOM_READY']);
      const matchADocs = await transaction.get(matchAQuery);
      
      const matchBQuery = adminDb.collection('matches')
        .where('playerB', '==', userId)
        .where('status', 'in', ['WAITING', 'ROOM_READY']);
      const matchBDocs = await transaction.get(matchBQuery);

      if (!matchADocs.empty || !matchBDocs.empty) {
        throw new Error('You have an active match in progress. Please finish it before creating a new game.');
      }

      // 4. Calculate fees
      const feeDetails = calculateMatchFee(entryFee, 2, feeConfig);

      // 5. Deduct and lock creator's entry coins (WRITE)
      const newBalance = userData.balance - entryFee;
      const newLockedBalance = (userData.lockedBalance || 0) + entryFee;

      transaction.update(userRef, {
        balance: newBalance,
        lockedBalance: newLockedBalance
      });

      const gameId = `G_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const gameRef = adminDb.collection('publicGames').doc(gameId);

      // Record coinTransaction
      const coinTxRef = adminDb.collection('coinTransactions').doc();
      transaction.set(coinTxRef, {
        id: coinTxRef.id,
        userId,
        type: 'GAME_CREATE_LOCK',
        amount: -entryFee,
        balanceBefore: userData.balance,
        balanceAfter: newBalance,
        referenceId: gameId,
        description: `Entry fee locked for Public Game ${gameId}`,
        createdAt: Date.now(),
        status: 'COMPLETED'
      });

      const gameData = {
        gameId,
        creatorId: userId,
        creatorName: userData.displayName || userData.phoneNumber || 'Player',
        
        entryFee: feeDetails.entryFee,
        feeRate: feeDetails.feeRate,
        feePercent: feeDetails.feePercent,
        feePerPlayer: feeDetails.feePerPlayer,
        
        potentialTotalStack: feeDetails.totalStack,
        potentialPlatformFee: feeDetails.totalPlatformFee,
        potentialWinnerPrize: feeDetails.winnerPrize,
        
        status: "WAITING",
        
        createdAt: Date.now(),
        expiresAt: Date.now() + (expirationMinutes * 60 * 1000),
        
        joinedBy: null,
        joinedByName: null,
        joinedAt: null,
        matchId: null,
        roomCode: null,
        coinsLocked: true
      };

      transaction.set(gameRef, gameData);

      return gameData;
    });

    return NextResponse.json({ success: true, game: result });

  } catch (error: any) {
    console.error('Create public game error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
