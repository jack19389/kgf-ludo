import crypto from 'crypto';
import {
  BLOCKING_MATCH_STATUSES,
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  MATCHMAKING_CLEANUPS_COLLECTION,
  MATCHMAKING_LOCK_DOC_ID,
  MATCHMAKING_LOCK_STATUSES,
  MATCHMAKING_LOCK_SUBCOLLECTION,
  MATCH_STATUSES,
  OPEN_PUBLIC_GAME_STATUSES,
  PAIRED_PUBLIC_GAME_STATUSES,
  PUBLIC_GAME_SECRETS_COLLECTION,
  PUBLIC_LISTING_STATUSES,
  buildPairedMatchRoomFields,
  doesMatchBlockNewGameForUser,
  getGameModeLabel,
  getRoomCodeDeadlineAt,
  getVerifiedGameMode,
  isRecordAmbiguousGameMode,
  isValidGameMode,
  normalizeGameMode,
  validateGameEntryAmount,
  validateLudoRoomCode,
} from './constants';
import { writeNotificationInTransaction } from './notifications';
import { sanitizePublicAvatarUrl, syncLiveMatchInTransaction } from './runningBattles';
import { calculateMatchFee, getFeeConfigFromPlatformSettings } from '@/lib/utils/fee';
import { applyWalletCredit, canAffordMatchEntry } from '@/lib/wallet/balance';

const MAX_INLINE_CANCEL_LISTINGS = 40;
const CREATOR_ALREADY_MATCHED_MSG =
  'Sorry, this game is no longer available. The creator has already matched with another player. Please choose another game.';

export class MatchmakingError extends Error {
  statusCode: number;
  code: string;
  notifyRejectedUserId?: string;
  rejectedGameId?: string;

  constructor(
    message: string,
    statusCode: number = 400,
    code: string = 'MATCHMAKING_ERROR',
    options?: { notifyRejectedUserId?: string; rejectedGameId?: string }
  ) {
    super(message);
    this.name = 'MatchmakingError';
    this.statusCode = statusCode;
    this.code = code;
    this.notifyRejectedUserId = options?.notifyRejectedUserId;
    this.rejectedGameId = options?.rejectedGameId;
  }
}

export function getUserMatchmakingLockRef(
  db: FirebaseFirestore.Firestore,
  userId: string
): FirebaseFirestore.DocumentReference | null {
  const userDocRef: any = db.collection('users').doc(userId);
  if (typeof userDocRef?.collection !== 'function') {
    return null;
  }
  return userDocRef
    .collection(MATCHMAKING_LOCK_SUBCOLLECTION)
    .doc(MATCHMAKING_LOCK_DOC_ID);
}

/**
 * Evaluates whether a user's matchmaking lock + queried active matches currently block
 * creating or joining a listing.
 */
export function isUserBlockedByActiveMatch(params: {
  lockDoc: FirebaseFirestore.DocumentSnapshot | null;
  activeLockMatchDoc: FirebaseFirestore.DocumentSnapshot | null;
  blockingMatchDocs: FirebaseFirestore.QueryDocumentSnapshot[];
  userId: string;
  now: number;
}): boolean {
  const { lockDoc, activeLockMatchDoc, blockingMatchDocs, userId, now } = params;

  if (blockingMatchDocs.some((doc) => doesMatchBlockNewGameForUser(doc.data(), userId, now))) {
    return true;
  }

  if (!lockDoc || !lockDoc.exists) {
    return false;
  }

  const lockData = lockDoc.data()!;
  const lockedStates: string[] = [
    MATCHMAKING_LOCK_STATUSES.LOCKED,
    MATCHMAKING_LOCK_STATUSES.MATCHING,
    MATCHMAKING_LOCK_STATUSES.MATCHED,
  ];
  if (!lockedStates.includes(lockData.lockStatus)) {
    return false;
  }

  if (lockData.activeMatchId && activeLockMatchDoc) {
    if (activeLockMatchDoc.exists) {
      return doesMatchBlockNewGameForUser(activeLockMatchDoc.data(), userId, now);
    }
    // Locked without an existing match record -> keep locked conservatively.
    return true;
  }

  return true;
}

/**
 * Releases per-user matchmaking lock inside an active transaction ONLY if it still
 * points to `matchId` (prevents unlocking a newer match).
 */
export function releaseUserMatchmakingLockInTx(
  transaction: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  params: {
    userId: string;
    lockDoc: FirebaseFirestore.DocumentSnapshot | null;
    matchId: string;
    now: number;
  }
) {
  const { userId, lockDoc, matchId, now } = params;
  if (!userId || userId.startsWith('MOCK_')) return;
  if (!lockDoc || !lockDoc.exists) return;

  const lockData = lockDoc.data()!;
  if (lockData.activeMatchId && lockData.activeMatchId !== matchId) {
    return;
  }

  const lockRef = getUserMatchmakingLockRef(db, userId);
  if (!lockRef) return;
  transaction.set(
    lockRef,
    {
      userId,
      activeListingId: null,
      activeMatchId: null,
      lockStatus: MATCHMAKING_LOCK_STATUSES.UNLOCKED,
      lockedAt: null,
      updatedAt: now,
    },
    { merge: true }
  );
}

/**
 * Queries a user's open/waiting public game listings using transaction-safe read queries.
 */
async function getUserOpenListingsInTx(
  transaction: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  userId: string
): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  const snap = await transaction.get(
    db
      .collection('publicGames')
      .where('creatorId', '==', userId)
      .where('status', 'in', OPEN_PUBLIC_GAME_STATUSES)
  );
  return snap.docs;
}

/**
 * 1. Create a public game listing (multiple OPEN listings per user allowed simultaneously).
 * Requires a valid 6-8 digit manual Ludo King room code and reserves entryFee coins safely.
 */
