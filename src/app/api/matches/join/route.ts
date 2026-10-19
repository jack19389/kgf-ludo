import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import crypto from 'crypto';
import { getLudoProvider } from '@/lib/ludo/provider';
import { calculateMatchFee } from '@/lib/utils/fee';

export async function POST(req: NextRequest) {
  try {
    // Identity comes from the verified Firebase ID token — never the body.
    const userId = await verifyRequestUser(req);

    const { entryAmount } = await req.json();

    // Dynamically fetch allowed tiers from settings
    const settingsDoc = await adminDb.collection('settings').doc('platform').get();
    let allowedAmounts = [100, 500, 1500]; // Fallback
    let feeConfig = null;
    if (settingsDoc.exists) {
      const data = settingsDoc.data();
      if (data?.matchPricing) {
        allowedAmounts = data.matchPricing.map((tier: any) => tier.entryFee);
      }
      if (data?.feeConfig) {
        feeConfig = data.feeConfig;
      }
    }

    if (!allowedAmounts.includes(entryAmount)) {
      return NextResponse.json(
        { error: `Invalid entry amount. Allowed: ${allowedAmounts.join(', ')}` },
        { status: 400 }
      );
    }

    const matchId = `M_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    // Perform secure transaction for wallet locking and match creation
    const result = await adminDb.runTransaction(async (transaction) => {
      const userRef = adminDb.collection('users').doc(userId);
      const userDoc = await transaction.get(userRef);

      if (!userDoc.exists) {
        throw new Error('User not found');
      }

      const userData = userDoc.data()!;

      // 1. Check if user has sufficient available balance
      if (userData.balance < entryAmount) {
        throw new Error('Insufficient balance');
      }

      // 2. Search for a waiting match (READ MUST HAPPEN BEFORE ANY WRITES)
      const waitingMatchesQuery = adminDb.collection('matches')
        .where('status', '==', 'WAITING')
        .where('entryAmount', '==', entryAmount)
        .limit(5);
        
      const waitingMatchesSnapshot = await transaction.get(waitingMatchesQuery);
      
      let foundWaitingMatch: any = null;
      const now = Date.now();
      waitingMatchesSnapshot.forEach((doc) => {
        const data = doc.data();
        const expiresAt = data.expiresAt || ((data.createdAt || 0) + 120000);
        const isExpired = expiresAt <= now;
        if (!foundWaitingMatch && data.playerA !== userId && !isExpired) {
           foundWaitingMatch = { id: doc.id, ...data };
        }
      });

      // 3. Lock the entry coins (WRITE)
      const newBalance = userData.balance - entryAmount;
      const newLockedBalance = (userData.lockedBalance || 0) + entryAmount;

      transaction.update(userRef, {
        balance: newBalance,
        lockedBalance: newLockedBalance
      });

      // Record ledger entry
      const coinTxRef = adminDb.collection('coinTransactions').doc();
      transaction.set(coinTxRef, {
        id: coinTxRef.id,
        userId,
        type: 'MATCH_JOIN_LOCK',
        amount: -entryAmount,
        balanceBefore: userData.balance,
        balanceAfter: newBalance,
        referenceId: matchId,
        description: `Entry fee locked for Match ${matchId}`,
        createdAt: now,
        status: 'COMPLETED'
      });

      // Calculate pool and dynamic fees from platform settings
      const feeDetails = calculateMatchFee(entryAmount, 2, feeConfig);
      const feePercent = feeDetails.feePercent;
      const feeRate = feeDetails.feeRate;
      const poolAmount = feeDetails.totalStack;
      const platformFee = feeDetails.totalPlatformFee;
      const winnerPrize = feeDetails.winnerPrize;

      if (foundWaitingMatch) {
        // Join existing match
        const matchRef = adminDb.collection('matches').doc(foundWaitingMatch.id);
        transaction.update(matchRef, {
          playerB: userId,
          status: 'MATCHED'
        });
        
        return { matchId: foundWaitingMatch.id, status: 'MATCHED', entryAmount };
      } else {
        // Create new waiting match with 2-minute expiration (120,000 ms)
        const newMatchRef = adminDb.collection('matches').doc(matchId);
        const expiresAt = now + 120000;
        
        transaction.set(newMatchRef, {
          matchId,
          playerA: userId,
          entryAmount,
          poolAmount,
          winnerPrize,
          platformFee,
          status: 'WAITING',
          createdAt: now,
          expiresAt: expiresAt
        });
        
        return { matchId, status: 'WAITING', entryAmount, expiresAt };
      }
    });

    if (result.status === 'MATCHED') {
       // 4. Generate Room Code async after transaction succeeds since we are now matched
       const ludoProvider = getLudoProvider();
       const roomResult = await ludoProvider.createRoom(result.entryAmount);
   
       await adminDb.collection('matches').doc(result.matchId).update({
         roomCode: roomResult.roomCode,
         providerMatchId: roomResult.providerMatchId,
         status: 'ROOM_READY',
         roomCreatedAt: Date.now()
       });
       
       return NextResponse.json({ 
         success: true, 
         matchId: result.matchId,
         roomCode: roomResult.roomCode,
         status: 'ROOM_READY'
       });
    }

    return NextResponse.json({ 
      success: true, 
      matchId: result.matchId,
      status: 'WAITING'
    });

  } catch (error: any) {
    console.error('Match join error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error.message === 'Insufficient balance' || error.message === 'User not found') {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
