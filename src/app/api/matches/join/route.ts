import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import crypto from 'crypto';
import { calculateMatchFee } from '@/lib/utils/fee';
import {
  BLOCKING_MATCH_STATUSES,
  GAME_MODES,
  MATCHMAKING_LOCK_STATUSES,
  MATCH_STATUSES,
  OPEN_PUBLIC_GAME_STATUSES,
  PUBLIC_GAME_SECRETS_COLLECTION,
  PUBLIC_LISTING_STATUSES,
  WAITING_MATCH_STATUSES,
  buildCreatorRoomCodeFields,
  buildPairedMatchRoomFields,
  getGameModeLabel,
  getVerifiedGameMode,
  isValidGameMode,
  normalizeGameMode,
  validateLudoRoomCode,
} from '@/lib/matches/constants';
import {
  MatchmakingError,
  getUserMatchmakingLockRef,
  isUserBlockedByActiveMatch,
} from '@/lib/matches/matchmaking';
import { writeNotificationInTransaction } from '@/lib/matches/notifications';
import { sanitizePublicAvatarUrl, syncLiveMatchInTransaction } from '@/lib/matches/runningBattles';
import { applyWalletCredit, canAffordMatchEntry } from '@/lib/wallet/balance';

export async function POST(req: NextRequest) {
  try {
    // Identity comes from the verified Firebase ID token — never the body.
    const userId = await verifyRequestUser(req);

    const { entryAmount, roomCode, gameMode: rawGameMode, roomCodeWarningConfirmed } = await req.json();

    if (!isValidGameMode(rawGameMode)) {
      return NextResponse.json(
        { error: 'Valid gameMode (CLASSIC or ONE_KILL) is required.', code: 'INVALID_GAME_MODE' },
        { status: 400 }
      );
    }
    const gameMode = rawGameMode;

    if (gameMode === GAME_MODES.ONE_KILL && roomCodeWarningConfirmed !== true) {
      return NextResponse.json(
        {
          error: 'You must confirm the 1 Kill Ludo room-code warning before proceeding.',
          code: 'ONE_KILL_WARNING_REQUIRED',
        },
        { status: 400 }
      );
    }

    const hasProvidedRoomCode =
      roomCode !== undefined && roomCode !== null && String(roomCode).trim() !== '';
    const roomCodeCheck = hasProvidedRoomCode ? validateLudoRoomCode(roomCode) : null;
    if (roomCodeCheck && !roomCodeCheck.valid) {
      return NextResponse.json(
        { error: roomCodeCheck.error || 'Invalid room code. Enter a 6 to 8 digit numeric room code from Ludo King.' },
        { status: 400 }
      );
    }

    // Dynamically fetch allowed tiers from settings
    const settingsDoc = await adminDb.collection('settings').doc('platform').get();
    let allowedAmounts = [100, 500, 1500]; // Fallback
    let feeConfig = null;
    if (settingsDoc.exists) {
      const data = settingsDoc.data();
      if (data?.maintenanceMode || data?.emergencyFreezes?.platform) {
        return NextResponse.json(
          { error: 'Platform is under maintenance. Cannot join matches right now.' },
          { status: 503 }
        );
      }
      if (data?.emergencyFreezes?.matches) {
        return NextResponse.json(
          { error: 'Matchmaking is currently frozen. Cannot join matches.' },
          { status: 503 }
        );
      }
      if (Array.isArray(data?.matchPricing) && data.matchPricing.length > 0) {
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

    // Perform secure transaction for wallet locking, matchmaking lock acquisition, and match creation
    const result = await adminDb.runTransaction(async (transaction) => {
      const userRef = adminDb.collection('users').doc(userId);
      const userLockRef = getUserMatchmakingLockRef(adminDb, userId);

      // Wave 1 reads
      const [userDoc, userLockDoc, waitingMatchesSnapshot, userOpenSnap, matchADocs, matchBDocs] =
        await Promise.all([
          transaction.get(userRef),
          userLockRef ? transaction.get(userLockRef) : Promise.resolve(null),
          transaction.get(
            adminDb
              .collection('matches')
              .where('status', 'in', WAITING_MATCH_STATUSES)
              .where('entryAmount', '==', entryAmount)
              .limit(8)
          ),
          transaction.get(
            adminDb
              .collection('publicGames')
              .where('creatorId', '==', userId)
              .where('status', 'in', OPEN_PUBLIC_GAME_STATUSES)
          ),
          transaction.get(
            adminDb.collection('matches').where('playerA', '==', userId).where('status', 'in', BLOCKING_MATCH_STATUSES)
          ),
          transaction.get(
            adminDb.collection('matches').where('playerB', '==', userId).where('status', 'in', BLOCKING_MATCH_STATUSES)
          ),
        ]);

      if (!userDoc.exists) {
        throw new Error('User not found');
      }

      const now = Date.now();
      const userActiveMatchId =
        userLockDoc && userLockDoc.exists ? userLockDoc.data()?.activeMatchId : null;
      const [userLockActiveMatchDoc] = await Promise.all([
        userActiveMatchId
          ? transaction.get(adminDb.collection('matches').doc(userActiveMatchId))
          : Promise.resolve(null),
      ]);

      const userBlocked = isUserBlockedByActiveMatch({
        lockDoc: userLockDoc,
        activeLockMatchDoc: userLockActiveMatchDoc,
        blockingMatchDocs: [...matchADocs.docs, ...matchBDocs.docs],
        userId,
        now,
      });

      if (userBlocked) {
        throw new Error('You have an active match in progress. Please finish it before starting another match.');
      }

      const userData = userDoc.data()!;
      const userName = userData.displayName || userData.phoneNumber || 'Player';
      const userBalanceNum = Number(userData.balance || 0);

      if (!canAffordMatchEntry(userBalanceNum, entryAmount)) {
        throw new Error(
          userBalanceNum < 0
            ? `Outstanding penalty debt of ${Math.abs(userBalanceNum)} coins must be cleared before joining a paid match.`
            : 'Insufficient balance'
        );
      }

      let foundWaitingMatch: any = null;
      waitingMatchesSnapshot.forEach((doc) => {
        const data = doc.data();
        const expiresAt = data.expiresAt || (data.createdAt || 0) + 120000;
        const isExpired = expiresAt <= now;
        if (
          !foundWaitingMatch &&
          data.gameMode === gameMode &&
          !data.gameModeNeedsAdminReview &&
          data.playerA !== userId &&
          !isExpired &&
          !data.playerB
        ) {
          foundWaitingMatch = { id: doc.id, ...data };
        }
      });

      // Wave 2 reads BEFORE ANY WRITE (creator info + any public listings to cancel upon match)
      const creatorId = foundWaitingMatch?.playerA || null;
      const creatorRef = creatorId ? adminDb.collection('users').doc(creatorId) : null;
      const creatorLockRef = creatorId ? getUserMatchmakingLockRef(adminDb, creatorId) : null;

      const [creatorDoc, creatorLockDoc, creatorOpenSnap] = await Promise.all([
        creatorRef ? transaction.get(creatorRef) : Promise.resolve(null),
        creatorLockRef ? transaction.get(creatorLockRef) : Promise.resolve(null),
        creatorId
          ? transaction.get(
            adminDb
              .collection('publicGames')
              .where('creatorId', '==', creatorId)
              .where('status', 'in', OPEN_PUBLIC_GAME_STATUSES)
          )
          : Promise.resolve(null),
      ]);

      // Verify waiting creator hasn't been locked into a *different* match concurrently
      if (foundWaitingMatch && creatorLockDoc && creatorLockDoc.exists) {
        const cLock = creatorLockDoc.data()!;
        if (
          (cLock.lockStatus === MATCHMAKING_LOCK_STATUSES.MATCHED ||
            cLock.lockStatus === MATCHMAKING_LOCK_STATUSES.LOCKED ||
            cLock.lockStatus === MATCHMAKING_LOCK_STATUSES.MATCHING) &&
          cLock.activeMatchId &&
          cLock.activeMatchId !== foundWaitingMatch.id
        ) {
          foundWaitingMatch = null;
        }
      }

      if (foundWaitingMatch === undefined && roomCodeCheck?.valid && roomCodeWarningConfirmed !== true) {
        throw new MatchmakingError(
          `You must confirm the ${getGameModeLabel(gameMode)} room-code warning before submitting a room code.`,
          400,
          gameMode === GAME_MODES.ONE_KILL ? 'ONE_KILL_WARNING_REQUIRED' : 'ROOM_CODE_WARNING_REQUIRED'
        );
      }

      const creatorName =
        foundWaitingMatch?.playerAName ||
        (creatorDoc && creatorDoc.exists
          ? creatorDoc.data()?.displayName || creatorDoc.data()?.phoneNumber || 'Creator'
          : 'Creator');

      const otherUserListings = userOpenSnap.docs.slice(0, 20);
      const otherCreatorListings = foundWaitingMatch && creatorOpenSnap ? creatorOpenSnap.docs.slice(0, 20) : [];
      const allToCancel = [...otherUserListings, ...otherCreatorListings];

      const refundDocs = await Promise.all(
        allToCancel.map((d) =>
          transaction.get(adminDb.collection('coinTransactions').doc(`TX_REFUND_${d.id}`))
        )
      );

      // Calculate pool and dynamic fees from platform settings
      const feeDetails = calculateMatchFee(entryAmount, 2, feeConfig);
      const poolAmount = feeDetails.totalStack;
      const platformFee = feeDetails.totalPlatformFee;
      const winnerPrize = feeDetails.winnerPrize;

      const targetMatchId = foundWaitingMatch ? foundWaitingMatch.id : matchId;

      // Wallet updates (single net update per user)
      let userBal = Number(userData.balance || 0);
      let userLocked = Number(userData.lockedBalance || 0);
      const initialUserBal = userBal;
      userBal -= entryAmount;
      userLocked += entryAmount;

      const coinTxId = `TX_QP_${targetMatchId}_${userId}`;
      transaction.set(adminDb.collection('coinTransactions').doc(coinTxId), {
        id: coinTxId,
        userId,
        type: 'MATCH_JOIN_LOCK',
        amount: -entryAmount,
        balanceBefore: initialUserBal,
        balanceAfter: userBal,
        referenceId: targetMatchId,
        gameMode,
        description: `Entry fee locked for ${getGameModeLabel(gameMode)} Match ${targetMatchId}`,
        createdAt: now,
        status: 'COMPLETED',
      });

      let creatorBal = creatorDoc && creatorDoc.exists ? Number(creatorDoc.data()!.balance || 0) : 0;
      let creatorLocked =
        creatorDoc && creatorDoc.exists ? Number(creatorDoc.data()!.lockedBalance || 0) : 0;
      let creatorCancelCount = 0;
      let userCancelCount = 0;

      allToCancel.forEach((doc, idx) => {
        const d = doc.data();
        const fee = Number(d.entryFee || 0);
        const refundDoc = refundDocs[idx];
        const belongsToCaller = d.creatorId === userId;
        const shouldRefund =
          d.coinsLocked !== false && fee > 0 && (!refundDoc || !refundDoc.exists);

        if (belongsToCaller) {
          userCancelCount += 1;
          if (shouldRefund) {
            const creditCalc = applyWalletCredit(userBal, fee);
            userBal = creditCalc.balanceAfter;
            userLocked = Math.max(0, userLocked - fee);
            transaction.set(adminDb.collection('coinTransactions').doc(`TX_REFUND_${doc.id}`), {
              id: `TX_REFUND_${doc.id}`,
              userId,
              type: 'GAME_AUTO_CANCEL_REFUND',
              amount: fee,
              balanceBefore: creditCalc.balanceBefore,
              balanceAfter: creditCalc.balanceAfter,
              debtBefore: creditCalc.debtBefore,
              debtAfter: creditCalc.debtAfter,
              debtRecovered: creditCalc.debtRecovered,
              netCreditedToAvailable: creditCalc.netCreditedToAvailable,
              referenceId: doc.id,
              matchId: targetMatchId,
              gameMode: getVerifiedGameMode(d.gameMode),
              description: `Refund: Listing ${doc.id} cancelled upon entering Match ${targetMatchId}`,
              createdAt: now,
              status: 'COMPLETED',
            });
          }
        } else if (creatorDoc && creatorDoc.exists) {
          creatorCancelCount += 1;
          if (shouldRefund) {
            const creditCalc = applyWalletCredit(creatorBal, fee);
            creatorBal = creditCalc.balanceAfter;
            creatorLocked = Math.max(0, creatorLocked - fee);
            transaction.set(adminDb.collection('coinTransactions').doc(`TX_REFUND_${doc.id}`), {
              id: `TX_REFUND_${doc.id}`,
              userId: d.creatorId,
              type: 'GAME_AUTO_CANCEL_REFUND',
              amount: fee,
              balanceBefore: creditCalc.balanceBefore,
              balanceAfter: creditCalc.balanceAfter,
              debtBefore: creditCalc.debtBefore,
              debtAfter: creditCalc.debtAfter,
              debtRecovered: creditCalc.debtRecovered,
              netCreditedToAvailable: creditCalc.netCreditedToAvailable,
              referenceId: doc.id,
              matchId: targetMatchId,
              gameMode: getVerifiedGameMode(d.gameMode),
              description: `Refund: Listing ${doc.id} cancelled upon entering Match ${targetMatchId}`,
              createdAt: now,
              status: 'COMPLETED',
            });
          }
        }

        transaction.update(doc.ref, {
          status: PUBLIC_LISTING_STATUSES.CANCELLED,
          cancelledReason: 'ENTERED_OTHER_MATCH',
          cancelledAtMatchId: targetMatchId,
          coinsLocked: false,
          coinsReleased: true,
          cancelledAt: now,
          updatedAt: now,
        });
        transaction.delete(adminDb.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(doc.id));
      });

      transaction.update(userRef, {
        balance: userBal,
        lockedBalance: userLocked,
      });

      if (creatorRef && creatorCancelCount > 0 && creatorDoc && creatorDoc.exists) {
        transaction.update(creatorRef, {
          balance: creatorBal,
          lockedBalance: creatorLocked,
        });
      }

      if (foundWaitingMatch) {
        const matchRef = adminDb.collection('matches').doc(foundWaitingMatch.id);
        const prevStatusHistory = Array.isArray(foundWaitingMatch.statusHistory)
          ? foundWaitingMatch.statusHistory
          : [];
        const existingRoomHistory = Array.isArray(foundWaitingMatch.roomCodeHistory)
          ? foundWaitingMatch.roomCodeHistory
          : [];
        const pairedFields = buildPairedMatchRoomFields({
          rawRoomCode: foundWaitingMatch.roomCode,
          creatorId: foundWaitingMatch.playerA,
          creatorName,
          joinerId: userId,
          now,
          submittedAt: foundWaitingMatch.roomCodeSubmittedAt || foundWaitingMatch.createdAt || now,
          existingRoomCodeHistory: existingRoomHistory,
          prevStatusHistory,
        });

        const creatorDataForAvatar =
          creatorDoc && creatorDoc.exists ? creatorDoc.data() : null;
        const playerAAvatar = sanitizePublicAvatarUrl(
          foundWaitingMatch.playerAAvatar ||
            creatorDataForAvatar?.photoURL ||
            creatorDataForAvatar?.avatarUrl
        );
        const playerBAvatar = sanitizePublicAvatarUrl(
          userData.photoURL || userData.avatarUrl
        );

        const joinedMatchUpdates = {
          gameMode,
          gameModeVerified: true,
          gameModeStatus: 'VERIFIED',
          gameModeNeedsAdminReview: false,
          playerAName: creatorName,
          playerAAvatar,
          playerB: userId,
          playerBName: userName,
          playerBAvatar,
          roomCodeWarningConfirmedByJoiner: gameMode === GAME_MODES.ONE_KILL ? Boolean(roomCodeWarningConfirmed) : false,
          ...pairedFields,
          matchedAt: now,
          matchReadyAt: now,
          updatedAt: now,
        };

        transaction.update(matchRef, joinedMatchUpdates);
        syncLiveMatchInTransaction(
          adminDb,
          transaction,
          foundWaitingMatch.id,
          { ...foundWaitingMatch, ...joinedMatchUpdates },
          { now }
        );

        if (creatorLockRef && creatorId) {
          transaction.set(creatorLockRef, {
            userId: creatorId,
            activeListingId: null,
            activeMatchId: foundWaitingMatch.id,
            lockStatus: MATCHMAKING_LOCK_STATUSES.MATCHED,
            lockedAt: now,
            updatedAt: now,
          });
        }
        if (userLockRef) {
          transaction.set(userLockRef, {
            userId,
            activeListingId: null,
            activeMatchId: foundWaitingMatch.id,
            lockStatus: MATCHMAKING_LOCK_STATUSES.MATCHED,
            lockedAt: now,
            updatedAt: now,
          });
        }

        for (const uid of [creatorId, userId].filter(Boolean) as string[]) {
          writeNotificationInTransaction(
            transaction,
            adminDb,
            {
              userId: uid,
              recipientRole: 'USER',
              type: 'MATCH_CONFIRMED',
              title: gameMode === GAME_MODES.ONE_KILL ? '🔥 1 Kill Match Confirmed!' : '🎮 Match Confirmed!',
              message:
                gameMode === GAME_MODES.ONE_KILL
                  ? 'You have successfully matched in 1 Goti / 1 Kill Ludo.'
                  : 'You have successfully matched with another player.',
              matchId: foundWaitingMatch.id,
              metadata: { gameMode },
            },
            now
          );
        }

        if (userCancelCount > 0) {
          writeNotificationInTransaction(
            transaction,
            adminDb,
            {
              userId,
              recipientRole: 'USER',
              type: 'LISTING_AUTO_CANCELLED',
              title: 'Other Listings Cancelled',
              message: 'Your other public listings have been cancelled because you entered a match.',
              matchId: foundWaitingMatch.id,
            },
            now
          );
        }

        return {
          action: 'JOINED' as const,
          matchId: foundWaitingMatch.id,
          status: pairedFields.status,
          entryAmount,
          roomCodeReady: Boolean(pairedFields.roomCode),
        };
      } else {
        const newMatchRef = adminDb.collection('matches').doc(matchId);
        const expiresAt = now + 120000;
        const roomFields = roomCodeCheck?.valid
          ? buildCreatorRoomCodeFields({
              roomCode: roomCodeCheck.code,
              creatorId: userId,
              creatorName: userName,
              submittedAt: now,
            })
          : {
              roomCode: null,
              roomCodeSubmittedAt: null,
              roomCodeSubmittedBy: null,
              roomCodeUpdatedAt: null,
              roomCodeUpdatedBy: null,
              roomCodeHistory: [] as any[],
            };

        transaction.set(newMatchRef, {
          matchId,
          gameMode,
          gameModeVerified: true,
          gameModeStatus: 'VERIFIED',
          gameModeNeedsAdminReview: false,
          playerA: userId,
          playerAName: userName,
          playerAAvatar: sanitizePublicAvatarUrl(userData.photoURL || userData.avatarUrl),
          playerB: null,
          playerBName: null,
          entryAmount,
          poolAmount,
          winnerPrize,
          platformFee,
          originalPlatformFee: platformFee,
          feePercent: feeDetails.feePercent,
          status: MATCH_STATUSES.WAITING_FOR_PLAYER,
          resultStatus: 'PENDING',
          roomCodeWarningConfirmedByCreator: Boolean(roomCodeCheck?.valid && roomCodeWarningConfirmed === true),
          ...roomFields,
          statusHistory: [
            { status: MATCH_STATUSES.WAITING_FOR_PLAYER, changedBy: userId, timestamp: now },
          ],
          createdAt: now,
          expiresAt: expiresAt,
        });

        if (userLockRef) {
          transaction.set(userLockRef, {
            userId,
            activeListingId: null,
            activeMatchId: matchId,
            lockStatus: MATCHMAKING_LOCK_STATUSES.LOCKED,
            lockedAt: now,
            updatedAt: now,
          });
        }

        if (userCancelCount > 0) {
          writeNotificationInTransaction(
            transaction,
            adminDb,
            {
              userId,
              recipientRole: 'USER',
              type: 'LISTING_AUTO_CANCELLED',
              title: 'Other Listings Cancelled',
              message: 'Your other public listings have been cancelled because you entered a match.',
              matchId,
            },
            now
          );
        }

        return {
          action: 'CREATED' as const,
          matchId,
          gameMode,
          status: MATCH_STATUSES.WAITING_FOR_PLAYER,
          entryAmount,
          expiresAt,
          roomCodeReady: Boolean(roomCodeCheck?.valid),
        };
      }
    });

    return NextResponse.json({
      success: true,
      matchId: result.matchId,
      gameMode,
      status: result.status,
      roomCodeReady: result.roomCodeReady,
      joinedExisting: result.action === 'JOINED',
    });
  } catch (error: any) {
    console.error('Match join error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof MatchmakingError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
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