export async function createPublicGameListing(
  db: FirebaseFirestore.Firestore,
  params: {
    userId: string;
    entryFee: number;
    roomCode?: unknown;
    gameMode?: unknown;
    roomCodeWarningConfirmed?: boolean;
    now?: number;
  }
) {
  if (params.gameMode !== undefined && params.gameMode !== null && !isValidGameMode(params.gameMode)) {
    throw new MatchmakingError('Invalid game mode specified.', 400, 'INVALID_GAME_MODE');
  }
  const gameMode = normalizeGameMode(params.gameMode);

  const hasPreEnteredCode =
    params.roomCode !== undefined &&
    params.roomCode !== null &&
    String(params.roomCode).trim() !== '';

  if (hasPreEnteredCode && gameMode === GAME_MODES.ONE_KILL && params.roomCodeWarningConfirmed !== true) {
    throw new MatchmakingError(
      'You must confirm the 1 Kill Ludo room-code warning before publishing.',
      400,
      'ONE_KILL_WARNING_REQUIRED'
    );
  }
  if (hasPreEnteredCode && gameMode === GAME_MODES.CLASSIC && params.roomCodeWarningConfirmed === false) {
    throw new MatchmakingError(
      'You must confirm the Ludo Classic room-code warning before publishing.',
      400,
      'ROOM_CODE_WARNING_REQUIRED'
    );
  }

  const amountCheck = validateGameEntryAmount(params.entryFee);
  if (!amountCheck.valid) {
    throw new MatchmakingError(amountCheck.error || 'Invalid entry fee', 400, 'INVALID_ENTRY_FEE');
  }

  const roomCodeCheck = hasPreEnteredCode ? validateLudoRoomCode(params.roomCode) : null;
  if (roomCodeCheck && !roomCodeCheck.valid) {
    throw new MatchmakingError(
      roomCodeCheck.error || 'Please enter a valid 6 to 8 digit Ludo King room code before publishing.',
      400,
      'INVALID_ROOM_CODE'
    );
  }

  const entryFee = amountCheck.amount;
  const now = params.now ?? Date.now();

  return await db.runTransaction(async (transaction) => {
    const settingsRef = db.collection('settings').doc('platform');
    const referralSettingsRef = db.collection('settings').doc('referrals');
    const referralRelRef = db.collection('referrals').doc(params.userId);
    const userRef = db.collection('users').doc(params.userId);
    const lockRef = getUserMatchmakingLockRef(db, params.userId);

    const openListingsQuery = db
      .collection('publicGames')
      .where('creatorId', '==', params.userId)
      .where('status', 'in', OPEN_PUBLIC_GAME_STATUSES);

    const matchAQuery = db
      .collection('matches')
      .where('playerA', '==', params.userId)
      .where('status', 'in', BLOCKING_MATCH_STATUSES);

    const matchBQuery = db
      .collection('matches')
      .where('playerB', '==', params.userId)
      .where('status', 'in', BLOCKING_MATCH_STATUSES);

    // Wave 1 reads
    const [
      settingsDoc,
      referralSettingsDoc,
      referralRelDoc,
      userDoc,
      lockDoc,
      existingOpenDocs,
      matchADocs,
      matchBDocs,
    ] = await Promise.all([
      transaction.get(settingsRef),
      transaction.get(referralSettingsRef),
      transaction.get(referralRelRef),
      transaction.get(userRef),
      lockRef ? transaction.get(lockRef) : Promise.resolve(null),
      transaction.get(openListingsQuery),
      transaction.get(matchAQuery),
      transaction.get(matchBQuery),
    ]);

    if (!userDoc.exists) {
      throw new MatchmakingError('User not found', 404, 'USER_NOT_FOUND');
    }

    let expirationMinutes = 10;
    let feeConfig = null;

    if (settingsDoc.exists) {
      const sData = settingsDoc.data();
      if (sData?.maintenanceMode || sData?.emergencyFreezes?.platform) {
        throw new MatchmakingError(
          'Platform is under maintenance. Cannot create new games.',
          503,
          'MAINTENANCE'
        );
      }
      if (sData?.emergencyFreezes?.matches) {
        throw new MatchmakingError(
          'Matchmaking is currently frozen. Cannot create new games.',
          503,
          'MATCHES_FROZEN'
        );
      }
      if (sData?.publicGameExpirationMinutes) {
        expirationMinutes = Number(sData.publicGameExpirationMinutes);
      }
      if (sData?.feeConfig) {
        feeConfig = sData.feeConfig;
      }
    }

    const activeLockMatchId =
      lockDoc && lockDoc.exists ? lockDoc.data()?.activeMatchId : null;
    const expiredDocs = existingOpenDocs.docs.filter((doc) => {
      const d = doc.data();
      return Boolean(d.expiresAt) && Number(d.expiresAt) <= now;
    });

    // Wave 2 reads BEFORE ANY WRITE (active lock match doc + deterministic refund guards for expired listings)
    const [activeLockMatchDoc, ...expiredRefundDocs] = await Promise.all([
      activeLockMatchId
        ? transaction.get(db.collection('matches').doc(activeLockMatchId))
        : Promise.resolve(null),
      ...expiredDocs.map((d) =>
        transaction.get(db.collection('coinTransactions').doc(`TX_REFUND_${d.id}`))
      ),
    ]);

    const userBlocked = isUserBlockedByActiveMatch({
      lockDoc,
      activeLockMatchDoc,
      blockingMatchDocs: [...matchADocs.docs, ...matchBDocs.docs],
      userId: params.userId,
      now,
    });

    if (userBlocked) {
      throw new MatchmakingError(
        'You have an active match in progress. Please finish it before creating a new game.',
        409,
        'ACTIVE_MATCH_LOCK'
      );
    }

    const userData = userDoc.data()!;
    let expiredRefundTotal = 0;
    expiredDocs.forEach((expDoc, idx) => {
      const expData = expDoc.data();
      const expFee = Number(expData.entryFee || 0);
      const refundDoc = expiredRefundDocs[idx];
      if (expData.coinsLocked !== false && expFee > 0 && (!refundDoc || !refundDoc.exists)) {
        expiredRefundTotal += expFee;
      }
    });

    const currentRawBal = Number(userData.balance || 0);
    const availableBalanceAfterExpiry = currentRawBal + expiredRefundTotal;
    if (!canAffordMatchEntry(availableBalanceAfterExpiry, entryFee)) {
      throw new MatchmakingError(
        availableBalanceAfterExpiry < 0
          ? `Outstanding penalty debt of ${Math.abs(availableBalanceAfterExpiry)} coins must be cleared before creating a paid match.`
          : `Insufficient balance. You need ${entryFee} coins.`,
        400,
        'INSUFFICIENT_BALANCE'
      );
    }

    const feeDetails = calculateMatchFee(entryFee, 2, feeConfig);

    // Optional referral commission metadata (credited strictly upon confirmed match settlement)
    const referralEnabled = referralSettingsDoc.exists
      ? referralSettingsDoc.data()?.enabled !== false
      : true;
    const referralCommissionPercentage = referralSettingsDoc.exists
      ? Number(referralSettingsDoc.data()?.commissionPercentage ?? 2)
      : 2;
    const hasReferrer =
      referralEnabled &&
      referralRelDoc.exists &&
      Boolean(referralRelDoc.data()?.referrerId) &&
      referralRelDoc.data()?.status !== 'SUSPENDED';
    const extraProfit = Math.max(0, Number((feeDetails.winnerPrize - entryFee).toFixed(2)));
    const estimatedReferralCommission = hasReferrer
      ? Math.min(
          Number((extraProfit * (referralCommissionPercentage / 100)).toFixed(2)),
          feeDetails.totalPlatformFee
        )
      : 0;

    // ALL WRITES BELOW THIS LINE
    let runningBalance = Number(userData.balance || 0);
    let runningLocked = Number(userData.lockedBalance || 0);

    expiredDocs.forEach((expDoc, idx) => {
      const expData = expDoc.data();
      const expFee = Number(expData.entryFee || 0);
      const refundDoc = expiredRefundDocs[idx];

      if (expData.coinsLocked !== false && expFee > 0 && (!refundDoc || !refundDoc.exists)) {
        const creditCalc = applyWalletCredit(runningBalance, expFee);
        runningBalance = creditCalc.balanceAfter;
        runningLocked = Math.max(0, runningLocked - expFee);
        transaction.set(db.collection('coinTransactions').doc(`TX_REFUND_${expDoc.id}`), {
          id: `TX_REFUND_${expDoc.id}`,
          userId: params.userId,
          type: 'GAME_EXPIRED_REFUND',
          amount: expFee,
          balanceBefore: creditCalc.balanceBefore,
          balanceAfter: creditCalc.balanceAfter,
          debtBefore: creditCalc.debtBefore,
          debtAfter: creditCalc.debtAfter,
          debtRecovered: creditCalc.debtRecovered,
          netCreditedToAvailable: creditCalc.netCreditedToAvailable,
          referenceId: expDoc.id,
          gameMode: getVerifiedGameMode(expData.gameMode),
          description: `Refund: Expired Public Game ${expDoc.id}`,
          createdAt: now,
          status: 'COMPLETED',
        });
      }

      transaction.update(expDoc.ref, {
        status: PUBLIC_LISTING_STATUSES.EXPIRED,
        coinsLocked: false,
        expiredAt: now,
        updatedAt: now,
      });
      transaction.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(expDoc.id));

      writeNotificationInTransaction(
        transaction,
        db,
        {
          userId: params.userId,
          recipientRole: 'USER',
          type: 'LISTING_EXPIRED',
          title: 'Listing Expired',
          message: 'Your public game listing has expired.',
          metadata: {
            listingId: expDoc.id,
            entryFee: expFee,
            gameMode: getVerifiedGameMode(expData.gameMode),
          },
        },
        now
      );
    });

    const newBalance = runningBalance - entryFee;
    const newLockedBalance = runningLocked + entryFee;

    transaction.update(userRef, {
      balance: newBalance,
      lockedBalance: newLockedBalance,
    });

    // Clear stale matchmaking lock if it previously pointed to a non-blocking match
    if (lockRef && lockDoc && lockDoc.exists && lockDoc.data()?.lockStatus !== MATCHMAKING_LOCK_STATUSES.UNLOCKED) {
      transaction.set(
        lockRef,
        {
          userId: params.userId,
          activeListingId: null,
          activeMatchId: null,
          lockStatus: MATCHMAKING_LOCK_STATUSES.UNLOCKED,
          lockedAt: null,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    const gameId = `G_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const gameRef = db.collection('publicGames').doc(gameId);
    const createLockTxId = `TX_LOCK_${gameId}`;

    transaction.set(db.collection('coinTransactions').doc(createLockTxId), {
      id: createLockTxId,
      userId: params.userId,
      type: 'GAME_CREATE_LOCK',
      amount: -entryFee,
      balanceBefore: runningBalance,
      balanceAfter: newBalance,
      referenceId: gameId,
      gameMode,
      gameModeVerified: true,
      description: `Entry coins reserved for ${getGameModeLabel(gameMode)} Listing ${gameId}`,
      createdAt: now,
      status: 'COMPLETED',
    });

    const gameData = {
      gameId,
      listingId: gameId,
      creatorId: params.userId,
      creatorName: userData.displayName || userData.phoneNumber || 'Player',
      creatorAvatar: sanitizePublicAvatarUrl(userData.photoURL || userData.avatarUrl),
      gameMode,
      gameModeVerified: true,
      gameModeStatus: 'VERIFIED',
      gameModeNeedsAdminReview: false,
      entryFee: feeDetails.entryFee,
      feeRate: feeDetails.feeRate,
      feePercent: feeDetails.feePercent,
      feePerPlayer: feeDetails.feePerPlayer,
      potentialTotalStack: feeDetails.totalStack,
      potentialPlatformFee: feeDetails.totalPlatformFee,
      potentialWinnerPrize: feeDetails.winnerPrize,
      referralEligible: hasReferrer,
      referralCommissionPercent: referralEnabled ? referralCommissionPercentage : 0,
      potentialReferralCommission: estimatedReferralCommission,
      status: PUBLIC_LISTING_STATUSES.OPEN,
      createdAt: now,
      updatedAt: now,
      expiresAt: now + expirationMinutes * 60 * 1000,
      joinedBy: null,
      joinedByName: null,
      joinedAt: null,
      matchId: null,
      roomCode: null,
      hasRoomCode: Boolean(roomCodeCheck?.valid),
      roomCodeWarningConfirmed: Boolean(roomCodeCheck?.valid && params.roomCodeWarningConfirmed),
      roomCodeWarningConfirmedAt: roomCodeCheck?.valid && params.roomCodeWarningConfirmed ? now : null,
      coinsLocked: true,
    };

    transaction.set(gameRef, gameData);
    if (roomCodeCheck?.valid) {
      transaction.set(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(gameId), {
        gameId,
        creatorId: params.userId,
        gameMode,
        roomCode: roomCodeCheck.code,
        createdAt: now,
      });
    }

    return gameData;
  });
}

/**
 * 2. Race-safe atomic public listing join & match confirmation transaction.
 * Locks both players (`users/{uid}/matchmaking/current`), confirms ONE match, marks target listing MATCHED,
 * automatically cancels & refunds other unmatched listings for BOTH players, and queues overflow cleanup if needed.
 */
export async function joinPublicGameListing(
  db: FirebaseFirestore.Firestore,
  params: {
    gameId: string;
    joinerId: string;
    expectedGameMode?: unknown;
    roomCodeWarningConfirmed?: boolean;
    now?: number;
  }
) {
  const { gameId, joinerId } = params;
  const now = params.now ?? Date.now();

  if (
    params.expectedGameMode !== undefined &&
    params.expectedGameMode !== null &&
    !isValidGameMode(params.expectedGameMode)
  ) {
    throw new MatchmakingError('Invalid game mode specified.', 400, 'INVALID_GAME_MODE');
  }

  if (!gameId || typeof gameId !== 'string') {
    throw new MatchmakingError('Missing gameId', 400, 'MISSING_GAME_ID');
  }

  let txResult: {
    idempotent: boolean;
    matchId: string;
    gameMode: string;
    entryAmount: number;
    status: string;
    roomCodeReady: boolean;
    cancelledCreatorListings: number;
    cancelledJoinerListings: number;
    needsOverflowCleanup: boolean;
  };

  try {
    txResult = await db.runTransaction(async (transaction) => {
      const settingsRef = db.collection('settings').doc('platform');
      const listingRef = db.collection('publicGames').doc(gameId);
      const secretRef = db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(gameId);
      const joinerRef = db.collection('users').doc(joinerId);
      const joinerLockRef = getUserMatchmakingLockRef(db, joinerId);

      // Wave 1 reads
      const [
        settingsDoc,
        listingDoc,
        secretDoc,
        joinerDoc,
        joinerLockDoc,
        joinerOpenDocs,
        joinerMatchesA,
        joinerMatchesB,
      ] = await Promise.all([
        transaction.get(settingsRef),
        transaction.get(listingRef),
        transaction.get(secretRef),
        transaction.get(joinerRef),
        joinerLockRef ? transaction.get(joinerLockRef) : Promise.resolve(null),
        getUserOpenListingsInTx(transaction, db, joinerId),
        transaction.get(
          db.collection('matches').where('playerA', '==', joinerId).where('status', 'in', BLOCKING_MATCH_STATUSES)
        ),
        transaction.get(
          db.collection('matches').where('playerB', '==', joinerId).where('status', 'in', BLOCKING_MATCH_STATUSES)
        ),
      ]);

      if (settingsDoc.exists) {
        const sData = settingsDoc.data();
        if (sData?.maintenanceMode || sData?.emergencyFreezes?.platform) {
          throw new MatchmakingError(
            'Platform is under maintenance. Cannot join games right now.',
            503,
            'MAINTENANCE'
          );
        }
        if (sData?.emergencyFreezes?.matches) {
          throw new MatchmakingError(
            'Matchmaking is currently frozen. Cannot join games.',
            503,
            'MATCHES_FROZEN'
          );
        }
      }

      if (!listingDoc.exists) {
        throw new MatchmakingError('Game not found', 404, 'LISTING_NOT_FOUND');
      }

      const listingData = listingDoc.data()!;
      const creatorId = String(listingData.creatorId || '');
      if (isRecordAmbiguousGameMode(listingData)) {
        throw new MatchmakingError(
          'This legacy listing requires administrator game-mode verification before players can join.',
          409,
          'AMBIGUOUS_GAME_MODE'
        );
      }
      const listingGameMode = listingData.gameMode as 'CLASSIC' | 'ONE_KILL';

      if (
        params.expectedGameMode !== undefined &&
        params.expectedGameMode !== null &&
        params.expectedGameMode !== listingGameMode
      ) {
        throw new MatchmakingError(
          `Game mode mismatch. This listing belongs to ${getGameModeLabel(listingGameMode)}.`,
          409,
          'GAME_MODE_MISMATCH'
        );
      }

      // Repeated join button click / idempotency by same user
      if (
        PAIRED_PUBLIC_GAME_STATUSES.includes(listingData.status) &&
        listingData.joinedBy === joinerId &&
        listingData.matchId
      ) {
        return {
          idempotent: true,
          matchId: listingData.matchId,
          gameMode: listingGameMode,
          entryAmount: Number(listingData.entryFee || 0),
          status: MATCH_STATUSES.ROOM_CODE_SUBMITTED,
          roomCodeReady: true,
          cancelledCreatorListings: 0,
          cancelledJoinerListings: 0,
          needsOverflowCleanup: false,
        };
      }

      if (creatorId === joinerId) {
        throw new MatchmakingError('You cannot join your own game.', 400, 'SELF_JOIN_FORBIDDEN');
      }

      if (!joinerDoc.exists) {
        throw new MatchmakingError('Joiner not found', 404, 'JOINER_NOT_FOUND');
      }

      const creatorRef = db.collection('users').doc(creatorId);
      const creatorLockRef = getUserMatchmakingLockRef(db, creatorId);
      const joinerActiveMatchId =
        joinerLockDoc && joinerLockDoc.exists ? joinerLockDoc.data()?.activeMatchId : null;

      // Wave 2 reads (creator user, creator lock, creator open listings, creator blocking matches, joiner active match doc)
      const [
        creatorDoc,
        creatorLockDoc,
        creatorOpenDocs,
        creatorMatchesA,
        creatorMatchesB,
        joinerLockActiveMatchDoc,
      ] = await Promise.all([
        transaction.get(creatorRef),
        creatorLockRef ? transaction.get(creatorLockRef) : Promise.resolve(null),
        getUserOpenListingsInTx(transaction, db, creatorId),
        transaction.get(
          db.collection('matches').where('playerA', '==', creatorId).where('status', 'in', BLOCKING_MATCH_STATUSES)
        ),
        transaction.get(
          db.collection('matches').where('playerB', '==', creatorId).where('status', 'in', BLOCKING_MATCH_STATUSES)
        ),
        joinerActiveMatchId
          ? transaction.get(db.collection('matches').doc(joinerActiveMatchId))
          : Promise.resolve(null),
      ]);

      const creatorActiveMatchId =
        creatorLockDoc && creatorLockDoc.exists ? creatorLockDoc.data()?.activeMatchId : null;

      // Gather other open listings for both users that will need cancellation inside the tx
      const otherCreatorListings = creatorOpenDocs.filter((d) => d.id !== gameId);
      const otherJoinerListings = joinerOpenDocs.filter((d) => d.id !== gameId);
      const allOtherListings = [...otherCreatorListings, ...otherJoinerListings];
      const inlineCancelListings = allOtherListings.slice(0, MAX_INLINE_CANCEL_LISTINGS);
      const overflowListings = allOtherListings.slice(MAX_INLINE_CANCEL_LISTINGS);

      // Wave 3 reads (creator active lock match doc + deterministic refund guards for inline cancelled listings)
      const [creatorLockActiveMatchDoc, ...refundDocs] = await Promise.all([
        creatorActiveMatchId
          ? transaction.get(db.collection('matches').doc(creatorActiveMatchId))
          : Promise.resolve(null),
        ...inlineCancelListings.map((d) =>
          transaction.get(db.collection('coinTransactions').doc(`TX_REFUND_${d.id}`))
        ),
      ]);

      // Enforce lock & availability checks strictly on current transaction reads
      const creatorBlocked = isUserBlockedByActiveMatch({
        lockDoc: creatorLockDoc,
        activeLockMatchDoc: creatorLockActiveMatchDoc,
        blockingMatchDocs: [...creatorMatchesA.docs, ...creatorMatchesB.docs],
        userId: creatorId,
        now,
      });

      const isExpired = Boolean(listingData.expiresAt) && Number(listingData.expiresAt) <= now;
      if (listingData.status === PUBLIC_LISTING_STATUSES.EXPIRED || isExpired) {
        throw new MatchmakingError(
          'This game listing has expired and is no longer available.',
          409,
          'LISTING_EXPIRED'
        );
      }

      if (
        creatorBlocked ||
        !OPEN_PUBLIC_GAME_STATUSES.includes(listingData.status) ||
        Boolean(listingData.joinedBy)
      ) {
        const isCancelledByMatch =
          listingData.cancelledReason === 'ENTERED_OTHER_MATCH' ||
          creatorBlocked ||
          PAIRED_PUBLIC_GAME_STATUSES.includes(listingData.status) ||
          listingData.status === PUBLIC_LISTING_STATUSES.CLEANUP_PENDING;

        throw new MatchmakingError(
          isCancelledByMatch
            ? CREATOR_ALREADY_MATCHED_MSG
            : 'Sorry, this game is no longer available. Please choose another game.',
          409,
          'LISTING_UNAVAILABLE',
          isCancelledByMatch ? { notifyRejectedUserId: joinerId, rejectedGameId: gameId } : undefined
        );
      }

      const joinerBlocked = isUserBlockedByActiveMatch({
        lockDoc: joinerLockDoc,
        activeLockMatchDoc: joinerLockActiveMatchDoc,
        blockingMatchDocs: [...joinerMatchesA.docs, ...joinerMatchesB.docs],
        userId: joinerId,
        now,
      });

      if (joinerBlocked) {
        throw new MatchmakingError(
          'You already have an active match in progress. Please finish it before joining another game.',
          409,
          'JOINER_LOCKED'
        );
      }

      if (!creatorDoc.exists) {
        throw new MatchmakingError('Creator not found', 404, 'CREATOR_NOT_FOUND');
      }

      const entryFee = Number(listingData.entryFee);
      const feeValidation = validateGameEntryAmount(entryFee);
      if (!feeValidation.valid) {
        throw new MatchmakingError('Invalid game entry fee.', 400, 'INVALID_ENTRY_FEE');
      }

      const creatorData = creatorDoc.data()!;
      const joinerData = joinerDoc.data()!;

      const creatorCoinsAlreadyLocked = listingData.coinsLocked === true;
      if (!creatorCoinsAlreadyLocked && !canAffordMatchEntry(creatorData.balance, entryFee)) {
        throw new MatchmakingError('Creator no longer has sufficient balance.', 400, 'CREATOR_FUNDS');
      }
      const joinerCurrentBalance = Number(joinerData.balance || 0);
      if (!canAffordMatchEntry(joinerCurrentBalance, entryFee)) {
        throw new MatchmakingError(
          joinerCurrentBalance < 0
            ? `Outstanding penalty debt of ${Math.abs(joinerCurrentBalance)} coins must be cleared before joining a paid match.`
            : `Insufficient balance. You need ${entryFee} coins to join.`,
          400,
          'INSUFFICIENT_BALANCE'
        );
      }

      // Check room code existence (cannot enter OPEN without manual code, but read safely)
      const secretData = secretDoc.exists ? secretDoc.data() : null;
      const creatorName =
        listingData.creatorName || creatorData.displayName || creatorData.phoneNumber || 'Creator';
      const joinerName = joinerData.displayName || joinerData.phoneNumber || 'Player';
      const matchId = `M_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

      const fallbackFeeConfig = getFeeConfigFromPlatformSettings(
        settingsDoc.exists ? settingsDoc.data() : undefined
      );
      const fallbackFee = calculateMatchFee(entryFee, 2, fallbackFeeConfig);

      const pairedFields = buildPairedMatchRoomFields({
        rawRoomCode: secretData?.roomCode ?? listingData.roomCode,
        creatorId,
        creatorName,
        joinerId,
        now,
        submittedAt: secretData?.createdAt || listingData.createdAt || now,
      });

      // Compute single atomic wallet updates for Creator and Joiner
      let creatorBal = Number(creatorData.balance || 0);
      let creatorLocked = Number(creatorData.lockedBalance || 0);
      if (!creatorCoinsAlreadyLocked) {
        const prevCBal = creatorBal;
        creatorBal -= entryFee;
        creatorLocked += entryFee;
        const lockTxId = `TX_MATCH_CREATOR_${matchId}_${creatorId}`;
        transaction.set(db.collection('coinTransactions').doc(lockTxId), {
          id: lockTxId,
          userId: creatorId,
          type: 'MATCH_JOIN_LOCK',
          amount: -entryFee,
          balanceBefore: prevCBal,
          balanceAfter: creatorBal,
          referenceId: gameId,
          matchId,
          gameMode: listingGameMode,
          description: `Entry coins locked for ${getGameModeLabel(listingGameMode)} Match ${matchId}`,
          createdAt: now,
          status: 'COMPLETED',
        });
      }

      let joinerBal = Number(joinerData.balance || 0);
      let joinerLocked = Number(joinerData.lockedBalance || 0);
      const joinerPrevBal = joinerBal;
      joinerBal -= entryFee;
      joinerLocked += entryFee;

      // ALL WRITES BELOW THIS LINE
      const joinTxId = `TX_MATCH_JOIN_${matchId}_${joinerId}`;
      transaction.set(db.collection('coinTransactions').doc(joinTxId), {
        id: joinTxId,
        userId: joinerId,
        type: 'MATCH_JOIN_LOCK',
        amount: -entryFee,
        balanceBefore: joinerPrevBal,
        balanceAfter: joinerBal,
        referenceId: gameId,
        matchId,
        gameMode: listingGameMode,
        description: `Entry fee locked for ${getGameModeLabel(listingGameMode)} Listing ${gameId} (${matchId})`,
        createdAt: now,
        status: 'COMPLETED',
      });

      let cancelledCreatorListings = 0;
      let cancelledJoinerListings = 0;

      inlineCancelListings.forEach((otherDoc, idx) => {
        const otherData = otherDoc.data();
        const otherFee = Number(otherData.entryFee || 0);
        const refundDoc = refundDocs[idx];
        const isCreatorOther = otherData.creatorId === creatorId;
        const shouldRefund =
          otherData.coinsLocked !== false && otherFee > 0 && (!refundDoc || !refundDoc.exists);

        if (isCreatorOther) {
          cancelledCreatorListings += 1;
          if (shouldRefund) {
            const creditCalc = applyWalletCredit(creatorBal, otherFee);
            creatorBal = creditCalc.balanceAfter;
            creatorLocked = Math.max(0, creatorLocked - otherFee);
            transaction.set(db.collection('coinTransactions').doc(`TX_REFUND_${otherDoc.id}`), {
              id: `TX_REFUND_${otherDoc.id}`,
              userId: creatorId,
              type: 'GAME_AUTO_CANCEL_REFUND',
              amount: otherFee,
              balanceBefore: creditCalc.balanceBefore,
              balanceAfter: creditCalc.balanceAfter,
              debtBefore: creditCalc.debtBefore,
              debtAfter: creditCalc.debtAfter,
              debtRecovered: creditCalc.debtRecovered,
              netCreditedToAvailable: creditCalc.netCreditedToAvailable,
              referenceId: otherDoc.id,
              matchId,
              gameMode: getVerifiedGameMode(otherData.gameMode),
              description: `Refund: Listing ${otherDoc.id} cancelled upon entering Match ${matchId}`,
              createdAt: now,
              status: 'COMPLETED',
            });
          }
        } else {
          cancelledJoinerListings += 1;
          if (shouldRefund) {
            const creditCalc = applyWalletCredit(joinerBal, otherFee);
            joinerBal = creditCalc.balanceAfter;
            joinerLocked = Math.max(0, joinerLocked - otherFee);
            transaction.set(db.collection('coinTransactions').doc(`TX_REFUND_${otherDoc.id}`), {
              id: `TX_REFUND_${otherDoc.id}`,
              userId: joinerId,
              type: 'GAME_AUTO_CANCEL_REFUND',
              amount: otherFee,
              balanceBefore: creditCalc.balanceBefore,
              balanceAfter: creditCalc.balanceAfter,
              debtBefore: creditCalc.debtBefore,
              debtAfter: creditCalc.debtAfter,
              debtRecovered: creditCalc.debtRecovered,
              netCreditedToAvailable: creditCalc.netCreditedToAvailable,
              referenceId: otherDoc.id,
              matchId,
              gameMode: getVerifiedGameMode(otherData.gameMode),
              description: `Refund: Listing ${otherDoc.id} cancelled upon entering Match ${matchId}`,
              createdAt: now,
              status: 'COMPLETED',
            });
          }
        }

        transaction.update(otherDoc.ref, {
          status: PUBLIC_LISTING_STATUSES.CANCELLED,
          cancelledReason: 'ENTERED_OTHER_MATCH',
          cancelledAtMatchId: matchId,
          coinsLocked: false,
          coinsReleased: true,
          cancelledAt: now,
          updatedAt: now,
        });
        transaction.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(otherDoc.id));
      });

      // Persist single consolidated user balance + lockedBalance updates
      if (!creatorCoinsAlreadyLocked || cancelledCreatorListings > 0) {
        transaction.update(creatorRef, {
          balance: creatorBal,
          lockedBalance: creatorLocked,
        });
      }
      transaction.update(joinerRef, {
        balance: joinerBal,
        lockedBalance: joinerLocked,
      });

      // Atomically acquire per-user matchmaking locks
      if (creatorLockRef) {
        transaction.set(creatorLockRef, {
          userId: creatorId,
          activeListingId: gameId,
          activeMatchId: matchId,
          lockStatus: MATCHMAKING_LOCK_STATUSES.MATCHED,
          lockedAt: now,
          updatedAt: now,
        });
      }
      if (joinerLockRef) {
        transaction.set(joinerLockRef, {
          userId: joinerId,
          activeListingId: gameId,
          activeMatchId: matchId,
          lockStatus: MATCHMAKING_LOCK_STATUSES.MATCHED,
          lockedAt: now,
          updatedAt: now,
        });
      }

      // Create the single permanent Match document
      const matchRef = db.collection('matches').doc(matchId);
      const newMatchDoc = {
        matchId,
        publicGameId: gameId,
        gameMode: listingGameMode,
        gameModeVerified: true,
        gameModeStatus: 'VERIFIED',
        gameModeNeedsAdminReview: false,
        playerA: creatorId,
        playerAName: creatorName,
        playerAAvatar: sanitizePublicAvatarUrl(
          creatorData.photoURL || creatorData.avatarUrl || listingData.creatorAvatar
        ),
        playerB: joinerId,
        playerBName: joinerName,
        playerBAvatar: sanitizePublicAvatarUrl(
          joinerData.photoURL || joinerData.avatarUrl
        ),
        entryAmount: entryFee,
        poolAmount: listingData.potentialTotalStack ?? fallbackFee.totalStack,
        winnerPrize: listingData.potentialWinnerPrize ?? fallbackFee.winnerPrize,
        platformFee: listingData.potentialPlatformFee ?? fallbackFee.totalPlatformFee,
        feeRate: listingData.feeRate ?? fallbackFee.feeRate,
        feePercent: listingData.feePercent ?? fallbackFee.feePercent,
        feePerPlayer: listingData.feePerPlayer ?? fallbackFee.feePerPlayer,
        feeRuleVersion: listingData.feeRuleVersion ?? fallbackFee.feeRuleVersion,
        resultStatus: 'PENDING',
        roomCodeWarningConfirmedByCreator: Boolean(listingData.roomCodeWarningConfirmed),
        roomCodeWarningConfirmedByJoiner: listingGameMode === GAME_MODES.ONE_KILL ? Boolean(params.roomCodeWarningConfirmed) : false,
        ...pairedFields,
        matchedAt: now,
        matchReadyAt: now,
        createdAt: now,
        updatedAt: now,
      };
      transaction.set(matchRef, newMatchDoc);
      syncLiveMatchInTransaction(db, transaction, matchId, newMatchDoc, { now });

      // Delete consumed listing secret so roomCode resides strictly on matches/{matchId}
      if (secretDoc.exists) {
        transaction.delete(secretRef);
      }

      // Mark target listing MATCHED
      transaction.update(listingRef, {
        status: PUBLIC_LISTING_STATUSES.MATCHED,
        joinedBy: joinerId,
        joinedByName: joinerName,
        joinedAt: now,
        matchedAt: now,
        matchId,
        updatedAt: now,
      });

      // Enqueue overflow cleanup job if users had more than MAX_INLINE_CANCEL_LISTINGS open listings
      const needsOverflowCleanup = overflowListings.length > 0;
      if (needsOverflowCleanup) {
        for (const extraDoc of overflowListings.slice(0, 120)) {
          transaction.update(extraDoc.ref, {
            status: PUBLIC_LISTING_STATUSES.CLEANUP_PENDING,
            cancelledReason: 'ENTERED_OTHER_MATCH',
            cancelledAtMatchId: matchId,
            updatedAt: now,
          });
        }
        transaction.set(db.collection(MATCHMAKING_CLEANUPS_COLLECTION).doc(matchId), {
          matchId,
          userIds: [creatorId, joinerId],
          excludeListingId: gameId,
          status: 'PENDING',
          createdAt: now,
          updatedAt: now,
        });
      }

      // Trusted match & cleanup notifications
      for (const uid of [creatorId, joinerId]) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: uid,
            recipientRole: 'USER',
            type: 'MATCH_CONFIRMED',
            title:
              listingGameMode === GAME_MODES.ONE_KILL
                ? '🔥 1 Kill Match Confirmed!'
                : '🎮 Match Confirmed!',
            message:
              listingGameMode === GAME_MODES.ONE_KILL
                ? 'You have successfully matched in 1 Goti / 1 Kill Ludo. Remember to verify the 1 Kill room code before playing!'
                : 'You have successfully matched with another player.',
            matchId,
            metadata: { publicGameId: gameId, entryAmount: entryFee, gameMode: listingGameMode },
          },
          now
        );
      }

      if (cancelledCreatorListings > 0 || overflowListings.some((d) => d.data().creatorId === creatorId)) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: creatorId,
            recipientRole: 'USER',
            type: 'LISTING_AUTO_CANCELLED',
            title: 'Other Listings Cancelled',
            message: 'Your other public listings have been cancelled because you entered a match.',
            matchId,
            metadata: { cancelledCount: cancelledCreatorListings },
          },
          now
        );
      }

      if (cancelledJoinerListings > 0 || overflowListings.some((d) => d.data().creatorId === joinerId)) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: joinerId,
            recipientRole: 'USER',
            type: 'LISTING_AUTO_CANCELLED',
            title: 'Other Listings Cancelled',
            message: 'Your other public listings have been cancelled because you entered a match.',
            matchId,
            metadata: { cancelledCount: cancelledJoinerListings },
          },
          now
        );
      }

      return {
        idempotent: false,
        matchId,
        gameMode: listingGameMode,
        entryAmount: entryFee,
        status: pairedFields.status,
        roomCodeReady: Boolean(pairedFields.roomCode),
        cancelledCreatorListings,
        cancelledJoinerListings,
        needsOverflowCleanup,
      };
    });
  } catch (err: any) {
    if (err instanceof MatchmakingError && err.notifyRejectedUserId) {
      const ref = db.collection('notifications').doc();
      await ref
        .set({
          id: ref.id,
          userId: err.notifyRejectedUserId,
          recipientRole: 'USER',
          type: 'JOIN_REJECTED',
          title: 'Game No Longer Available',
          message:
            'This game is no longer available. The creator has already matched with another player.',
          matchId: null,
          metadata: { publicGameId: err.rejectedGameId || gameId },
          read: false,
          createdAt: now,
        })
        .catch(() => {});
    }
    throw err;
  }

  if (txResult.needsOverflowCleanup) {
    await processPendingCleanupJob(db, txResult.matchId, now).catch((err) => {
      console.error('[Matchmaking] Immediate overflow cleanup warning:', err);
    });
  }

  return txResult;
}

