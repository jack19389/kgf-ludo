import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import crypto from 'crypto';
import { getLudoProvider } from '@/lib/ludo/provider';
import { calculateMatchFee } from '@/lib/utils/fee';

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { entryFee } = await req.json();

    if (!entryFee || typeof entryFee !== 'number' || entryFee < 10) {
      return NextResponse.json({ error: 'Invalid entry fee' }, { status: 400 });
    }

    const result = await adminDb.runTransaction(async (transaction) => {
      // 1. Get Settings
      const settingsRef = adminDb.collection('settings').doc('platform');
      const settingsDoc = await transaction.get(settingsRef);
      let expirationMinutes = 10;
      let feeConfig = null;
      
      if (settingsDoc.exists) {
        const data = settingsDoc.data();
        if (data?.publicGameExpirationMinutes) {
          expirationMinutes = data.publicGameExpirationMinutes;
        }
        if (data?.feeConfig) {
          feeConfig = data.feeConfig;
        }
      }

      // 2. Lock current user's profile to check balance early
      const currentUserRef = adminDb.collection('users').doc(userId);
      const currentUserDoc = await transaction.get(currentUserRef);
      if (!currentUserDoc.exists) throw new Error('User not found');
      const currentUserData = currentUserDoc.data()!;

      if (currentUserData.balance < entryFee) {
        throw new Error(`Insufficient balance. You need ${entryFee} coins.`);
      }

      // 3. Search for an available game to join
      const availableGamesQuery = adminDb.collection('publicGames')
        .where('status', '==', 'WAITING')
        .where('entryFee', '==', entryFee)
        .limit(5); // Get a few to filter out the user's own games

      const availableGamesDocs = await transaction.get(availableGamesQuery);
      
      let gameToJoin: any = null;
      for (const doc of availableGamesDocs.docs) {
        const game = doc.data();
        if (game.creatorId !== userId && game.expiresAt > Date.now()) {
          gameToJoin = { id: doc.id, ...game };
          break;
        }
      }

      // --- FLOW A: JOIN EXISTING GAME ---
      if (gameToJoin) {
        const gameRef = adminDb.collection('publicGames').doc(gameToJoin.id);
        const creatorRef = adminDb.collection('users').doc(gameToJoin.creatorId);
        const creatorCoinsAlreadyLocked = gameToJoin.coinsLocked === true;
        if (!creatorCoinsAlreadyLocked) {
          if (!creatorDoc.exists || (creatorDoc.data()!.balance || 0) < entryFee) {
            throw new Error('Matchmaking collision. Please try again.');
          }
          transaction.update(creatorRef, {
            balance: (creatorDoc.data()!.balance || 0) - entryFee,
            lockedBalance: (creatorDoc.data()!.lockedBalance || 0) + entryFee
          });
        }

        transaction.update(currentUserRef, {
          balance: currentUserData.balance - entryFee,
          lockedBalance: (currentUserData.lockedBalance || 0) + entryFee
        });

        // Create Match
        const matchId = `M_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
        const matchRef = adminDb.collection('matches').doc(matchId);
        
        transaction.set(matchRef, {
          matchId,
          playerA: gameToJoin.creatorId,
          playerB: userId,
          entryAmount: entryFee,
          poolAmount: gameToJoin.potentialTotalStack,
          winnerPrize: gameToJoin.potentialWinnerPrize,
          platformFee: gameToJoin.potentialPlatformFee,
          feeRate: gameToJoin.feeRate,
          feePercent: gameToJoin.feePercent,
          feePerPlayer: gameToJoin.feePerPlayer,
          feeRuleVersion: "entry-fee-tier-v1",
          status: 'MATCHED',
          resultStatus: 'PENDING',
          createdAt: Date.now()
        });

        // Update Public Game
        transaction.update(gameRef, {
          status: 'MATCHED',
          joinedBy: userId,
          joinedByName: currentUserData.displayName || currentUserData.phoneNumber || 'Player',
          joinedAt: Date.now(),
          matchId: matchId
        });

        return { action: 'JOINED', matchId, entryAmount: entryFee, gameId: gameToJoin.id };
      }

      // --- FLOW B: CREATE NEW GAME ---
      // Check if user already has a waiting game for this amount
      const existingQuery = adminDb.collection('publicGames')
        .where('creatorId', '==', userId)
        .where('status', '==', 'WAITING')
        .where('entryFee', '==', entryFee);
        
      const existingDocs = await transaction.get(existingQuery);
      if (!existingDocs.empty) {
        return { action: 'ALREADY_WAITING', message: `You already have a waiting game for ${entryFee} coins. Check your 'My Games' section.` };
      }

      // Calculate fees dynamically from platform settings
      const feeDetails = calculateMatchFee(entryFee, 2, feeConfig);
      const feePercent = feeDetails.feePercent;
      const feeRate = feeDetails.feeRate;
      const totalStack = feeDetails.totalStack;
      const platformFee = feeDetails.totalPlatformFee;
      const winnerPrize = feeDetails.winnerPrize;
      const feePerPlayer = feeDetails.feePerPlayer;

      const newGameId = `PG_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const newGameRef = adminDb.collection('publicGames').doc(newGameId);

      const newCreatorBalance = currentUserData.balance - entryFee;
      const newCreatorLocked = (currentUserData.lockedBalance || 0) + entryFee;
      transaction.update(currentUserRef, {
        balance: newCreatorBalance,
        lockedBalance: newCreatorLocked
      });

      transaction.set(newGameRef, {
        gameId: newGameId,
        creatorId: userId,
        creatorName: currentUserData.displayName || currentUserData.phoneNumber || 'Player',
        entryFee,
        status: 'WAITING',
        coinsLocked: true,
        createdAt: Date.now(),
        expiresAt: Date.now() + (expirationMinutes * 60 * 1000),
        
        potentialTotalStack: totalStack,
        potentialWinnerPrize: winnerPrize,
        potentialPlatformFee: platformFee,
        feeRate,
        feePercent,
        feePerPlayer,
      });

      return { action: 'CREATED', gameId: newGameId };
    });

    // Post-transaction handling for JOINED
    if (result.action === 'JOINED') {
      const ludoProvider = getLudoProvider();
      const roomResult = await ludoProvider.createRoom(result.entryAmount || 0);

      await adminDb.collection('matches').doc(result.matchId!).update({
        roomCode: roomResult.roomCode,
        providerMatchId: roomResult.providerMatchId,
        status: 'ROOM_READY',
        roomCreatedAt: Date.now()
      });
      
      await adminDb.collection('publicGames').doc(result.gameId!).update({
        roomCode: roomResult.roomCode
      });
      
      return NextResponse.json({ 
        success: true, 
        action: 'JOINED',
        matchId: result.matchId,
        roomCode: roomResult.roomCode
      });
    }

    if (result.action === 'ALREADY_WAITING') {
      return NextResponse.json({ success: true, action: 'ALREADY_WAITING', message: result.message });
    }

    return NextResponse.json({ success: true, action: 'CREATED', gameId: result.gameId });

  } catch (error: any) {
    console.error('Quick play error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 400 });
  }
}
