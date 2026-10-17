import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import crypto from 'crypto';
import { getLudoProvider } from '@/lib/ludo/provider';

export async function POST(req: NextRequest) {
  try {
    // Identity comes from the verified Firebase ID token — never the body.
    const userId = await verifyRequestUser(req);

    const { entryAmount } = await req.json();

    // Dynamically fetch allowed tiers from settings
    const settingsDoc = await adminDb.collection('settings').doc('platform').get();
    let allowedAmounts = [100, 500, 1500]; // Fallback
    if (settingsDoc.exists) {
      const data = settingsDoc.data();
      if (data?.matchPricing) {
        allowedAmounts = data.matchPricing.map((tier: any) => tier.entryFee);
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
        .limit(1);
        
      const waitingMatchesSnapshot = await transaction.get(waitingMatchesQuery);
      
      let foundWaitingMatch: any = null;
      waitingMatchesSnapshot.forEach((doc) => {
        const data = doc.data();
        if (data.playerA !== userId) {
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

      // Calculate pool and dynamic fees (<=500 is 10%, >500 is 6%)
      const feePercent = entryAmount <= 500 ? 10 : 6;
      const feeRate = feePercent / 100;
      const poolAmount = entryAmount * 2;
      const platformFee = Math.floor(poolAmount * feeRate);
      const winnerPrize = poolAmount - platformFee;

      if (foundWaitingMatch) {
        // Join existing match
        const matchRef = adminDb.collection('matches').doc(foundWaitingMatch.id);
        transaction.update(matchRef, {
          playerB: userId,
          status: 'MATCHED'
        });
        
        return { matchId: foundWaitingMatch.id, status: 'MATCHED', entryAmount };
      } else {
        // Create new waiting match
        const newMatchRef = adminDb.collection('matches').doc(matchId);
        
        transaction.set(newMatchRef, {
          matchId,
          playerA: userId,
          entryAmount,
          poolAmount,
          winnerPrize,
          platformFee,
          status: 'WAITING',
          createdAt: Date.now()
        });
        
        return { matchId, status: 'WAITING', entryAmount };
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