/**
 * 3. Cancel an open/waiting listing manually before an opponent joins, releasing reserved coins safely.
 */
export async function cancelPublicGameListing(
  db: FirebaseFirestore.Firestore,
  params: {
    gameId: string;
    userId: string;
    expectedGameMode?: unknown;
    reason?: string;
    now?: number;
  }
) {
  const { gameId, userId, reason = 'USER_CANCELLED' } = params;
  const now = params.now ?? Date.now();

  if (
    params.expectedGameMode !== undefined &&
    params.expectedGameMode !== null &&
    !isValidGameMode(params.expectedGameMode)
  ) {
    throw new MatchmakingError('Invalid game mode specified.', 400, 'INVALID_GAME_MODE');
  }

  if (!gameId) {
    throw new MatchmakingError('Missing gameId', 400, 'MISSING_GAME_ID');
  }

  return await db.runTransaction(async (transaction) => {
    const gameRef = db.collection('publicGames').doc(gameId);
    const refundTxRef = db.collection('coinTransactions').doc(`TX_REFUND_${gameId}`);
    const userRef = db.collection('users').doc(userId);

    const [gameDoc, refundTxDoc, userDoc] = await Promise.all([
      transaction.get(gameRef),
      transaction.get(refundTxRef),
      transaction.get(userRef),
    ]);

    if (!gameDoc.exists) {
      throw new MatchmakingError('Game not found', 404, 'LISTING_NOT_FOUND');
    }

    const gameData = gameDoc.data()!;
    if (gameData.creatorId !== userId) {
      throw new MatchmakingError('You can only cancel your own games', 403, 'FORBIDDEN');
    }

    const verifiedMode = getVerifiedGameMode(gameData.gameMode);
    if (
      params.expectedGameMode !== undefined &&
      params.expectedGameMode !== null &&
      verifiedMode !== params.expectedGameMode
    ) {
      throw new MatchmakingError(
        `Game mode mismatch. This listing belongs to ${verifiedMode ? getGameModeLabel(verifiedMode) : 'an unverified legacy mode'}.`,
        409,
        'GAME_MODE_MISMATCH'
      );
    }

    // Idempotent if already cancelled cleanly
    if (gameData.status === PUBLIC_LISTING_STATUSES.CANCELLED && gameData.coinsLocked === false) {
      return {
        alreadyCancelled: true,
        refundedAmount: 0,
        newBalance: userDoc.exists ? Number(userDoc.data()?.balance || 0) : 0,
      };
    }

    const cancellableStates = [...OPEN_PUBLIC_GAME_STATUSES, PUBLIC_LISTING_STATUSES.CLEANUP_PENDING];
    if (!cancellableStates.includes(gameData.status)) {
      throw new MatchmakingError(
        `Cannot cancel game in status: ${gameData.status}`,
        409,
        'CANNOT_CANCEL_MATCHED'
      );
    }

    const entryFee = Number(gameData.entryFee || 0);
    const shouldRefund = gameData.coinsLocked !== false && entryFee > 0 && !refundTxDoc.exists;
    let newBalance = userDoc.exists ? Number(userDoc.data()?.balance || 0) : 0;
    let refundedAmount = 0;

    if (shouldRefund && userDoc.exists) {
      const userData = userDoc.data()!;
      const creditCalc = applyWalletCredit(userData.balance, entryFee);
      newBalance = creditCalc.balanceAfter;
      const newLockedBalance = Math.max(0, Number(userData.lockedBalance || 0) - entryFee);
      refundedAmount = entryFee;

      transaction.update(userRef, {
        balance: creditCalc.balanceAfter,
        lockedBalance: newLockedBalance,
      });

      transaction.set(refundTxRef, {
        id: refundTxRef.id,
        userId,
        type: 'GAME_CANCEL_REFUND',
        amount: entryFee,
        balanceBefore: creditCalc.balanceBefore,
        balanceAfter: creditCalc.balanceAfter,
        debtBefore: creditCalc.debtBefore,
        debtAfter: creditCalc.debtAfter,
        debtRecovered: creditCalc.debtRecovered,
        netCreditedToAvailable: creditCalc.netCreditedToAvailable,
        referenceId: gameId,
        gameMode: normalizeGameMode(gameData.gameMode),
        description:
          creditCalc.debtRecovered > 0
            ? `Refund: Public Game ${gameId} cancelled (Debt recovered: 🪙${creditCalc.debtRecovered})`
            : `Refund: Public Game ${gameId} cancelled`,
        createdAt: now,
        status: 'COMPLETED',
      });
    }

    transaction.update(gameRef, {
      status: PUBLIC_LISTING_STATUSES.CANCELLED,
      cancelledReason: reason,
      coinsLocked: false,
      coinsReleased: true,
      cancelledAt: now,
      updatedAt: now,
    });
    transaction.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(gameId));

    return {
      alreadyCancelled: false,
      refundedAmount,
      newBalance,
    };
  });
}

/**
 * 4. Expire a stale open listing whose expiresAt has passed, refunding coins once & notifying creator.
 */
export async function expirePublicGameListing(
  db: FirebaseFirestore.Firestore,
  params: {
    gameId: string;
    callerId?: string | null;
    expectedGameMode?: unknown;
    now?: number;
  }
) {
  const { gameId, callerId } = params;
  const now = params.now ?? Date.now();

  if (
    params.expectedGameMode !== undefined &&
    params.expectedGameMode !== null &&
    !isValidGameMode(params.expectedGameMode)
  ) {
    throw new MatchmakingError('Invalid game mode specified.', 400, 'INVALID_GAME_MODE');
  }

  if (!gameId) {
    throw new MatchmakingError('Missing gameId', 400, 'MISSING_GAME_ID');
  }

  return await db.runTransaction(async (transaction) => {
    const gameRef = db.collection('publicGames').doc(gameId);
    const refundTxRef = db.collection('coinTransactions').doc(`TX_REFUND_${gameId}`);
    const gameDoc = await transaction.get(gameRef);

    if (!gameDoc.exists) {
      return { expired: false, reason: 'NOT_FOUND', refundedAmount: 0 };
    }

    const gameData = gameDoc.data()!;
    if (callerId && gameData.creatorId !== callerId) {
      throw new MatchmakingError(
        'You can only expire your own open listings.',
        403,
        'FORBIDDEN'
      );
    }

    const verifiedMode = getVerifiedGameMode(gameData.gameMode);
    if (
      params.expectedGameMode !== undefined &&
      params.expectedGameMode !== null &&
      verifiedMode !== params.expectedGameMode
    ) {
      throw new MatchmakingError('Game mode mismatch for listing expiration.', 409, 'GAME_MODE_MISMATCH');
    }

    if (!OPEN_PUBLIC_GAME_STATUSES.includes(gameData.status)) {
      return {
        expired: false,
        alreadyProcessed: true,
        status: gameData.status,
        refundedAmount: 0,
      };
    }

    if (!gameData.expiresAt || Number(gameData.expiresAt) > now) {
      return {
        expired: false,
        stillActive: true,
        expiresAt: gameData.expiresAt,
        refundedAmount: 0,
      };
    }

    const userRef = db.collection('users').doc(gameData.creatorId);
    const [refundTxDoc, userDoc] = await Promise.all([
      transaction.get(refundTxRef),
      transaction.get(userRef),
    ]);

    const entryFee = Number(gameData.entryFee || 0);
    const shouldRefund =
      gameData.coinsLocked !== false && entryFee > 0 && !refundTxDoc.exists;
    let refundedAmount = 0;

    if (shouldRefund && userDoc.exists) {
      const userData = userDoc.data()!;
      const creditCalc = applyWalletCredit(userData.balance, entryFee);
      const newLockedBalance = Math.max(0, Number(userData.lockedBalance || 0) - entryFee);
      refundedAmount = entryFee;

      transaction.update(userRef, {
        balance: creditCalc.balanceAfter,
        lockedBalance: newLockedBalance,
      });

      transaction.set(refundTxRef, {
        id: refundTxRef.id,
        userId: gameData.creatorId,
        type: 'GAME_EXPIRED_REFUND',
        amount: entryFee,
        balanceBefore: creditCalc.balanceBefore,
        balanceAfter: creditCalc.balanceAfter,
        debtBefore: creditCalc.debtBefore,
        debtAfter: creditCalc.debtAfter,
        debtRecovered: creditCalc.debtRecovered,
        netCreditedToAvailable: creditCalc.netCreditedToAvailable,
        referenceId: gameId,
        gameMode: getVerifiedGameMode(gameData.gameMode),
        description:
          creditCalc.debtRecovered > 0
            ? `Refund: Expired Public Game ${gameId} (Debt recovered: 🪙${creditCalc.debtRecovered})`
            : `Refund: Expired Public Game ${gameId}`,
        createdAt: now,
        status: 'COMPLETED',
      });
    }

    transaction.update(gameRef, {
      status: PUBLIC_LISTING_STATUSES.EXPIRED,
      coinsLocked: false,
      coinsReleased: true,
      expiredAt: now,
      updatedAt: now,
    });
    transaction.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(gameId));

    writeNotificationInTransaction(
      transaction,
      db,
      {
        userId: gameData.creatorId,
        recipientRole: 'USER',
        type: 'LISTING_EXPIRED',
        title: 'Listing Expired',
        message: 'Your public game listing has expired.',
        metadata: {
          listingId: gameId,
          entryFee,
          gameMode: getVerifiedGameMode(gameData.gameMode),
        },
      },
      now
    );

    return { expired: true, refundedAmount };
  });
}

/**
 * 5. Idempotent cleanup job for overflow CLEANUP_PENDING or stale OPEN listings belonging
 * to matched participants (invoked automatically after large joins & by Cloud Functions).
 */
export async function processPendingCleanupJob(
  db: FirebaseFirestore.Firestore,
  matchId: string,
  now: number = Date.now()
): Promise<{ cleanedCount: number; completed: boolean }> {
  const jobRef = db.collection(MATCHMAKING_CLEANUPS_COLLECTION).doc(matchId);
  const jobSnap = await jobRef.get();
  if (!jobSnap.exists) {
    return { cleanedCount: 0, completed: true };
  }

  const jobData = jobSnap.data()!;
  if (jobData.status === 'COMPLETED') {
    return { cleanedCount: 0, completed: true };
  }

  const userIds: string[] = Array.isArray(jobData.userIds) ? jobData.userIds : [];
  const excludeListingId: string | undefined = jobData.excludeListingId;
  let totalCleaned = 0;

  for (const uid of userIds) {
    let hasMore = true;
    while (hasMore) {
      const processedBatch = await db.runTransaction(async (transaction) => {
        const snap = await transaction.get(
          db
            .collection('publicGames')
            .where('creatorId', '==', uid)
            .where('status', 'in', [
              ...OPEN_PUBLIC_GAME_STATUSES,
              PUBLIC_LISTING_STATUSES.CLEANUP_PENDING,
            ])
            .limit(40)
        );

        const targets = snap.docs.filter((d) => d.id !== excludeListingId);
        if (targets.length === 0) {
          return 0;
        }

        const userRef = db.collection('users').doc(uid);
        const [userDoc, ...refundDocs] = await Promise.all([
          transaction.get(userRef),
          ...targets.map((d) =>
            transaction.get(db.collection('coinTransactions').doc(`TX_REFUND_${d.id}`))
          ),
        ]);

        let runningBalance = userDoc.exists ? Number(userDoc.data()?.balance || 0) : 0;
        let runningLocked = userDoc.exists ? Number(userDoc.data()?.lockedBalance || 0) : 0;
        let refundedAny = false;

        targets.forEach((doc, idx) => {
          const d = doc.data();
          const fee = Number(d.entryFee || 0);
          const refundDoc = refundDocs[idx];

          if (d.coinsLocked !== false && fee > 0 && (!refundDoc || !refundDoc.exists) && userDoc.exists) {
            const creditCalc = applyWalletCredit(runningBalance, fee);
            runningBalance = creditCalc.balanceAfter;
            runningLocked = Math.max(0, runningLocked - fee);
            refundedAny = true;
            transaction.set(db.collection('coinTransactions').doc(`TX_REFUND_${doc.id}`), {
              id: `TX_REFUND_${doc.id}`,
              userId: uid,
              type: 'GAME_AUTO_CANCEL_REFUND',
              amount: fee,
              balanceBefore: creditCalc.balanceBefore,
              balanceAfter: creditCalc.balanceAfter,
              debtBefore: creditCalc.debtBefore,
              debtAfter: creditCalc.debtAfter,
              debtRecovered: creditCalc.debtRecovered,
              netCreditedToAvailable: creditCalc.netCreditedToAvailable,
              referenceId: doc.id,
              matchId,
              gameMode: getVerifiedGameMode(d.gameMode),
              description: `Refund: Listing ${doc.id} cancelled upon entering Match ${matchId}`,
              createdAt: now,
              status: 'COMPLETED',
            });
          }

          transaction.update(doc.ref, {
            status: PUBLIC_LISTING_STATUSES.CANCELLED,
            cancelledReason: 'ENTERED_OTHER_MATCH',
            cancelledAtMatchId: matchId,
            coinsLocked: false,
            coinsReleased: true,
            cancelledAt: d.cancelledAt || now,
            updatedAt: now,
          });
          transaction.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(doc.id));
        });

        if (refundedAny && userDoc.exists) {
          transaction.update(userRef, {
            balance: runningBalance,
            lockedBalance: runningLocked,
          });
        }

        return targets.length;
      });

      totalCleaned += processedBatch;
      hasMore = processedBatch >= 39;
    }
  }

  await jobRef.update({
    status: 'COMPLETED',
    cleanedCount: totalCleaned,
    completedAt: now,
    updatedAt: now,
  });

  return { cleanedCount: totalCleaned, completed: true };
}

/**
 * 6. Creator-only pre-match room code lookup (strictly forbids non-creators before matchmaking).
 */
export async function getCreatorListingRoomCode(
  db: FirebaseFirestore.Firestore,
  params: { gameId: string; userId: string; expectedGameMode?: unknown }
): Promise<{ gameId: string; gameMode: string | null; roomCode: string | null }> {
  const { gameId, userId } = params;
  if (
    params.expectedGameMode !== undefined &&
    params.expectedGameMode !== null &&
    !isValidGameMode(params.expectedGameMode)
  ) {
    throw new MatchmakingError('Invalid game mode specified.', 400, 'INVALID_GAME_MODE');
  }
  const gameDoc = await db.collection('publicGames').doc(gameId).get();
  if (!gameDoc.exists) {
    throw new MatchmakingError('Game not found', 404, 'LISTING_NOT_FOUND');
  }

  const gameData = gameDoc.data()!;
  if (gameData.creatorId !== userId) {
    throw new MatchmakingError(
      'Only the listing creator may access the room code before matchmaking.',
      403,
      'FORBIDDEN'
    );
  }

  const verifiedMode = getVerifiedGameMode(gameData.gameMode);
  if (
    params.expectedGameMode !== undefined &&
    params.expectedGameMode !== null &&
    verifiedMode !== params.expectedGameMode
  ) {
    throw new MatchmakingError(
      'Game mode mismatch when reading listing room code.',
      409,
      'GAME_MODE_MISMATCH'
    );
  }

  const secretDoc = await db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(gameId).get();
  if (secretDoc.exists) {
    return { gameId, gameMode: verifiedMode, roomCode: secretDoc.data()?.roomCode || null };
  }

  if (gameData.matchId) {
    const matchDoc = await db.collection('matches').doc(gameData.matchId).get();
    if (matchDoc.exists) {
      return { gameId, gameMode: verifiedMode, roomCode: matchDoc.data()?.roomCode || null };
    }
  }

  return { gameId, gameMode: verifiedMode, roomCode: null };
}

/**
 * 7. Atomically cancels a paired match when the creator fails to upload a room code within 4 minutes.
 * Refunds both players idempotently, cancels linked publicGames listing, unlocks both matchmaking locks,
 * and sends timeout notifications to both players.
 */
export async function expireRoomCodeTimeoutMatch(
  db: FirebaseFirestore.Firestore,
  params: {
    matchId: string;
    callerId?: string;
    expectedGameMode?: unknown;
    now?: number;
  }
) {
  const now = params.now ?? Date.now();
  const { matchId } = params;

  if (!matchId || typeof matchId !== 'string') {
    throw new MatchmakingError('Missing matchId', 400, 'MISSING_MATCH_ID');
  }
  if (
    params.expectedGameMode !== undefined &&
    params.expectedGameMode !== null &&
    !isValidGameMode(params.expectedGameMode)
  ) {
    throw new MatchmakingError('Invalid game mode specified.', 400, 'INVALID_GAME_MODE');
  }

  return await db.runTransaction(async (transaction) => {
    const matchRef = db.collection('matches').doc(matchId);
    const callerRef = params.callerId ? db.collection('users').doc(params.callerId) : null;

    const [matchDoc, callerDoc] = await Promise.all([
      transaction.get(matchRef),
      callerRef ? transaction.get(callerRef) : Promise.resolve(null),
    ]);

    if (!matchDoc.exists) {
      throw new MatchmakingError('Match not found', 404, 'MATCH_NOT_FOUND');
    }

    const matchData = matchDoc.data()!;
    if (params.expectedGameMode !== undefined && params.expectedGameMode !== null) {
      if (isRecordAmbiguousGameMode(matchData)) {
        throw new MatchmakingError(
          'Legacy match requires admin game-mode verification.',
          409,
          'AMBIGUOUS_GAME_MODE'
        );
      }
      if (matchData.gameMode !== params.expectedGameMode) {
        throw new MatchmakingError(
          'Game mode mismatch for this match.',
          409,
          'GAME_MODE_MISMATCH'
        );
      }
    }

    const callerRole = callerDoc && callerDoc.exists ? callerDoc.data()?.role : undefined;
    const isAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';
    const isParticipant =
      Boolean(params.callerId) &&
      (matchData.playerA === params.callerId || matchData.playerB === params.callerId);
    if (params.callerId && !isParticipant && !isAdmin) {
      throw new MatchmakingError('Unauthorized to expire this match', 403, 'FORBIDDEN');
    }

    if (matchData.status === MATCH_STATUSES.CANCELLED) {
      return {
        success: true,
        alreadyCancelled: true,
        matchId,
        status: MATCH_STATUSES.CANCELLED,
        refundedAmount: 0,
      };
    }

    if (
      Boolean(matchData.roomCode) ||
      (matchData.status !== MATCH_STATUSES.WAITING_FOR_ROOM_CODE &&
        matchData.status !== MATCH_STATUSES.MATCH_READY) ||
      matchData.settled === true ||
      FINALIZED_MATCH_STATUSES.includes(matchData.status)
    ) {
      return {
        success: false,
        alreadySubmittedOrProgressed: true,
        matchId,
        status: matchData.status,
        roomCode: matchData.roomCode || null,
      };
    }

    const deadlineAt = getRoomCodeDeadlineAt(matchData);
    if (!deadlineAt || now < deadlineAt) {
      throw new MatchmakingError(
        'The 4-minute room code upload timer has not expired yet.',
        409,
        'TIMER_NOT_EXPIRED'
      );
    }

    const playerAId = matchData.playerA ? String(matchData.playerA) : '';
    const playerBId = matchData.playerB ? String(matchData.playerB) : '';
    const isMock = (id?: string) => !id || id.startsWith('MOCK_');

    const playerARef = playerAId && !isMock(playerAId) ? db.collection('users').doc(playerAId) : null;
    const playerBRef = playerBId && !isMock(playerBId) ? db.collection('users').doc(playerBId) : null;
    const lockARef = playerARef ? getUserMatchmakingLockRef(db, playerAId) : null;
    const lockBRef = playerBRef ? getUserMatchmakingLockRef(db, playerBId) : null;
    const publicGameRef = matchData.publicGameId
      ? db.collection('publicGames').doc(String(matchData.publicGameId))
      : null;

    const refundTxARef = playerARef
      ? db.collection('coinTransactions').doc(`TX_ROOM_TIMEOUT_REFUND_${matchId}_${playerAId}`)
      : null;
    const refundTxBRef = playerBRef
      ? db.collection('coinTransactions').doc(`TX_ROOM_TIMEOUT_REFUND_${matchId}_${playerBId}`)
      : null;

    // ALL READS BEFORE ANY WRITE
    const [playerADoc, playerBDoc, lockADoc, lockBDoc, publicGameDoc, refundTxADoc, refundTxBDoc] =
      await Promise.all([
        playerARef ? transaction.get(playerARef) : Promise.resolve(null),
        playerBRef ? transaction.get(playerBRef) : Promise.resolve(null),
        lockARef ? transaction.get(lockARef) : Promise.resolve(null),
        lockBRef ? transaction.get(lockBRef) : Promise.resolve(null),
        publicGameRef ? transaction.get(publicGameRef) : Promise.resolve(null),
        refundTxARef ? transaction.get(refundTxARef) : Promise.resolve(null),
        refundTxBRef ? transaction.get(refundTxBRef) : Promise.resolve(null),
      ]);

    const entryAmount = Number(matchData.entryAmount || 0);
    const verifiedMode = getVerifiedGameMode(matchData.gameMode);

    for (const [uid, uRef, uDoc, refundRef, refundDoc] of [
      [playerAId, playerARef, playerADoc, refundTxARef, refundTxADoc],
      [playerBId, playerBRef, playerBDoc, refundTxBRef, refundTxBDoc],
    ] as const) {
      if (!uid || !uRef || !uDoc || !uDoc.exists) continue;
      if (entryAmount > 0 && refundRef && (!refundDoc || !refundDoc.exists)) {
        const uData = uDoc.data()!;
        const creditCalc = applyWalletCredit(uData.balance, entryAmount);
        const newLocked = Math.max(0, Number(uData.lockedBalance || 0) - entryAmount);

        transaction.update(uRef, {
          balance: creditCalc.balanceAfter,
          lockedBalance: newLocked,
        });

        const baseDesc = `Match Cancelled: Room code not uploaded within 4 minutes (${matchId})`;
        transaction.set(refundRef, {
          id: refundRef.id,
          userId: uid,
          type: 'MATCH_REFUND',
          amount: entryAmount,
          balanceBefore: creditCalc.balanceBefore,
          balanceAfter: creditCalc.balanceAfter,
          debtBefore: creditCalc.debtBefore,
          debtAfter: creditCalc.debtAfter,
          debtRecovered: creditCalc.debtRecovered,
          netCreditedToAvailable: creditCalc.netCreditedToAvailable,
          referenceId: matchId,
          matchId,
          gameMode: verifiedMode,
          description:
            creditCalc.debtRecovered > 0
              ? `${baseDesc} (Debt recovered: 🪙${creditCalc.debtRecovered})`
              : baseDesc,
          createdAt: now,
          status: 'COMPLETED',
        });
      }
    }

    const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];
    transaction.update(matchRef, {
      status: MATCH_STATUSES.CANCELLED,
      cancelledReason: 'ROOM_CODE_TIMEOUT',
      cancelReason: 'ROOM_CODE_TIMEOUT',
      settlement: 'REFUNDED',
      settled: true,
      cancelledAt: now,
      settledAt: now,
      cancelledBy: 'SYSTEM_ROOM_CODE_TIMEOUT',
      disputeNotes:
        'Match automatically cancelled because the room code was not uploaded within 4 minutes. Entry coins refunded.',
      statusHistory: [
        ...prevHistory,
        {
          status: MATCH_STATUSES.CANCELLED,
          changedBy: 'SYSTEM_ROOM_CODE_TIMEOUT',
          reason: 'ROOM_CODE_TIMEOUT',
          timestamp: now,
        },
      ],
      updatedAt: now,
    });
    syncLiveMatchInTransaction(
      db,
      transaction,
      matchId,
      { ...matchData, status: MATCH_STATUSES.CANCELLED, settled: true, updatedAt: now },
      { now }
    );

    if (publicGameRef && publicGameDoc && publicGameDoc.exists) {
      transaction.update(publicGameRef, {
        status: PUBLIC_LISTING_STATUSES.CANCELLED,
        cancelledReason: 'ROOM_CODE_TIMEOUT',
        settled: true,
        coinsLocked: false,
        coinsReleased: true,
        cancelledAt: now,
        updatedAt: now,
      });
    }

    if (playerARef) {
      releaseUserMatchmakingLockInTx(transaction, db, {
        userId: playerAId,
        lockDoc: lockADoc,
        matchId,
        now,
      });
    }
    if (playerBRef) {
      releaseUserMatchmakingLockInTx(transaction, db, {
        userId: playerBId,
        lockDoc: lockBDoc,
        matchId,
        now,
      });
    }

    if (playerARef) {
      writeNotificationInTransaction(
        transaction,
        db,
        {
          userId: playerAId,
          recipientRole: 'USER',
          type: 'MATCH_CANCELLED',
          title: '⏱️ Match Cancelled (4-Min Room Code Timeout)',
          message: `You did not submit the room code within 4 minutes after your opponent joined. The match was automatically cancelled and 🪙 ${entryAmount} was refunded.`,
          matchId,
          metadata: { gameMode: verifiedMode, reason: 'ROOM_CODE_TIMEOUT' },
        },
        now
      );
    }

    if (playerBRef) {
      writeNotificationInTransaction(
        transaction,
        db,
        {
          userId: playerBId,
          recipientRole: 'USER',
          type: 'MATCH_CANCELLED',
          title: '⏱️ Match Cancelled (4-Min Room Code Timeout)',
          message: `The match creator did not upload a room code within 4 minutes. The match was automatically cancelled and 🪙 ${entryAmount} was refunded.`,
          matchId,
          metadata: { gameMode: verifiedMode, reason: 'ROOM_CODE_TIMEOUT' },
        },
        now
      );
    }

    return {
      success: true,
      matchId,
      status: MATCH_STATUSES.CANCELLED,
      cancelledReason: 'ROOM_CODE_TIMEOUT',
      refundedAmount: entryAmount,
    };
  });
}
