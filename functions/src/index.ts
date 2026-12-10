import * as crypto from 'crypto';
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();

export const EVIDENCE_WINDOW_MINUTES = 7;
export const EVIDENCE_WINDOW_MS = EVIDENCE_WINDOW_MINUTES * 60 * 1000;

export const MATCH_STATUSES = {
  WAITING_FOR_PLAYER: 'WAITING_FOR_PLAYER',
  MATCH_READY: 'MATCH_READY',
  WAITING_FOR_ROOM_CODE: 'WAITING_FOR_ROOM_CODE',
  ROOM_CODE_SUBMITTED: 'ROOM_CODE_SUBMITTED',
  PLAYING: 'PLAYING',
  RESULT_PENDING: 'RESULT_PENDING',
  MATCH_COMPLETED: 'MATCH_COMPLETED',
  EVIDENCE_SUBMISSION_OPEN: 'EVIDENCE_SUBMISSION_OPEN',
  EVIDENCE_SUBMITTED: 'EVIDENCE_SUBMITTED',
  AWAITING_DEADLINE: 'AWAITING_DEADLINE',
  AUTO_WINNER_PROVISIONAL: 'AUTO_WINNER_PROVISIONAL',
  DISPUTED: 'DISPUTED',
  NO_EVIDENCE: 'NO_EVIDENCE',
  ADMIN_REVIEW: 'ADMIN_REVIEW',
  WINNER_APPROVED: 'WINNER_APPROVED',
  DRAW_APPROVED: 'DRAW_APPROVED',
  REJECTED: 'REJECTED',
  SETTLED: 'SETTLED',
  COMPLETED: 'COMPLETED',
  ADMIN_RESOLVED: 'ADMIN_RESOLVED',
  CANCELLED: 'CANCELLED',
} as const;

export const GAME_MODES = {
  CLASSIC: 'CLASSIC',
  ONE_KILL: 'ONE_KILL',
} as const;

const ONE_KILL_PENALTY_AMOUNT = 100;
const MATCH_REPORTS_COLLECTION = 'matchReports';
const REPORT_STATUSES = {
  PENDING_ADMIN_REVIEW: 'PENDING_ADMIN_REVIEW',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
  INSUFFICIENT_EVIDENCE: 'INSUFFICIENT_EVIDENCE',
} as const;

export type GameMode = 'CLASSIC' | 'ONE_KILL';

function isValidGameMode(raw?: unknown): raw is GameMode {
  return raw === GAME_MODES.CLASSIC || raw === GAME_MODES.ONE_KILL;
}

function getVerifiedGameMode(raw?: unknown): GameMode | null {
  return isValidGameMode(raw) ? raw : null;
}

function isRecordAmbiguousGameMode(
  record?: { gameMode?: unknown; gameModeNeedsAdminReview?: unknown } | null
): boolean {
  if (!record) return true;
  if (record.gameModeNeedsAdminReview === true) return true;
  return !isValidGameMode(record.gameMode);
}

function normalizeGameMode(raw?: unknown): GameMode {
  return raw === GAME_MODES.ONE_KILL ? GAME_MODES.ONE_KILL : GAME_MODES.CLASSIC;
}

function assertExpectedMatchMode(
  record: admin.firestore.DocumentData,
  expectedRaw?: unknown
): GameMode {
  if (isRecordAmbiguousGameMode(record)) {
    throw new HttpsError(
      'failed-precondition',
      'This match record has an unverified gameMode and requires Admin review before continuing.'
    );
  }
  const actual = record.gameMode as GameMode;
  if (expectedRaw !== undefined && expectedRaw !== null && expectedRaw !== '') {
    if (!isValidGameMode(expectedRaw)) {
      throw new HttpsError('invalid-argument', 'Invalid expectedGameMode specified.');
    }
    if (expectedRaw !== actual) {
      throw new HttpsError(
        'failed-precondition',
        `Game mode mismatch. This record belongs to ${
          actual === GAME_MODES.ONE_KILL ? '1 Kill Ludo' : 'Ludo Classic'
        }.`
      );
    }
  }
  return actual;
}

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'REVIEWER', 'MODERATOR'];
const FINALIZED_STATUSES: string[] = [
  MATCH_STATUSES.SETTLED,
  MATCH_STATUSES.COMPLETED,
  MATCH_STATUSES.ADMIN_RESOLVED,
  MATCH_STATUSES.WINNER_APPROVED,
  MATCH_STATUSES.DRAW_APPROVED,
  MATCH_STATUSES.REJECTED,
  MATCH_STATUSES.CANCELLED,
];
const ACTIVE_EVIDENCE_STATUSES: string[] = [
  MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
  MATCH_STATUSES.EVIDENCE_SUBMITTED,
  MATCH_STATUSES.AWAITING_DEADLINE,
  MATCH_STATUSES.MATCH_COMPLETED,
];
const START_ALLOWED_STATUSES: string[] = [
  MATCH_STATUSES.ROOM_CODE_SUBMITTED,
  MATCH_STATUSES.PLAYING,
  MATCH_STATUSES.RESULT_PENDING,
  MATCH_STATUSES.MATCH_COMPLETED,
  'ROOM_READY',
];

const PUBLIC_GAME_SECRETS_COLLECTION = 'publicGameSecrets';
const MATCHMAKING_CLEANUPS_COLLECTION = 'matchmakingCleanups';
const OPEN_LISTING_STATUSES: string[] = ['OPEN', 'WAITING'];
const PAIRED_LISTING_STATUSES: string[] = ['MATCHED', 'MATCH_READY', 'MATCHING'];
const BLOCKING_MATCH_STATUSES: string[] = [
  MATCH_STATUSES.WAITING_FOR_PLAYER,
  MATCH_STATUSES.MATCH_READY,
  MATCH_STATUSES.WAITING_FOR_ROOM_CODE,
  MATCH_STATUSES.ROOM_CODE_SUBMITTED,
  MATCH_STATUSES.PLAYING,
  MATCH_STATUSES.RESULT_PENDING,
  'WAITING',
  'MATCHED',
  'ROOM_READY',
];

function getMatchmakingLockRef(userId: string) {
  return db.collection('users').doc(userId).collection('matchmaking').doc('current');
}

function releaseMatchmakingLockInTx(
  tx: admin.firestore.Transaction,
  params: {
    userId?: string | null;
    lockDoc: admin.firestore.DocumentSnapshot | null;
    matchId: string;
    now: number;
  }
) {
  const { userId, lockDoc, matchId, now } = params;
  if (!userId || isMockOpponent(userId) || !lockDoc || !lockDoc.exists) return;
  const data = lockDoc.data()!;
  if (data.activeMatchId && data.activeMatchId !== matchId) return;
  tx.set(
    getMatchmakingLockRef(userId),
    {
      userId,
      activeListingId: null,
      activeMatchId: null,
      lockStatus: 'UNLOCKED',
      lockedAt: null,
      updatedAt: now,
    },
    { merge: true }
  );
}

function validateRoomCode(raw: unknown): { valid: boolean; code: string; error?: string } {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return { valid: false, code: '', error: 'Room code is required.' };
  }
  const code = String(raw).trim();
  if (!/^\d{6,8}$/.test(code)) {
    return { valid: false, code, error: 'Enter a valid 6 to 8 digit Ludo King room code.' };
  }
  return { valid: true, code };
}

function isMockOpponent(id?: string | null): boolean {
  return !id || id.startsWith('MOCK_');
}

function makeTxId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

function getServerNowMs(): number {
  return admin.firestore.Timestamp.now().toMillis();
}

function resolveAutoSettleMode(platformSettings?: admin.firestore.DocumentData): 'ADMIN_REVIEW' | 'AUTO_SETTLE' {
  const mode =
    platformSettings?.resultVerification?.autoSettleMode ??
    platformSettings?.autoSettleMode;
  return mode === 'AUTO_SETTLE' ? 'AUTO_SETTLE' : 'ADMIN_REVIEW';
}

function computePayoutDetails(matchData: admin.firestore.DocumentData, platformSettings?: admin.firestore.DocumentData) {
  const entryAmount = Number(matchData.entryAmount || matchData.entryFee || 0);
  const feeConfig = platformSettings?.feeConfig;
  let feePercent = 10;
  if (feeConfig?.feeMode === 'flat' && typeof feeConfig.flatFeePercent === 'number') {
    feePercent = Math.max(0, Math.min(50, feeConfig.flatFeePercent));
  } else {
    const threshold = Number(feeConfig?.highStakesThreshold ?? 500);
    const baseFee = Number(feeConfig?.defaultFeePercent ?? 10);
    const highStakesFee = Number(feeConfig?.highStakesFeePercent ?? 6);
    feePercent = Math.max(0, Math.min(50, entryAmount <= threshold ? baseFee : highStakesFee));
  }

  const calculatedPool = entryAmount * 2;
  const calculatedFee = Math.floor(entryAmount * (feePercent / 100)) * 2;
  const calculatedPrize = calculatedPool - calculatedFee;

  const poolAmount = typeof matchData.poolAmount === 'number' && matchData.poolAmount > 0 ? matchData.poolAmount : calculatedPool;
  const platformFee = typeof matchData.platformFee === 'number' && matchData.platformFee >= 0 ? matchData.platformFee : calculatedFee;
  const winnerPrize =
    typeof matchData.winnerPrize === 'number' && matchData.winnerPrize > 0
      ? matchData.winnerPrize
      : Math.max(0, poolAmount - platformFee);

  return { entryAmount, poolAmount, platformFee, winnerPrize };
}

function writeTxNotification(
  tx: admin.firestore.Transaction,
  payload: {
    userId?: string | null;
    recipientRole: 'USER' | 'ADMIN';
    type: string;
    title: string;
    message: string;
    matchId?: string;
    metadata?: Record<string, unknown>;
  },
  now: number
) {
  const ref = db.collection('notifications').doc();
  tx.set(ref, {
    id: ref.id,
    userId: payload.userId || null,
    recipientRole: payload.recipientRole,
    type: payload.type,
    title: payload.title,
    message: payload.message,
    matchId: payload.matchId || null,
    metadata: payload.metadata || {},
    read: false,
    createdAt: now,
  });
}

async function processReferralCommissionInTx(
  tx: admin.firestore.Transaction,
  params: {
    matchId: string;
    winnerId: string;
    entryAmount: number;
    winnerPrize: number;
    platformFee: number;
    gameMode?: GameMode | null;
  },
  now: number
) {
  const txnRef = db.collection('referralTransactions').doc(`REF_${params.matchId}`);
  const txnDoc = await tx.get(txnRef);
  if (txnDoc.exists) {
    return { awarded: false, commissionAmount: Number(txnDoc.data()?.commissionAmount || 0) };
  }

  const relationRef = db.collection('referrals').doc(params.winnerId);
  const relationDoc = await tx.get(relationRef);
  if (!relationDoc.exists) {
    return { awarded: false, commissionAmount: 0 };
  }

  const relData = relationDoc.data()!;
  const referrerId = relData.referrerId as string | undefined;
  if (!referrerId || referrerId === params.winnerId || relData.status === 'SUSPENDED') {
    return { awarded: false, commissionAmount: 0 };
  }

  const settingsDoc = await tx.get(db.collection('settings').doc('referrals'));
  const sData = settingsDoc.exists ? settingsDoc.data()! : {};
  const enabled = sData.enabled ?? true;
  const commPct = typeof sData.commissionPercentage === 'number' ? sData.commissionPercentage : 2;
  if (!enabled) return { awarded: false, commissionAmount: 0 };

  const extraProfit = Math.max(0, Number((params.winnerPrize - params.entryAmount).toFixed(2)));
  const rawComm = Number((extraProfit * (commPct / 100)).toFixed(2));
  const finalComm = Math.min(rawComm, params.platformFee);
  if (finalComm <= 0) return { awarded: false, commissionAmount: 0 };

  const walletRef = db.collection('referralWallets').doc(referrerId);
  const winnerRef = db.collection('users').doc(params.winnerId);
  const [walletDoc, winnerDoc] = await Promise.all([tx.get(walletRef), tx.get(winnerRef)]);

  if (walletDoc.exists && walletDoc.data()?.status === 'SUSPENDED') {
    return { awarded: false, commissionAmount: 0 };
  }

  const wData = walletDoc.exists ? walletDoc.data()! : {};
  tx.set(
    walletRef,
    {
      userId: referrerId,
      totalEarned: Number((Number(wData.totalEarned || 0) + finalComm).toFixed(2)),
      availableBalance: Number((Number(wData.availableBalance || 0) + finalComm).toFixed(2)),
      pendingBalance: Number(wData.pendingBalance || 0),
      withdrawnBalance: Number(wData.withdrawnBalance || 0),
      status: 'ACTIVE',
      updatedAt: now,
    },
    { merge: true }
  );

  tx.update(relationRef, {
    matchesPlayed: Number(relData.matchesPlayed || 0) + 1,
    totalWinningsProfit: Number((Number(relData.totalWinningsProfit || 0) + extraProfit).toFixed(2)),
    totalCommissionGenerated: Number((Number(relData.totalCommissionGenerated || 0) + finalComm).toFixed(2)),
    lastActiveAt: now,
  });

  const winnerName = winnerDoc.exists
    ? winnerDoc.data()?.displayName || winnerDoc.data()?.phoneNumber || 'Player'
    : 'Player';

  tx.set(txnRef, {
    id: `REF_${params.matchId}`,
    transactionId: makeTxId('TXN_REF'),
    matchId: params.matchId,
    referrerUserId: referrerId,
    referredUserId: params.winnerId,
    referredName: winnerName,
    entryAmount: params.entryAmount,
    totalPrize: params.winnerPrize,
    extraWinningProfit: extraProfit,
    commissionPercentage: commPct,
    commissionAmount: finalComm,
    platformFee: params.platformFee,
    platformRevenueAfterCommission: Number((params.platformFee - finalComm).toFixed(2)),
    ...(params.gameMode ? { gameMode: params.gameMode } : {}),
    status: 'CREDITED',
    createdAt: now,
  });

  return { awarded: true, commissionAmount: finalComm, referrerId };
}

async function runAtomicSettlementInTx(
  tx: admin.firestore.Transaction,
  params: {
    matchRef: admin.firestore.DocumentReference;
    matchData: admin.firestore.DocumentData;
    matchId: string;
    mode: 'WINNER' | 'DRAW' | 'REJECT_BOTH' | 'CANCEL' | 'INNOCENT_REFUND';
    winnerId?: string | null;
    loserPenalty?: {
      txId: string;
      amount: number;
      txType: string;
      description: string;
      alreadyApplied?: boolean;
    };
    actorId: string;
    reason: string;
    decisionMethod: string;
    finalMatchStatus: string;
    platformSettings?: admin.firestore.DocumentData;
    statusHistoryPrefix?: unknown[];
    extraMatchFields?: Record<string, unknown>;
    now: number;
  }
) {
  const { matchId, matchData, now } = params;
  const gameMode = getVerifiedGameMode(matchData.gameMode);
  const settlementId = `STL_${matchId}`;
  const settlementRef = db.collection('settlements').doc(settlementId);

  const playerAId = matchData.playerA as string | undefined;
  const playerBId = matchData.playerB as string | undefined;
  const playerARef = playerAId && !isMockOpponent(playerAId) ? db.collection('users').doc(playerAId) : null;
  const playerBRef = playerBId && !isMockOpponent(playerBId) ? db.collection('users').doc(playerBId) : null;
  const publicGameRef = matchData.publicGameId ? db.collection('publicGames').doc(matchData.publicGameId) : null;
  const playerALockRef = playerAId && !isMockOpponent(playerAId) ? getMatchmakingLockRef(playerAId) : null;
  const playerBLockRef = playerBId && !isMockOpponent(playerBId) ? getMatchmakingLockRef(playerBId) : null;

  const [settlementDoc, playerADoc, playerBDoc, publicGameDoc, playerALockDoc, playerBLockDoc] = await Promise.all([
    tx.get(settlementRef),
    playerARef ? tx.get(playerARef) : Promise.resolve(null),
    playerBRef ? tx.get(playerBRef) : Promise.resolve(null),
    publicGameRef ? tx.get(publicGameRef) : Promise.resolve(null),
    playerALockRef ? tx.get(playerALockRef) : Promise.resolve(null),
    playerBLockRef ? tx.get(playerBLockRef) : Promise.resolve(null),
  ]);

  if (settlementDoc.exists || matchData.settled === true || FINALIZED_STATUSES.includes(matchData.status)) {
    return {
      alreadySettled: true,
      settlementId,
      status: matchData.status,
      winnerId: matchData.verifiedWinner || null,
      prizeAmount: Number(matchData.winnerPrize || 0),
    };
  }

  const { entryAmount, poolAmount, platformFee, winnerPrize } = computePayoutDetails(
    matchData,
    params.platformSettings
  );

  let referralOutcome: { awarded: boolean; commissionAmount: number; referrerId?: string } = {
    awarded: false,
    commissionAmount: 0,
  };
  if (params.mode === 'WINNER' && params.winnerId && !isMockOpponent(params.winnerId)) {
    referralOutcome = await processReferralCommissionInTx(
      tx,
      { matchId, winnerId: params.winnerId, entryAmount, winnerPrize, platformFee, gameMode },
      now
    );
  }

  const ledgerTxIds: string[] = [];
  let penaltyAppliedAmount = 0;
  let penaltyShortfall = 0;
  let penaltyTxId: string | null = null;
  let penaltyBalanceBefore: number | null = null;
  let penaltyBalanceAfter: number | null = null;
  let penaltyDebtAfter: number | null = null;

  if ((params.mode === 'WINNER' || params.mode === 'INNOCENT_REFUND') && params.winnerId) {
    const isA = params.winnerId === playerAId;
    const wRef = isA ? playerARef : playerBRef;
    const wDoc = isA ? playerADoc : playerBDoc;
    const lRef = isA ? playerBRef : playerARef;
    const lDoc = isA ? playerBDoc : playerADoc;
    const innocentCreditAmount = params.mode === 'INNOCENT_REFUND' ? entryAmount : winnerPrize;

    if (wRef && wDoc && wDoc.exists) {
      const wData = wDoc.data()!;
      const prevBal = Number(wData.balance || 0);
      const debtBefore = Math.max(0, -prevBal);
      const newBal = Number((prevBal + innocentCreditAmount).toFixed(2));
      const debtAfter = Math.max(0, -newBal);
      const debtRecovered = Number(Math.min(debtBefore, Math.max(0, innocentCreditAmount)).toFixed(2));
      const netCreditedToAvailable = Number(Math.max(0, innocentCreditAmount - debtRecovered).toFixed(2));
      const newLocked = Math.max(0, Number(wData.lockedBalance || 0) - entryAmount);
      tx.update(wRef, { balance: newBal, lockedBalance: newLocked });

      const txId = makeTxId('TXN');
      ledgerTxIds.push(txId);
      tx.set(db.collection('coinTransactions').doc(txId), {
        id: txId,
        userId: params.winnerId,
        type: params.mode === 'INNOCENT_REFUND' ? 'ONE_KILL_DISPUTE_REFUND' : 'MATCH_WIN',
        amount: innocentCreditAmount,
        balanceBefore: prevBal,
        balanceAfter: newBal,
        debtBefore,
        debtAfter,
        debtRecovered,
        netCreditedToAvailable,
        referenceId: matchId,
        settlementId,
        ...(gameMode ? { gameMode } : {}),
        description:
          params.mode === 'INNOCENT_REFUND'
            ? `Refunded entry for Match ${matchData.matchId || matchId} (${params.decisionMethod})`
            : `Won Match ${matchData.matchId || matchId} (${params.decisionMethod})`,
        createdAt: now,
        status: 'COMPLETED',
      });
    }

    if (lRef && lDoc && lDoc.exists) {
      const lData = lDoc.data()!;
      const prevBal = Number(lData.balance || 0);
      const newLocked = Math.max(0, Number(lData.lockedBalance || 0) - entryAmount);
      if (params.loserPenalty && !params.loserPenalty.alreadyApplied) {
        const deduct = Math.max(0, Number(params.loserPenalty.amount || 0));
        const newBal = Number((prevBal - deduct).toFixed(2));
        const debtBefore = Math.max(0, -prevBal);
        const debtAfter = Math.max(0, -newBal);
        const debtAdded = Number(Math.max(0, debtAfter - debtBefore).toFixed(2));
        penaltyAppliedAmount = deduct;
        penaltyShortfall = 0;
        penaltyTxId = params.loserPenalty.txId;
        penaltyBalanceBefore = prevBal;
        penaltyBalanceAfter = newBal;
        penaltyDebtAfter = debtAfter;
        tx.update(lRef, {
          balance: newBal,
          lockedBalance: newLocked,
          totalPenalties: Number(lData.totalPenalties || 0) + deduct,
          lastPenaltyAt: now,
        });
        ledgerTxIds.push(params.loserPenalty.txId);
        tx.set(db.collection('coinTransactions').doc(params.loserPenalty.txId), {
          id: params.loserPenalty.txId,
          userId: isA ? playerBId : playerAId,
          type: params.loserPenalty.txType,
          amount: -deduct,
          configuredPenalty: params.loserPenalty.amount,
          penaltyAmount: deduct,
          penaltyShortfall: 0,
          balanceBefore: prevBal,
          balanceAfter: newBal,
          debtBefore,
          debtAfter,
          debtAdded,
          adminId: params.actorId,
          referenceId: matchId,
          settlementId,
          ...(gameMode ? { gameMode } : {}),
          description: params.loserPenalty.description,
          createdAt: now,
          timestamp: now,
          status: 'COMPLETED',
        });
      } else {
        tx.update(lRef, { lockedBalance: newLocked });
      }
    }
  } else if (params.mode === 'DRAW' || params.mode === 'CANCEL') {
    for (const [uid, uRef, uDoc] of [
      [playerAId, playerARef, playerADoc],
      [playerBId, playerBRef, playerBDoc],
    ] as const) {
      if (uid && uRef && uDoc && uDoc.exists) {
        const uData = uDoc.data()!;
        const prevBal = Number(uData.balance || 0);
        const debtBefore = Math.max(0, -prevBal);
        const newBal = Number((prevBal + entryAmount).toFixed(2));
        const debtAfter = Math.max(0, -newBal);
        const debtRecovered = Number(Math.min(debtBefore, Math.max(0, entryAmount)).toFixed(2));
        const netCreditedToAvailable = Number(Math.max(0, entryAmount - debtRecovered).toFixed(2));
        const newLocked = Math.max(0, Number(uData.lockedBalance || 0) - entryAmount);
        tx.update(uRef, { balance: newBal, lockedBalance: newLocked });
        const txId = makeTxId('TXN');
        ledgerTxIds.push(txId);
        tx.set(db.collection('coinTransactions').doc(txId), {
          id: txId,
          userId: uid,
          type: params.mode === 'DRAW' ? 'MATCH_DRAW' : 'MATCH_REFUND',
          amount: entryAmount,
          balanceBefore: prevBal,
          balanceAfter: newBal,
          debtBefore,
          debtAfter,
          debtRecovered,
          netCreditedToAvailable,
          referenceId: matchId,
          settlementId,
          ...(gameMode ? { gameMode } : {}),
          description: `Match ${params.mode}: Refund for ${matchData.matchId || matchId}`,
          createdAt: now,
          status: 'COMPLETED',
        });
      }
    }
  } else if (params.mode === 'REJECT_BOTH') {
    for (const [uid, uRef, uDoc] of [
      [playerAId, playerARef, playerADoc],
      [playerBId, playerBRef, playerBDoc],
    ] as const) {
      if (uid && uRef && uDoc && uDoc.exists) {
        const uData = uDoc.data()!;
        tx.update(uRef, {
          lockedBalance: Math.max(0, Number(uData.lockedBalance || 0) - entryAmount),
        });
        const txId = makeTxId('TXN');
        ledgerTxIds.push(txId);
        tx.set(db.collection('coinTransactions').doc(txId), {
          id: txId,
          userId: uid,
          type: 'MATCH_CLAIMS_REJECTED',
          amount: 0,
          balanceBefore: Number(uData.balance || 0),
          balanceAfter: Number(uData.balance || 0),
          referenceId: matchId,
          settlementId,
          ...(gameMode ? { gameMode } : {}),
          description: `Claims rejected for Match ${matchData.matchId || matchId}: ${params.reason}`,
          createdAt: now,
          status: 'COMPLETED',
        });
      }
    }
  }

  const isWinnerOutcome = params.mode === 'WINNER';
  const isInnocentRefund = params.mode === 'INNOCENT_REFUND';
  const verifiedWinner =
    isWinnerOutcome || isInnocentRefund
      ? params.winnerId || null
      : params.mode === 'DRAW'
        ? 'DRAW'
        : null;

  tx.set(settlementRef, {
    settlementId,
    matchId,
    gameMode: gameMode || null,
    gameModeVerified: Boolean(gameMode),
    mode: params.mode,
    winnerId: verifiedWinner,
    entryAmount,
    poolAmount,
    platformFee: params.mode === 'WINNER' ? platformFee : 0,
    winnerPrize: params.mode === 'WINNER' ? winnerPrize : 0,
    ledgerTxIds,
    decidedBy: params.actorId,
    reason: params.reason,
    decisionMethod: params.decisionMethod,
    referralCommissionAwarded: referralOutcome.awarded,
    referralCommissionAmount: referralOutcome.commissionAmount,
    createdAt: now,
  });

  const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];
  tx.update(params.matchRef, {
    status: params.finalMatchStatus,
    settled: true,
    settlement:
      params.mode === 'CANCEL' || isInnocentRefund
        ? 'REFUNDED'
        : params.mode === 'REJECT_BOTH'
          ? 'REJECTED'
          : 'SETTLED',
    settlementId,
    settlementTransactionId: ledgerTxIds[0] || null,
    verifiedWinner,
    resolvedWinner: verifiedWinner,
    settledAt: now,
    resolvedAt: now,
    resolvedBy: params.actorId,
    resolutionMethod: params.decisionMethod,
    disputeNotes: params.reason,
    decisionFinalized: true,
    frozen: false,
    requiresAdminReview: false,
    referralCommissionAwarded: referralOutcome.awarded,
    referralCommissionAmount: referralOutcome.commissionAmount,
    referralReferrerId: referralOutcome.referrerId || null,
    statusHistory: [
      ...prevHistory,
      ...(params.statusHistoryPrefix || []),
      { status: params.finalMatchStatus, changedBy: params.actorId, reason: params.reason, timestamp: now },
    ],
    updatedAt: now,
    ...(params.loserPenalty && penaltyTxId
      ? {
          oneKillPenaltyApplied: true,
          oneKillPenaltyAmount: penaltyAppliedAmount,
          oneKillPenaltyShortfall: penaltyShortfall,
          oneKillPenaltyBalanceBefore: penaltyBalanceBefore,
          oneKillPenaltyBalanceAfter: penaltyBalanceAfter,
          oneKillPenaltyDebtAfter: penaltyDebtAfter,
          oneKillPenaltyAdminId: params.actorId,
          oneKillPenaltyUserId: params.winnerId === playerAId ? playerBId : playerAId,
          oneKillPenaltyTxId: penaltyTxId,
        }
      : {}),
    ...(params.extraMatchFields || {}),
  });

  if (publicGameRef && publicGameDoc && publicGameDoc.exists) {
    tx.update(publicGameRef, {
      status: params.finalMatchStatus,
      settled: true,
      coinsLocked: false,
      resolvedAt: now,
      updatedAt: now,
    });
  }

  releaseMatchmakingLockInTx(tx, { userId: playerAId, lockDoc: playerALockDoc, matchId, now });
  releaseMatchmakingLockInTx(tx, { userId: playerBId, lockDoc: playerBLockDoc, matchId, now });

  for (const uid of [playerAId, playerBId].filter((id): id is string => Boolean(id && !isMockOpponent(id)))) {
    writeTxNotification(
      tx,
      {
        userId: uid,
        recipientRole: 'USER',
        type: 'MATCH_SETTLED',
        title: params.mode === 'WINNER' && uid === params.winnerId ? 'Match Won!' : 'Match Settled',
        message: `Match ${matchData.matchId || matchId} settled (${params.decisionMethod}).`,
        matchId,
        metadata: { settlementId, mode: params.mode, verifiedWinner, gameMode: gameMode || null },
      },
      now
    );
  }

  return {
    alreadySettled: false,
    settlementId,
    status: params.finalMatchStatus,
    winnerId: verifiedWinner,
    prizeAmount: isWinnerOutcome ? winnerPrize : isInnocentRefund ? entryAmount : 0,
    penaltyAppliedAmount,
    penaltyShortfall,
    penaltyTxId,
    penaltyBalanceBefore,
    penaltyBalanceAfter,
    penaltyDebtAfter,
  };
}

async function requireAdminUid(uid?: string): Promise<{ uid: string; name: string }> {
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const snap = await db.collection('users').doc(uid).get();
  const data = snap.data();
  if (!snap.exists || !data?.role || !ADMIN_ROLES.includes(data.role)) {
    throw new HttpsError('permission-denied', 'Administrator role required.');
  }
  return { uid, name: data.displayName || data.email || 'Admin' };
}

async function runFinalizeTransaction(matchId: string, source: string) {
  const now = getServerNowMs();

  return await db.runTransaction(async (tx) => {
    const matchRef = db.collection('matches').doc(matchId);
    const settingsRef = db.collection('settings').doc('platform');
    const [matchDoc, settingsDoc] = await Promise.all([tx.get(matchRef), tx.get(settingsRef)]);

    if (!matchDoc.exists) {
      throw new HttpsError('not-found', 'Match not found.');
    }

    const matchData = matchDoc.data()!;
    if (FINALIZED_STATUSES.includes(matchData.status) || matchData.settled === true || matchData.decisionFinalized === true) {
      return { matchId, alreadyFinalized: true, status: matchData.status };
    }
    if (matchData.frozen === true || matchData.status === MATCH_STATUSES.DISPUTED || Boolean(matchData.wrongModeReportId)) {
      return { matchId, frozen: true, status: matchData.status };
    }

    const hasA = Boolean(matchData.evidence?.playerA?.screenshotUrl || matchData.proofUrlA);
    const hasB = Boolean(matchData.evidence?.playerB?.screenshotUrl || matchData.proofUrlB);
    const deadlineAt = Number(matchData.evidenceDeadlineAt || 0);

    if (!(hasA && hasB) && (!deadlineAt || now < deadlineAt)) {
      return {
        matchId,
        pendingDeadline: true,
        status: matchData.status,
        remainingMs: deadlineAt ? Math.max(0, deadlineAt - now) : null,
      };
    }

    const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];

    if (hasA && hasB) {
      tx.update(matchRef, {
        status: MATCH_STATUSES.DISPUTED,
        wasDisputed: true,
        requiresAdminReview: true,
        decisionFinalized: true,
        finalizedAt: now,
        decisionReason: 'BOTH_PLAYERS_SUBMITTED',
        provisionalWinner: null,
        disputeNotes: 'Both players submitted screenshots. Sent to Admin Disputed Matches.',
        statusHistory: [...prevHistory, { status: MATCH_STATUSES.DISPUTED, reason: 'BOTH_PLAYERS_SUBMITTED', by: source, timestamp: now }],
        updatedAt: now,
      });
      writeTxNotification(tx, {
        recipientRole: 'ADMIN',
        type: 'MATCH_DISPUTED',
        title: 'Disputed Match (Both Uploaded)',
        message: `Match ${matchData.matchId || matchId} moved to DISPUTED.`,
        matchId,
        metadata: { gameMode: getVerifiedGameMode(matchData.gameMode) },
      }, now);
      return { matchId, alreadyFinalized: false, status: MATCH_STATUSES.DISPUTED, decisionReason: 'BOTH_PLAYERS_SUBMITTED' };
    }

    if (!hasA && !hasB) {
      tx.update(matchRef, {
        status: MATCH_STATUSES.NO_EVIDENCE,
        wasDisputed: true,
        requiresAdminReview: true,
        decisionFinalized: true,
        finalizedAt: now,
        decisionReason: 'NO_EVIDENCE_SUBMITTED',
        provisionalWinner: null,
        disputeNotes: '7-minute deadline expired with zero uploads.',
        statusHistory: [...prevHistory, { status: MATCH_STATUSES.NO_EVIDENCE, reason: 'NO_EVIDENCE_SUBMITTED', by: source, timestamp: now }],
        updatedAt: now,
      });
      writeTxNotification(tx, {
        recipientRole: 'ADMIN',
        type: 'NO_EVIDENCE',
        title: 'Match Expired Without Evidence',
        message: `Match ${matchData.matchId || matchId} ended 7-min timer with no uploads.`,
        matchId,
        metadata: { gameMode: getVerifiedGameMode(matchData.gameMode) },
      }, now);
      return { matchId, alreadyFinalized: false, status: MATCH_STATUSES.NO_EVIDENCE, decisionReason: 'NO_EVIDENCE_SUBMITTED' };
    }

    const soleWinnerId = hasA ? matchData.playerA : matchData.playerB;
    const reasonCode = hasA ? 'ONLY_PLAYER_A_SUBMITTED' : 'ONLY_PLAYER_B_SUBMITTED';
    const platformSettings = settingsDoc.exists ? settingsDoc.data() : undefined;
    const mode = resolveAutoSettleMode(platformSettings);

    if (mode === 'AUTO_SETTLE') {
      const settlement = await runAtomicSettlementInTx(tx, {
        matchRef,
        matchData,
        matchId,
        mode: 'WINNER',
        winnerId: soleWinnerId,
        actorId: source,
        reason: `Automatic 7-min deadline settlement: ${reasonCode}`,
        decisionMethod: reasonCode,
        finalMatchStatus: MATCH_STATUSES.SETTLED,
        platformSettings,
        statusHistoryPrefix: [
          { status: MATCH_STATUSES.AUTO_WINNER_PROVISIONAL, winnerId: soleWinnerId, reason: reasonCode, timestamp: now },
          { status: MATCH_STATUSES.WINNER_APPROVED, winnerId: soleWinnerId, reason: 'AUTO_SETTLE_POLICY', timestamp: now },
        ],
        extraMatchFields: {
          provisionalWinner: soleWinnerId,
          decisionReason: reasonCode,
          settlementPolicy: 'AUTO_SETTLE',
        },
        now,
      });
      return { matchId, alreadyFinalized: false, status: MATCH_STATUSES.SETTLED, decisionReason: reasonCode, settlement };
    }

    tx.update(matchRef, {
      status: MATCH_STATUSES.ADMIN_REVIEW,
      provisionalWinner: soleWinnerId,
      decisionReason: reasonCode,
      decisionFinalized: true,
      finalizedAt: now,
      requiresAdminReview: true,
      wasDisputed: true,
      settlementPolicy: 'ADMIN_REVIEW',
      disputeNotes: `7-min timer ended (${reasonCode}). Provisional winner held for Admin Approval.`,
      statusHistory: [
        ...prevHistory,
        { status: MATCH_STATUSES.AUTO_WINNER_PROVISIONAL, winnerId: soleWinnerId, reason: reasonCode, timestamp: now },
        { status: MATCH_STATUSES.ADMIN_REVIEW, provisionalWinner: soleWinnerId, reason: 'SAFETY_POLICY_ADMIN_REVIEW', timestamp: now },
      ],
      updatedAt: now,
    });
    writeTxNotification(tx, {
      recipientRole: 'ADMIN',
      type: 'PROVISIONAL_WINNER',
      title: 'Single-Upload Match Pending Approval',
      message: `Match ${matchData.matchId || matchId} (${reasonCode}) needs Admin Approval.`,
      matchId,
      metadata: { gameMode: getVerifiedGameMode(matchData.gameMode) },
    }, now);
    return { matchId, alreadyFinalized: false, status: MATCH_STATUSES.ADMIN_REVIEW, decisionReason: reasonCode, provisionalWinner: soleWinnerId };
  });
}

// =========================================================================
// 1. startResultSubmissionTimer
// =========================================================================
export const startResultSubmissionTimer = onCall(async (request) => {
  const callerId = request.auth?.uid;
  if (!callerId) throw new HttpsError('unauthenticated', 'Authentication required.');
  const matchId = String(request.data?.matchId || '').trim();
  if (!matchId) throw new HttpsError('invalid-argument', 'matchId is required.');

  const now = getServerNowMs();
  return await db.runTransaction(async (tx) => {
    const matchRef = db.collection('matches').doc(matchId);
    const callerRef = db.collection('users').doc(callerId);
    const [matchDoc, callerDoc] = await Promise.all([tx.get(matchRef), tx.get(callerRef)]);

    if (!matchDoc.exists) throw new HttpsError('not-found', 'Match not found.');
    const m = matchDoc.data()!;
    const gameMode = assertExpectedMatchMode(m, request.data?.expectedGameMode);
    const role = callerDoc.exists ? callerDoc.data()?.role : undefined;
    const isAdmin = Boolean(role && ADMIN_ROLES.includes(role));
    const isParticipant = m.playerA === callerId || m.playerB === callerId;
    if (!isAdmin && !isParticipant) {
      throw new HttpsError('permission-denied', 'Only match participants can complete this match.');
    }
    if (FINALIZED_STATUSES.includes(m.status) || m.settled) {
      throw new HttpsError('failed-precondition', 'Match is already finalized.');
    }
    if (!m.playerB || !m.roomCode) {
      throw new HttpsError('failed-precondition', 'Opponent and Ludo King room code are required.');
    }
    if (m.evidenceDeadlineAt && ACTIVE_EVIDENCE_STATUSES.includes(m.status)) {
      return {
        matchId,
        alreadyStarted: true,
        resultSubmissionStartedAt: m.resultSubmissionStartedAt,
        evidenceDeadlineAt: m.evidenceDeadlineAt,
        status: m.status,
      };
    }
    if (!START_ALLOWED_STATUSES.includes(m.status)) {
      throw new HttpsError('failed-precondition', `Cannot start timer from status ${m.status}.`);
    }

    const deadlineAt = now + EVIDENCE_WINDOW_MS;
    const prevHistory = Array.isArray(m.statusHistory) ? m.statusHistory : [];
    tx.update(matchRef, {
      status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
      matchCompletedAt: m.matchCompletedAt || now,
      matchCompletedBy: m.matchCompletedBy || callerId,
      resultSubmissionStartedAt: now,
      evidenceDeadlineAt: deadlineAt,
      evidenceWindowMs: EVIDENCE_WINDOW_MS,
      evidenceTimerStartedBy: callerId,
      decisionFinalized: false,
      updatedAt: now,
      statusHistory: [
        ...prevHistory,
        { status: MATCH_STATUSES.MATCH_COMPLETED, changedBy: callerId, timestamp: now },
        { status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN, changedBy: callerId, timestamp: now, evidenceDeadlineAt: deadlineAt },
      ],
    });

    for (const uid of [m.playerA, m.playerB].filter((id): id is string => Boolean(id && !isMockOpponent(id)))) {
      writeTxNotification(tx, {
        userId: uid,
        recipientRole: 'USER',
        type: 'EVIDENCE_TIMER_STARTED',
        title: 'Match Completed — Upload Proof in 7 Mins',
        message: `7-minute screenshot timer started for Match ${m.matchId || matchId}.`,
        matchId,
        metadata: { evidenceDeadlineAt: deadlineAt, gameMode },
      }, now);
    }

    return { matchId, alreadyStarted: false, resultSubmissionStartedAt: now, evidenceDeadlineAt: deadlineAt, status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN };
  });
});

// =========================================================================
// 2. submitMatchEvidence
// =========================================================================
export const submitMatchEvidence = onCall(async (request) => {
  const callerId = request.auth?.uid;
  if (!callerId) throw new HttpsError('unauthenticated', 'Authentication required.');

  const {
    matchId,
    screenshotUrl,
    cloudinaryPublicId,
    fileHash,
    mimeType,
    byteSize,
    claimedOutcome,
    correctionReason,
    expectedGameMode,
  } = request.data || {};

  if (!matchId || !screenshotUrl || !cloudinaryPublicId || !fileHash) {
    throw new HttpsError('invalid-argument', 'Missing required evidence fields.');
  }
  if (typeof screenshotUrl !== 'string' || !screenshotUrl.startsWith('https://res.cloudinary.com/')) {
    throw new HttpsError('invalid-argument', 'Screenshot URL must reference verified Cloudinary storage.');
  }
  if (typeof byteSize !== 'number' || byteSize < 1024 || byteSize > 5 * 1024 * 1024) {
    throw new HttpsError('invalid-argument', 'Invalid image file size.');
  }

  const now = getServerNowMs();
  const outcome = claimedOutcome === 'LOST' ? 'LOST' : 'WON';

  return await db.runTransaction(async (tx) => {
    const matchRef = db.collection('matches').doc(matchId);
    const callerRef = db.collection('users').doc(callerId);
    const evidenceRef = db.collection('matchEvidence').doc(`${matchId}_${callerId}`);
    const hashRef = db.collection('evidenceHashes').doc(fileHash);
    const callerLockRef = getMatchmakingLockRef(callerId);

    const [matchDoc, callerDoc, evidenceDoc, hashDoc, callerLockDoc] = await Promise.all([
      tx.get(matchRef),
      tx.get(callerRef),
      tx.get(evidenceRef),
      tx.get(hashRef),
      tx.get(callerLockRef),
    ]);

    if (!matchDoc.exists) throw new HttpsError('not-found', 'Match not found.');
    const m = matchDoc.data()!;
    const gameMode = assertExpectedMatchMode(m, expectedGameMode);
    const isA = m.playerA === callerId;
    const isB = m.playerB === callerId;
    if (!isA && !isB) throw new HttpsError('permission-denied', 'Not a match participant.');
    if (FINALIZED_STATUSES.includes(m.status) || m.settled) {
      throw new HttpsError('failed-precondition', 'Match is already finalized.');
    }
    if (m.frozen) throw new HttpsError('failed-precondition', 'Match is frozen by admin.');

    const correctionOpen =
      m.additionalEvidenceRequested === true &&
      (!Array.isArray(m.correctionAllowedFor) || m.correctionAllowedFor.includes(callerId));

    if (!ACTIVE_EVIDENCE_STATUSES.includes(m.status) && !correctionOpen) {
      throw new HttpsError('failed-precondition', 'Evidence window is not open.');
    }
    if ((!m.evidenceDeadlineAt || now > Number(m.evidenceDeadlineAt)) && !correctionOpen) {
      throw new HttpsError('deadline-exceeded', 'The 7-minute screenshot submission deadline has expired.');
    }

    const playerRole = isA ? 'playerA' : 'playerB';
    const otherRole = isA ? 'playerB' : 'playerA';
    const alreadySubmitted = evidenceDoc.exists || Boolean(m.evidence?.[playerRole]?.screenshotUrl);
    if (alreadySubmitted && !correctionOpen) {
      throw new HttpsError('already-exists', 'Evidence already submitted and locked.');
    }

    const playerName =
      callerDoc.data()?.displayName ||
      callerDoc.data()?.phoneNumber ||
      (isA ? m.playerAName : m.playerBName) ||
      'Player';

    const existingHashMatches: string[] = hashDoc.exists && Array.isArray(hashDoc.data()?.matchIds)
      ? hashDoc.data()!.matchIds
      : [];
    const foreignMatches = existingHashMatches.filter((id) => id !== matchId);
    const sameMatchDup = m.evidence?.[otherRole]?.fileHash === fileHash;

    const record = {
      matchId,
      userId: callerId,
      playerRole,
      playerName,
      gameMode,
      screenshotUrl,
      cloudinaryPublicId,
      fileHash,
      mimeType: mimeType || 'image/png',
      byteSize,
      claimedOutcome: outcome,
      submittedAt: now,
      submissionStatus: MATCH_STATUSES.EVIDENCE_SUBMITTED,
      antiFraudReport: {
        duplicateHashMatchIds: foreignMatches,
        sameMatchDuplicateHash: sameMatchDup,
      },
    };

    const otherHasSubmitted = Boolean(m.evidence?.[otherRole]?.screenshotUrl);
    const nextStatus = otherHasSubmitted ? MATCH_STATUSES.DISPUTED : MATCH_STATUSES.AWAITING_DEADLINE;
    const prevHistory = Array.isArray(m.statusHistory) ? m.statusHistory : [];

    const updates: Record<string, unknown> = {
      updatedAt: now,
      status: nextStatus,
      [`evidence.${playerRole}`]: record,
      ...(isA
        ? { proofUrlA: screenshotUrl, submittedAtA: now, fileHashA: fileHash, cloudinaryPublicIdA: cloudinaryPublicId, claimA: outcome }
        : { proofUrlB: screenshotUrl, submittedAtB: now, fileHashB: fileHash, cloudinaryPublicIdB: cloudinaryPublicId, claimB: outcome }),
      statusHistory: [
        ...prevHistory,
        { status: MATCH_STATUSES.EVIDENCE_SUBMITTED, changedBy: callerId, playerRole, timestamp: now },
        { status: nextStatus, reason: otherHasSubmitted ? 'BOTH_PLAYERS_SUBMITTED' : 'AWAITING_OPPONENT', timestamp: now },
      ],
    };

    if (otherHasSubmitted) {
      updates.wasDisputed = true;
      updates.requiresAdminReview = true;
      updates.decisionFinalized = true;
      updates.finalizedAt = now;
      updates.decisionReason = 'BOTH_PLAYERS_SUBMITTED';
      updates.provisionalWinner = null;
      writeTxNotification(tx, {
        recipientRole: 'ADMIN',
        type: 'MATCH_DISPUTED',
        title: 'Disputed Match Requires Review',
        message: `Both players uploaded evidence for Match ${m.matchId || matchId}.`,
        matchId,
        metadata: { gameMode },
      }, now);
    }

    if (alreadySubmitted && correctionReason) {
      tx.set(db.collection('auditLogs').doc(), {
        action: 'EVIDENCE_CORRECTION_SUBMITTED',
        target: matchId,
        userId: callerId,
        gameMode,
        reason: String(correctionReason),
        timestamp: now,
      });
    }

    tx.set(evidenceRef, record);
    tx.set(hashRef, {
      fileHash,
      matchIds: Array.from(new Set([...existingHashMatches, matchId])),
      firstSeenAt: hashDoc.exists ? hashDoc.data()?.firstSeenAt || now : now,
      lastSeenAt: now,
    });
    tx.update(matchRef, updates);
    releaseMatchmakingLockInTx(tx, { userId: callerId, lockDoc: callerLockDoc, matchId, now });

    return { matchId, status: nextStatus, submittedAt: now, bothSubmitted: otherHasSubmitted };
  });
});

// =========================================================================
// 3. finalizeEvidenceSubmission + scheduled sweep
// =========================================================================
export const finalizeEvidenceSubmission = onCall(async (request) => {
  const callerId = request.auth?.uid;
  if (!callerId) throw new HttpsError('unauthenticated', 'Authentication required.');
  const matchId = String(request.data?.matchId || '').trim();
  if (!matchId) throw new HttpsError('invalid-argument', 'matchId is required.');

  const matchSnap = await db.collection('matches').doc(matchId).get();
  if (!matchSnap.exists) throw new HttpsError('not-found', 'Match not found.');
  const m = matchSnap.data()!;
  assertExpectedMatchMode(m, request.data?.expectedGameMode);
  if (m.playerA !== callerId && m.playerB !== callerId) {
    await requireAdminUid(callerId);
  }
  return await runFinalizeTransaction(matchId, `CALLABLE:${callerId}`);
});

export const processExpiredEvidenceTimers = onSchedule('every 1 minutes', async () => {
  const now = getServerNowMs();
  const snap = await db
    .collection('matches')
    .where('status', 'in', [
      MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
      MATCH_STATUSES.AWAITING_DEADLINE,
      MATCH_STATUSES.EVIDENCE_SUBMITTED,
    ])
    .where('evidenceDeadlineAt', '<=', now)
    .limit(50)
    .get();

  await Promise.allSettled(
    snap.docs.map((doc) => runFinalizeTransaction(doc.id, 'CLOUD_SCHEDULER'))
  );
});

// =========================================================================
// 4. moveMatchToDispute
// =========================================================================
export const moveMatchToDispute = onCall(async (request) => {
  const callerId = request.auth?.uid;
  if (!callerId) throw new HttpsError('unauthenticated', 'Authentication required.');
  const matchId = String(request.data?.matchId || '').trim();
  const reason = String(request.data?.reason || 'Disputed match escalated').trim();
  if (!matchId) throw new HttpsError('invalid-argument', 'matchId is required.');

  const now = getServerNowMs();
  return await db.runTransaction(async (tx) => {
    const matchRef = db.collection('matches').doc(matchId);
    const matchDoc = await tx.get(matchRef);
    if (!matchDoc.exists) throw new HttpsError('not-found', 'Match not found.');
    const m = matchDoc.data()!;
    const gameMode = assertExpectedMatchMode(m, request.data?.expectedGameMode);
    if (m.playerA !== callerId && m.playerB !== callerId) {
      await requireAdminUid(callerId);
    }
    if (FINALIZED_STATUSES.includes(m.status) || m.settled) {
      throw new HttpsError('failed-precondition', 'Cannot dispute a finalized match.');
    }
    const prevHistory = Array.isArray(m.statusHistory) ? m.statusHistory : [];
    tx.update(matchRef, {
      status: MATCH_STATUSES.DISPUTED,
      wasDisputed: true,
      requiresAdminReview: true,
      disputeNotes: reason,
      updatedAt: now,
      statusHistory: [...prevHistory, { status: MATCH_STATUSES.DISPUTED, changedBy: callerId, reason, timestamp: now }],
    });
    tx.set(db.collection('auditLogs').doc(), {
      action: 'MATCH_MOVED_TO_DISPUTE',
      target: matchId,
      actorId: callerId,
      gameMode,
      reason,
      timestamp: now,
    });
    return { matchId, status: MATCH_STATUSES.DISPUTED };
  });
});

// =========================================================================
// 5. declareMatchWinner
// =========================================================================
export const declareMatchWinner = onCall(async (request) => {
  const { uid: adminId, name: adminName } = await requireAdminUid(request.auth?.uid);
  const { matchId, action, winnerId, reason, extensionMinutes } = request.data || {};
  const cleanReason = String(reason || '').trim();
  if (!matchId || !action || cleanReason.length < 3) {
    throw new HttpsError('invalid-argument', 'matchId, action, and a reason are required.');
  }

  const now = getServerNowMs();
  return await db.runTransaction(async (tx) => {
    const matchRef = db.collection('matches').doc(matchId);
    const settingsRef = db.collection('settings').doc('platform');
    const [matchDoc, settingsDoc] = await Promise.all([tx.get(matchRef), tx.get(settingsRef)]);
    if (!matchDoc.exists) throw new HttpsError('not-found', 'Match not found.');

    const m = matchDoc.data()!;
    const platformSettings = settingsDoc.exists ? settingsDoc.data() : undefined;
    const prevHistory = Array.isArray(m.statusHistory) ? m.statusHistory : [];

    if (action === 'FREEZE_MATCH') {
      tx.update(matchRef, {
        frozen: true,
        frozenBy: adminId,
        frozenReason: cleanReason,
        status: MATCH_STATUSES.ADMIN_REVIEW,
        disputeNotes: cleanReason,
        updatedAt: now,
      });
      tx.set(db.collection('auditLogs').doc(), {
        action: 'DISPUTE_FREEZE_MATCH',
        target: matchId,
        gameMode: getVerifiedGameMode(m.gameMode),
        adminUserId: adminId,
        adminName,
        reason: cleanReason,
        timestamp: now,
      });
      return { success: true, status: MATCH_STATUSES.ADMIN_REVIEW };
    }

    if (action === 'REQUEST_ADDITIONAL_EVIDENCE') {
      const extMs = Number(extensionMinutes || EVIDENCE_WINDOW_MINUTES) * 60 * 1000;
      const newDeadline = Math.max(now, Number(m.evidenceDeadlineAt || 0)) + extMs;
      const allowedUsers = [m.playerA, m.playerB].filter((id): id is string => Boolean(id && !isMockOpponent(id)));
      tx.update(matchRef, {
        status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
        additionalEvidenceRequested: true,
        correctionAllowedFor: allowedUsers,
        evidenceDeadlineAt: newDeadline,
        evidenceWindowMs: Math.max(EVIDENCE_WINDOW_MS, newDeadline - now),
        decisionFinalized: false,
        frozen: false,
        disputeNotes: cleanReason,
        updatedAt: now,
      });
      tx.set(db.collection('auditLogs').doc(), {
        action: 'DISPUTE_REQUEST_ADDITIONAL_EVIDENCE',
        target: matchId,
        gameMode: getVerifiedGameMode(m.gameMode),
        adminUserId: adminId,
        adminName,
        reason: cleanReason,
        timestamp: now,
      });
      return { success: true, status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN, evidenceDeadlineAt: newDeadline };
    }

    const mode =
      action === 'DRAW'
        ? 'DRAW'
        : action === 'REJECT_BOTH'
        ? 'REJECT_BOTH'
        : action === 'CANCEL'
        ? 'CANCEL'
        : 'WINNER';

    const targetWinner =
      action === 'PLAYER_A_WIN' ? m.playerA : action === 'PLAYER_B_WIN' ? m.playerB : winnerId;

    const settlement = await runAtomicSettlementInTx(tx, {
      matchRef,
      matchData: m,
      matchId,
      mode,
      winnerId: targetWinner,
      actorId: adminId,
      reason: cleanReason,
      decisionMethod: `ADMIN_${action}`,
      finalMatchStatus:
        mode === 'REJECT_BOTH' ? MATCH_STATUSES.REJECTED : mode === 'CANCEL' ? MATCH_STATUSES.CANCELLED : MATCH_STATUSES.SETTLED,
      platformSettings,
      statusHistoryPrefix:
        mode === 'WINNER'
          ? [{ status: MATCH_STATUSES.WINNER_APPROVED, changedBy: adminId, winnerId: targetWinner, timestamp: now }]
          : mode === 'DRAW'
          ? [{ status: MATCH_STATUSES.DRAW_APPROVED, changedBy: adminId, timestamp: now }]
          : prevHistory.length ? [] : [],
      now,
    });

    tx.set(db.collection('auditLogs').doc(), {
      action: `DISPUTE_${action}`,
      target: matchId,
      gameMode: getVerifiedGameMode(m.gameMode),
      adminUserId: adminId,
      adminName,
      winnerId: targetWinner || null,
      reason: cleanReason,
      settlementId: settlement.settlementId,
      timestamp: now,
    });

    return { success: true, settlement };
  });
});

// =========================================================================
// 6. settleMatchWallet (Admin/System ONLY — clients cannot call)
// =========================================================================
export const settleMatchWallet = onCall(async (request) => {
  const { uid: adminId } = await requireAdminUid(request.auth?.uid);
  const { matchId, winnerId, mode, reason } = request.data || {};
  if (!matchId || !reason) {
    throw new HttpsError('invalid-argument', 'matchId and reason are required.');
  }

  const now = getServerNowMs();
  return await db.runTransaction(async (tx) => {
    const matchRef = db.collection('matches').doc(matchId);
    const settingsRef = db.collection('settings').doc('platform');
    const [matchDoc, settingsDoc] = await Promise.all([tx.get(matchRef), tx.get(settingsRef)]);
    if (!matchDoc.exists) throw new HttpsError('not-found', 'Match not found.');

    return await runAtomicSettlementInTx(tx, {
      matchRef,
      matchData: matchDoc.data()!,
      matchId,
      mode: mode === 'DRAW' ? 'DRAW' : mode === 'REJECT_BOTH' ? 'REJECT_BOTH' : 'WINNER',
      winnerId,
      actorId: adminId,
      reason: String(reason),
      decisionMethod: 'SYSTEM_SETTLE_MATCH_WALLET',
      finalMatchStatus: mode === 'REJECT_BOTH' ? MATCH_STATUSES.REJECTED : MATCH_STATUSES.SETTLED,
      platformSettings: settingsDoc.exists ? settingsDoc.data() : undefined,
      now,
    });
  });
});

// =========================================================================
// 7. notifyPlayers
// =========================================================================
export const notifyPlayers = onCall(async (request) => {
  await requireAdminUid(request.auth?.uid);
  const { playerIds, title, message, matchId, type } = request.data || {};
  if (!Array.isArray(playerIds) || !title || !message) {
    throw new HttpsError('invalid-argument', 'playerIds, title, and message are required.');
  }
  const now = getServerNowMs();
  const batch = db.batch();
  for (const uid of playerIds.filter((id: unknown) => typeof id === 'string' && !id.startsWith('MOCK_'))) {
    const ref = db.collection('notifications').doc();
    batch.set(ref, {
      id: ref.id,
      userId: uid,
      recipientRole: 'USER',
      type: type || 'ADMIN_ACTION',
      title,
      message,
      matchId: matchId || null,
      read: false,
      createdAt: now,
    });
  }
  await batch.commit();
  return { success: true };
});

// =========================================================================
// 8. notifyAdmin
// =========================================================================
export const notifyAdmin = onCall(async (request) => {
  const callerId = request.auth?.uid;
  if (!callerId) throw new HttpsError('unauthenticated', 'Authentication required.');
  const { title, message, matchId, type } = request.data || {};
  if (!title || !message) {
    throw new HttpsError('invalid-argument', 'title and message are required.');
  }
  const now = getServerNowMs();
  const ref = db.collection('notifications').doc();
  await ref.set({
    id: ref.id,
    userId: null,
    recipientRole: 'ADMIN',
    type: type || 'MATCH_DISPUTED',
    title: String(title).slice(0, 140),
    message: String(message).slice(0, 500),
    matchId: matchId || null,
    triggeredBy: callerId,
    read: false,
    createdAt: now,
  });
  return { success: true, id: ref.id };
});


// =========================================================================
// 9. Public Game Listings, Race-Safe Matchmaking Locks & Auto-Cleanup
// =========================================================================
const MAX_GAME_AMOUNT = 9_999_999;
const MAX_INLINE_CANCEL_LISTINGS = 40;
const CREATOR_ALREADY_MATCHED_ERROR =
  'Sorry, this game is no longer available. The creator has already matched with another player. Please choose another game.';

function isCloudUserLockedByMatch(params: {
  lockDoc: admin.firestore.DocumentSnapshot | null;
  activeLockMatchDoc: admin.firestore.DocumentSnapshot | null;
  blockingDocs: admin.firestore.QueryDocumentSnapshot[];
  now: number;
}): boolean {
  const { lockDoc, activeLockMatchDoc, blockingDocs, now } = params;
  const evidenceWaitStatuses: string[] = [
    MATCH_STATUSES.MATCH_COMPLETED,
    MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
    MATCH_STATUSES.EVIDENCE_SUBMITTED,
    MATCH_STATUSES.AWAITING_DEADLINE,
  ];
  const isDocBlocking = (d?: admin.firestore.DocumentData): boolean => {
    if (!d) return false;
    if (d.settled === true || d.decisionFinalized === true || FINALIZED_STATUSES.includes(d.status)) return false;
    if (evidenceWaitStatuses.includes(d.status)) return false;
    if (d.evidenceDeadlineAt && Number(d.evidenceDeadlineAt) <= now) return false;
    return BLOCKING_MATCH_STATUSES.includes(d.status);
  };

  if (blockingDocs.some((doc) => isDocBlocking(doc.data()))) return true;
  if (!lockDoc || !lockDoc.exists) return false;
  const lockData = lockDoc.data()!;
  if (!['LOCKED', 'MATCHING', 'MATCHED'].includes(lockData.lockStatus)) return false;
  if (lockData.activeMatchId && activeLockMatchDoc) {
    if (activeLockMatchDoc.exists) {
      return isDocBlocking(activeLockMatchDoc.data());
    }
    return true;
  }
  return true;
}

export const createPublicListing = onCall(async (request) => {
  const userId = request.auth?.uid;
  if (!userId) throw new HttpsError('unauthenticated', 'Authentication required.');

  const entryFee = Number(request.data?.entryFee);
  if (!Number.isInteger(entryFee) || entryFee < 10 || entryFee > MAX_GAME_AMOUNT) {
    throw new HttpsError('invalid-argument', 'Entry fee must be an integer between 10 and 9,999,999.');
  }

  const rawGameMode = request.data?.gameMode;
  if (!isValidGameMode(rawGameMode)) {
    throw new HttpsError('invalid-argument', 'Valid gameMode ("CLASSIC" or "ONE_KILL") is required.');
  }
  const gameMode = rawGameMode;
  const roomCodeWarningConfirmed = Boolean(request.data?.roomCodeWarningConfirmed);
  if (!roomCodeWarningConfirmed) {
    throw new HttpsError(
      'failed-precondition',
      `You must confirm the ${gameMode === GAME_MODES.ONE_KILL ? '1 Kill Ludo' : 'Ludo Classic'} room-code warning before publishing.`
    );
  }

  const roomCheck = validateRoomCode(request.data?.roomCode);
  if (!roomCheck.valid) {
    throw new HttpsError('invalid-argument', roomCheck.error || 'Valid Ludo King room code required.');
  }

  const now = getServerNowMs();

  return await db.runTransaction(async (tx) => {
    const settingsRef = db.collection('settings').doc('platform');
    const userRef = db.collection('users').doc(userId);
    const lockRef = getMatchmakingLockRef(userId);
    const [settingsDoc, userDoc, lockDoc, openSnap, mADocs, mBDocs] = await Promise.all([
      tx.get(settingsRef),
      tx.get(userRef),
      tx.get(lockRef),
      tx.get(db.collection('publicGames').where('creatorId', '==', userId).where('status', 'in', OPEN_LISTING_STATUSES)),
      tx.get(db.collection('matches').where('playerA', '==', userId).where('status', 'in', BLOCKING_MATCH_STATUSES)),
      tx.get(db.collection('matches').where('playerB', '==', userId).where('status', 'in', BLOCKING_MATCH_STATUSES)),
    ]);

    if (!userDoc.exists) throw new HttpsError('not-found', 'User profile not found.');

    const platformSettings = settingsDoc.exists ? settingsDoc.data() : undefined;
    if (platformSettings?.maintenanceMode || platformSettings?.emergencyFreezes?.platform || platformSettings?.emergencyFreezes?.matches) {
      throw new HttpsError('unavailable', 'Matchmaking is temporarily paused.');
    }

    const activeLockMatchId = lockDoc.exists ? lockDoc.data()?.activeMatchId : null;
    const expiredDocs = openSnap.docs.filter((d) => d.data().expiresAt && Number(d.data().expiresAt) <= now);

    const [activeLockMatchDoc, ...expiredRefundDocs] = await Promise.all([
      activeLockMatchId ? tx.get(db.collection('matches').doc(activeLockMatchId)) : Promise.resolve(null),
      ...expiredDocs.map((d) => tx.get(db.collection('coinTransactions').doc(`TX_REFUND_${d.id}`))),
    ]);

    if (
      isCloudUserLockedByMatch({
        lockDoc,
        activeLockMatchDoc,
        blockingDocs: [...mADocs.docs, ...mBDocs.docs],
        now,
      })
    ) {
      throw new HttpsError('failed-precondition', 'Finish your active match before creating a new listing.');
    }

    const userData = userDoc.data()!;
    let expiredRefund = 0;
    expiredDocs.forEach((doc, idx) => {
      const d = doc.data();
      const f = Number(d.entryFee || 0);
      if (d.coinsLocked !== false && f > 0 && !expiredRefundDocs[idx]?.exists) expiredRefund += f;
    });

    const availableBal = Number(userData.balance || 0) + expiredRefund;
    if (availableBal <= 0 || availableBal < entryFee) {
      throw new HttpsError(
        'failed-precondition',
        availableBal < 0
          ? `Outstanding penalty debt of ${Math.abs(availableBal)} coins must be cleared before creating a match.`
          : `Insufficient balance. You need ${entryFee} coins.`
      );
    }

    let runningBal = Number(userData.balance || 0);
    let runningLocked = Number(userData.lockedBalance || 0);

    expiredDocs.forEach((doc, idx) => {
      const d = doc.data();
      const f = Number(d.entryFee || 0);
      const expiredGameMode = getVerifiedGameMode(d.gameMode);
      if (d.coinsLocked !== false && f > 0 && !expiredRefundDocs[idx]?.exists) {
        const before = runningBal;
        runningBal += f;
        runningLocked = Math.max(0, runningLocked - f);
        tx.set(db.collection('coinTransactions').doc(`TX_REFUND_${doc.id}`), {
          id: `TX_REFUND_${doc.id}`,
          userId,
          type: 'GAME_EXPIRED_REFUND',
          amount: f,
          balanceBefore: before,
          balanceAfter: runningBal,
          referenceId: doc.id,
          ...(expiredGameMode ? { gameMode: expiredGameMode } : {}),
          createdAt: now,
          status: 'COMPLETED',
        });
      }
      tx.update(doc.ref, { status: 'EXPIRED', coinsLocked: false, expiredAt: now, updatedAt: now });
      tx.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(doc.id));
      writeTxNotification(tx, {
        userId,
        recipientRole: 'USER',
        type: 'LISTING_EXPIRED',
        title: 'Listing Expired',
        message: 'Your public game listing has expired.',
        metadata: { listingId: doc.id, gameMode: expiredGameMode },
      }, now);
    });

    const newBalance = runningBal - entryFee;
    const newLocked = runningLocked + entryFee;
    tx.update(userRef, { balance: newBalance, lockedBalance: newLocked });

    const { poolAmount, platformFee, winnerPrize } = computePayoutDetails({ entryAmount: entryFee }, platformSettings);
    const expirationMinutes = Number(platformSettings?.publicGameExpirationMinutes || 10);
    const gameId = makeTxId('G');

    tx.set(db.collection('coinTransactions').doc(`TX_LOCK_${gameId}`), {
      id: `TX_LOCK_${gameId}`,
      userId,
      type: 'GAME_CREATE_LOCK',
      amount: -entryFee,
      balanceBefore: runningBal,
      balanceAfter: newBalance,
      referenceId: gameId,
      gameMode,
      description: `Entry coins reserved for Public Listing ${gameId}`,
      createdAt: now,
      status: 'COMPLETED',
    });

    const gameDocData = {
      gameId,
      listingId: gameId,
      creatorId: userId,
      creatorName: userData.displayName || userData.phoneNumber || 'Player',
      gameMode,
      gameModeVerified: true,
      gameModeStatus: 'VERIFIED',
      gameModeNeedsAdminReview: false,
      entryFee,
      feePerPlayer: Math.floor(platformFee / 2),
      potentialTotalStack: poolAmount,
      potentialPlatformFee: platformFee,
      potentialWinnerPrize: winnerPrize,
      status: 'OPEN',
      createdAt: now,
      updatedAt: now,
      expiresAt: now + expirationMinutes * 60 * 1000,
      joinedBy: null,
      joinedByName: null,
      joinedAt: null,
      matchId: null,
      roomCode: null,
      hasRoomCode: true,
      roomCodeWarningConfirmed: true,
      roomCodeWarningConfirmedAt: now,
      coinsLocked: true,
    };

    tx.set(db.collection('publicGames').doc(gameId), gameDocData);
    tx.set(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(gameId), {
      gameId,
      creatorId: userId,
      gameMode,
      roomCode: roomCheck.code,
      createdAt: now,
    });

    return { success: true, game: gameDocData };
  });
});

export const joinPublicListing = onCall(async (request) => {
  const joinerId = request.auth?.uid;
  if (!joinerId) throw new HttpsError('unauthenticated', 'Authentication required.');

  const gameId = String(request.data?.gameId || '').trim();
  if (!gameId) throw new HttpsError('invalid-argument', 'gameId is required.');

  const now = getServerNowMs();

  let result;
  try {
    result = await db.runTransaction(async (tx) => {
      const settingsRef = db.collection('settings').doc('platform');
      const listingRef = db.collection('publicGames').doc(gameId);
      const secretRef = db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(gameId);
      const joinerRef = db.collection('users').doc(joinerId);
      const joinerLockRef = getMatchmakingLockRef(joinerId);

      const [settingsDoc, listingDoc, secretDoc, joinerDoc, joinerLockDoc, joinerOpenSnap, jMA, jMB] =
        await Promise.all([
          tx.get(settingsRef),
          tx.get(listingRef),
          tx.get(secretRef),
          tx.get(joinerRef),
          tx.get(joinerLockRef),
          tx.get(db.collection('publicGames').where('creatorId', '==', joinerId).where('status', 'in', OPEN_LISTING_STATUSES)),
          tx.get(db.collection('matches').where('playerA', '==', joinerId).where('status', 'in', BLOCKING_MATCH_STATUSES)),
          tx.get(db.collection('matches').where('playerB', '==', joinerId).where('status', 'in', BLOCKING_MATCH_STATUSES)),
        ]);

      const platformSettings = settingsDoc.exists ? settingsDoc.data() : undefined;
      if (platformSettings?.maintenanceMode || platformSettings?.emergencyFreezes?.platform || platformSettings?.emergencyFreezes?.matches) {
        throw new HttpsError('unavailable', 'Matchmaking is temporarily paused.');
      }

      if (!listingDoc.exists) throw new HttpsError('not-found', 'Listing not found.');
      const listingData = listingDoc.data()!;
      const creatorId = String(listingData.creatorId || '');
      const expectedGameMode = request.data?.expectedGameMode;
      if (!isValidGameMode(expectedGameMode)) {
        throw new HttpsError('invalid-argument', 'Valid expectedGameMode ("CLASSIC" or "ONE_KILL") is required.');
      }
      if (isRecordAmbiguousGameMode(listingData)) {
        throw new HttpsError(
          'failed-precondition',
          'This listing gameMode is missing or unverified and requires Admin review before joining.'
        );
      }
      const listingGameMode = listingData.gameMode as GameMode;
      const roomCodeWarningConfirmed = Boolean(request.data?.roomCodeWarningConfirmed);

      if (expectedGameMode !== listingGameMode) {
        throw new HttpsError(
          'failed-precondition',
          `Game mode mismatch. This listing belongs to ${
            listingGameMode === GAME_MODES.ONE_KILL ? '1 Kill Ludo' : 'Ludo Classic'
          }.`
        );
      }

      if (PAIRED_LISTING_STATUSES.includes(listingData.status) && listingData.joinedBy === joinerId && listingData.matchId) {
        return { success: true, idempotent: true, matchId: listingData.matchId, gameMode: listingGameMode, status: MATCH_STATUSES.ROOM_CODE_SUBMITTED, needsCleanup: false };
      }
      if (creatorId === joinerId) throw new HttpsError('invalid-argument', 'You cannot join your own game.');
      if (!joinerDoc.exists) throw new HttpsError('not-found', 'Joiner not found.');

      const creatorRef = db.collection('users').doc(creatorId);
      const creatorLockRef = getMatchmakingLockRef(creatorId);
      const joinerActiveMatchId = joinerLockDoc.exists ? joinerLockDoc.data()?.activeMatchId : null;

      const [creatorDoc, creatorLockDoc, creatorOpenSnap, cMA, cMB, jActiveDoc] = await Promise.all([
        tx.get(creatorRef),
        tx.get(creatorLockRef),
        tx.get(db.collection('publicGames').where('creatorId', '==', creatorId).where('status', 'in', OPEN_LISTING_STATUSES)),
        tx.get(db.collection('matches').where('playerA', '==', creatorId).where('status', 'in', BLOCKING_MATCH_STATUSES)),
        tx.get(db.collection('matches').where('playerB', '==', creatorId).where('status', 'in', BLOCKING_MATCH_STATUSES)),
        joinerActiveMatchId ? tx.get(db.collection('matches').doc(joinerActiveMatchId)) : Promise.resolve(null),
      ]);

      const creatorActiveMatchId = creatorLockDoc.exists ? creatorLockDoc.data()?.activeMatchId : null;
      const otherAll = [...creatorOpenSnap.docs, ...joinerOpenSnap.docs].filter((d) => d.id !== gameId);
      const inlineCancel = otherAll.slice(0, MAX_INLINE_CANCEL_LISTINGS);
      const overflowCancel = otherAll.slice(MAX_INLINE_CANCEL_LISTINGS);

      const [cActiveDoc, ...refundDocs] = await Promise.all([
        creatorActiveMatchId ? tx.get(db.collection('matches').doc(creatorActiveMatchId)) : Promise.resolve(null),
        ...inlineCancel.map((d) => tx.get(db.collection('coinTransactions').doc(`TX_REFUND_${d.id}`))),
      ]);

      const creatorLocked = isCloudUserLockedByMatch({
        lockDoc: creatorLockDoc,
        activeLockMatchDoc: cActiveDoc,
        blockingDocs: [...cMA.docs, ...cMB.docs],
        now,
      });

      if (listingData.status === 'EXPIRED' || (listingData.expiresAt && Number(listingData.expiresAt) <= now)) {
        throw new HttpsError('failed-precondition', 'This game listing has expired.');
      }

      if (creatorLocked || !OPEN_LISTING_STATUSES.includes(listingData.status) || Boolean(listingData.joinedBy)) {
        throw new HttpsError('aborted', CREATOR_ALREADY_MATCHED_ERROR);
      }

      if (
        isCloudUserLockedByMatch({
          lockDoc: joinerLockDoc,
          activeLockMatchDoc: jActiveDoc,
          blockingDocs: [...jMA.docs, ...jMB.docs],
          now,
        })
      ) {
        throw new HttpsError('failed-precondition', 'You already have an active match in progress.');
      }

      if (!creatorDoc.exists) throw new HttpsError('not-found', 'Creator not found.');
      const entryFee = Number(listingData.entryFee);
      const creatorData = creatorDoc.data()!;
      const joinerData = joinerDoc.data()!;

      const joinerBal = Number(joinerData.balance || 0);
      if (joinerBal <= 0 || joinerBal < entryFee) {
        throw new HttpsError(
          'failed-precondition',
          joinerBal < 0
            ? `Outstanding penalty debt of ${Math.abs(joinerBal)} coins must be cleared before joining a match.`
            : `Insufficient balance. You need ${entryFee} coins.`
        );
      }
      const creatorBal = Number(creatorData.balance || 0);
      if (listingData.coinsLocked !== true && (creatorBal <= 0 || creatorBal < entryFee)) {
        throw new HttpsError('failed-precondition', 'Creator no longer has sufficient balance.');
      }

      const matchId = makeTxId('M');
      const creatorName = listingData.creatorName || creatorData.displayName || 'Creator';
      const joinerName = joinerData.displayName || joinerData.phoneNumber || 'Player';
      const roomCode = secretDoc.exists ? secretDoc.data()?.roomCode || null : null;
      const roomValid = validateRoomCode(roomCode);

      let cBal = Number(creatorData.balance || 0);
      let cLocked = Number(creatorData.lockedBalance || 0);
      if (listingData.coinsLocked !== true) {
        cBal -= entryFee;
        cLocked += entryFee;
      }

      let jBal = Number(joinerData.balance || 0);
      let jLocked = Number(joinerData.lockedBalance || 0);
      const jBefore = jBal;
      jBal -= entryFee;
      jLocked += entryFee;

      tx.set(db.collection('coinTransactions').doc(`TX_MATCH_JOIN_${matchId}_${joinerId}`), {
        id: `TX_MATCH_JOIN_${matchId}_${joinerId}`,
        userId: joinerId,
        type: 'MATCH_JOIN_LOCK',
        amount: -entryFee,
        balanceBefore: jBefore,
        balanceAfter: jBal,
        referenceId: gameId,
        matchId,
        gameMode: listingGameMode,
        createdAt: now,
        status: 'COMPLETED',
      });

      let cancelledC = 0;
      let cancelledJ = 0;

      inlineCancel.forEach((doc, idx) => {
        const d = doc.data();
        const fee = Number(d.entryFee || 0);
        const cancelledMode = getVerifiedGameMode(d.gameMode);
        const refundDoc = refundDocs[idx];
        const canRefund = d.coinsLocked !== false && fee > 0 && !refundDoc?.exists;
        if (d.creatorId === creatorId) {
          cancelledC += 1;
          if (canRefund) {
            const before = cBal;
            cBal += fee;
            cLocked = Math.max(0, cLocked - fee);
            tx.set(db.collection('coinTransactions').doc(`TX_REFUND_${doc.id}`), {
              id: `TX_REFUND_${doc.id}`,
              userId: creatorId,
              type: 'GAME_AUTO_CANCEL_REFUND',
              amount: fee,
              balanceBefore: before,
              balanceAfter: cBal,
              referenceId: doc.id,
              matchId,
              ...(cancelledMode ? { gameMode: cancelledMode } : {}),
              createdAt: now,
              status: 'COMPLETED',
            });
          }
        } else {
          cancelledJ += 1;
          if (canRefund) {
            const before = jBal;
            jBal += fee;
            jLocked = Math.max(0, jLocked - fee);
            tx.set(db.collection('coinTransactions').doc(`TX_REFUND_${doc.id}`), {
              id: `TX_REFUND_${doc.id}`,
              userId: joinerId,
              type: 'GAME_AUTO_CANCEL_REFUND',
              amount: fee,
              balanceBefore: before,
              balanceAfter: jBal,
              referenceId: doc.id,
              matchId,
              ...(cancelledMode ? { gameMode: cancelledMode } : {}),
              createdAt: now,
              status: 'COMPLETED',
            });
          }
        }
        tx.update(doc.ref, {
          status: 'CANCELLED',
          cancelledReason: 'ENTERED_OTHER_MATCH',
          cancelledAtMatchId: matchId,
          coinsLocked: false,
          coinsReleased: true,
          cancelledAt: now,
          updatedAt: now,
        });
        tx.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(doc.id));
      });

      if (listingData.coinsLocked !== true || cancelledC > 0) {
        tx.update(creatorRef, { balance: cBal, lockedBalance: cLocked });
      }
      tx.update(joinerRef, { balance: jBal, lockedBalance: jLocked });

      tx.set(creatorLockRef, { userId: creatorId, activeListingId: gameId, activeMatchId: matchId, lockStatus: 'MATCHED', lockedAt: now, updatedAt: now });
      tx.set(joinerLockRef, { userId: joinerId, activeListingId: gameId, activeMatchId: matchId, lockStatus: 'MATCHED', lockedAt: now, updatedAt: now });

      const matchStatus = roomValid.valid ? MATCH_STATUSES.ROOM_CODE_SUBMITTED : MATCH_STATUSES.WAITING_FOR_ROOM_CODE;
      tx.set(db.collection('matches').doc(matchId), {
        matchId,
        publicGameId: gameId,
        gameMode: listingGameMode,
        gameModeVerified: true,
        gameModeStatus: 'VERIFIED',
        gameModeNeedsAdminReview: false,
        playerA: creatorId,
        playerAName: creatorName,
        playerB: joinerId,
        playerBName: joinerName,
        entryAmount: entryFee,
        poolAmount: listingData.potentialTotalStack,
        winnerPrize: listingData.potentialWinnerPrize,
        platformFee: listingData.potentialPlatformFee,
        status: matchStatus,
        resultStatus: 'PENDING',
        roomCodeWarningConfirmedByCreator: listingGameMode === GAME_MODES.ONE_KILL ? Boolean(listingData.roomCodeWarningConfirmed) : false,
        roomCodeWarningConfirmedByJoiner: listingGameMode === GAME_MODES.ONE_KILL ? Boolean(request.data?.roomCodeWarningConfirmed) : false,
        roomCode: roomValid.valid ? roomValid.code : null,
        roomCodeSubmittedAt: roomValid.valid ? secretDoc.data()?.createdAt || now : null,
        roomCodeSubmittedBy: roomValid.valid ? creatorId : null,
        roomCodeHistory: roomValid.valid
          ? [{ roomCode: roomValid.code, previousRoomCode: null, action: 'SUBMITTED', submittedBy: creatorId, submittedByName: creatorName, submittedByRole: 'CREATOR', timestamp: now }]
          : [],
        statusHistory: [
          { status: MATCH_STATUSES.MATCH_READY, changedBy: joinerId, timestamp: now },
          { status: matchStatus, changedBy: roomValid.valid ? creatorId : joinerId, timestamp: now },
        ],
        matchedAt: now,
        matchReadyAt: now,
        createdAt: now,
      });

      if (secretDoc.exists) tx.delete(secretRef);
      tx.update(listingRef, {
        status: 'MATCHED',
        joinedBy: joinerId,
        joinedByName: joinerName,
        joinedAt: now,
        matchedAt: now,
        matchId,
        updatedAt: now,
      });

      if (overflowCancel.length > 0) {
        tx.set(db.collection(MATCHMAKING_CLEANUPS_COLLECTION).doc(matchId), {
          matchId,
          userIds: [creatorId, joinerId],
          excludeListingId: gameId,
          status: 'PENDING',
          createdAt: now,
          updatedAt: now,
        });
      }

      for (const uid of [creatorId, joinerId]) {
        writeTxNotification(tx, {
          userId: uid,
          recipientRole: 'USER',
          type: 'MATCH_CONFIRMED',
          title: '🎮 Match Confirmed!',
          message: 'You have successfully matched with another player.',
          matchId,
          metadata: { gameMode: listingGameMode },
        }, now);
      }
      if (cancelledC > 0) {
        writeTxNotification(tx, {
          userId: creatorId,
          recipientRole: 'USER',
          type: 'LISTING_AUTO_CANCELLED',
          title: 'Other Listings Cancelled',
          message: 'Your other public listings have been cancelled because you entered a match.',
          matchId,
          metadata: { gameMode: listingGameMode },
        }, now);
      }
      if (cancelledJ > 0) {
        writeTxNotification(tx, {
          userId: joinerId,
          recipientRole: 'USER',
          type: 'LISTING_AUTO_CANCELLED',
          title: 'Other Listings Cancelled',
          message: 'Your other public listings have been cancelled because you entered a match.',
          matchId,
          metadata: { gameMode: listingGameMode },
        }, now);
      }

      return { success: true, idempotent: false, matchId, status: matchStatus, needsCleanup: overflowCancel.length > 0 };
    });
  } catch (err: any) {
    if (err instanceof HttpsError && err.code === 'aborted') {
      const nRef = db.collection('notifications').doc();
      await nRef.set({
        id: nRef.id,
        userId: joinerId,
        recipientRole: 'USER',
        type: 'JOIN_REJECTED',
        title: 'Game No Longer Available',
        message: 'This game is no longer available. The creator has already matched with another player.',
        matchId: null,
        read: false,
        createdAt: now,
      }).catch(() => {});
    }
    throw err;
  }

  return result;
});

export const cancelPublicListing = onCall(async (request) => {
  const userId = request.auth?.uid;
  if (!userId) throw new HttpsError('unauthenticated', 'Authentication required.');
  const gameId = String(request.data?.gameId || '').trim();
  const expectedGameMode = request.data?.expectedGameMode;
  if (!gameId) throw new HttpsError('invalid-argument', 'gameId is required.');
  if (!isValidGameMode(expectedGameMode)) {
    throw new HttpsError('invalid-argument', 'Valid expectedGameMode ("CLASSIC" or "ONE_KILL") is required.');
  }

  const now = getServerNowMs();
  return await db.runTransaction(async (tx) => {
    const gameRef = db.collection('publicGames').doc(gameId);
    const refundRef = db.collection('coinTransactions').doc(`TX_REFUND_${gameId}`);
    const userRef = db.collection('users').doc(userId);
    const [gameDoc, refundDoc, userDoc] = await Promise.all([tx.get(gameRef), tx.get(refundRef), tx.get(userRef)]);

    if (!gameDoc.exists) throw new HttpsError('not-found', 'Listing not found.');
    const g = gameDoc.data()!;
    if (g.creatorId !== userId) throw new HttpsError('permission-denied', 'You can only cancel your own listings.');
    const gameMode = assertExpectedMatchMode(g, expectedGameMode);
    if (g.status === 'CANCELLED' && g.coinsLocked === false) return { success: true, alreadyCancelled: true, refundedAmount: 0 };
    if (![...OPEN_LISTING_STATUSES, 'CLEANUP_PENDING'].includes(g.status)) {
      throw new HttpsError('failed-precondition', `Cannot cancel listing in status ${g.status}.`);
    }

    const entryFee = Number(g.entryFee || 0);
    let refundedAmount = 0;
    if (g.coinsLocked !== false && entryFee > 0 && !refundDoc.exists && userDoc.exists) {
      const prev = Number(userDoc.data()!.balance || 0);
      const next = prev + entryFee;
      refundedAmount = entryFee;
      tx.update(userRef, { balance: next, lockedBalance: Math.max(0, Number(userDoc.data()!.lockedBalance || 0) - entryFee) });
      tx.set(refundRef, {
        id: refundRef.id,
        userId,
        type: 'GAME_CANCEL_REFUND',
        amount: entryFee,
        balanceBefore: prev,
        balanceAfter: next,
        referenceId: gameId,
        gameMode,
        createdAt: now,
        status: 'COMPLETED',
      });
    }
    tx.update(gameRef, { status: 'CANCELLED', cancelledReason: 'USER_CANCELLED', coinsLocked: false, coinsReleased: true, cancelledAt: now, updatedAt: now });
    tx.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(gameId));
    return { success: true, alreadyCancelled: false, refundedAmount };
  });
});

export const processMatchmakingCleanup = onDocumentCreated('matchmakingCleanups/{matchId}', async (event) => {
  const snap = event.data;
  if (!snap) return;
  const matchId = event.params.matchId;
  const job = snap.data();
  if (job.status === 'COMPLETED') return;
  const userIds: string[] = Array.isArray(job.userIds) ? job.userIds : [];
  const excludeListingId: string | undefined = job.excludeListingId;
  const now = getServerNowMs();
  let totalCleaned = 0;

  for (const uid of userIds) {
    let more = true;
    while (more) {
      const count = await db.runTransaction(async (tx) => {
        const qSnap = await tx.get(
          db.collection('publicGames').where('creatorId', '==', uid).where('status', 'in', [...OPEN_LISTING_STATUSES, 'CLEANUP_PENDING']).limit(40)
        );
        const targets = qSnap.docs.filter((d) => d.id !== excludeListingId);
        if (targets.length === 0) return 0;
        const userRef = db.collection('users').doc(uid);
        const [uDoc, ...rDocs] = await Promise.all([
          tx.get(userRef),
          ...targets.map((d) => tx.get(db.collection('coinTransactions').doc(`TX_REFUND_${d.id}`))),
        ]);
        let bal = uDoc.exists ? Number(uDoc.data()?.balance || 0) : 0;
        let locked = uDoc.exists ? Number(uDoc.data()?.lockedBalance || 0) : 0;
        let updated = false;
        targets.forEach((doc, idx) => {
          const d = doc.data();
          const fee = Number(d.entryFee || 0);
          if (d.coinsLocked !== false && fee > 0 && !rDocs[idx]?.exists && uDoc.exists) {
            const prev = bal;
            bal += fee;
            locked = Math.max(0, locked - fee);
            updated = true;
            const dMode = getVerifiedGameMode(d.gameMode);
            tx.set(db.collection('coinTransactions').doc(`TX_REFUND_${doc.id}`), {
              id: `TX_REFUND_${doc.id}`,
              userId: uid,
              type: 'GAME_AUTO_CANCEL_REFUND',
              amount: fee,
              balanceBefore: prev,
              balanceAfter: bal,
              referenceId: doc.id,
              matchId,
              ...(dMode ? { gameMode: dMode } : {}),
              createdAt: now,
              status: 'COMPLETED',
            });
          }
          tx.update(doc.ref, { status: 'CANCELLED', cancelledReason: 'ENTERED_OTHER_MATCH', cancelledAtMatchId: matchId, coinsLocked: false, coinsReleased: true, cancelledAt: d.cancelledAt || now, updatedAt: now });
          tx.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(doc.id));
        });
        if (updated && uDoc.exists) tx.update(userRef, { balance: bal, lockedBalance: locked });
        return targets.length;
      });
      totalCleaned += count;
      more = count >= 39;
    }
  }
  await snap.ref.update({ status: 'COMPLETED', cleanedCount: totalCleaned, completedAt: now, updatedAt: now });
});

export const processExpiredPublicListings = onSchedule('every 1 minutes', async () => {
  const now = getServerNowMs();
  const expiredSnap = await db
    .collection('publicGames')
    .where('status', 'in', OPEN_LISTING_STATUSES)
    .where('expiresAt', '<=', now)
    .limit(50)
    .get();

  await Promise.allSettled(
    expiredSnap.docs.map((doc) =>
      db.runTransaction(async (tx) => {
        const freshDoc = await tx.get(doc.ref);
        if (!freshDoc.exists) return;
        const g = freshDoc.data()!;
        if (!OPEN_LISTING_STATUSES.includes(g.status) || !g.expiresAt || Number(g.expiresAt) > now) return;
        const refundRef = db.collection('coinTransactions').doc(`TX_REFUND_${doc.id}`);
        const userRef = db.collection('users').doc(g.creatorId);
        const [refundDoc, userDoc] = await Promise.all([tx.get(refundRef), tx.get(userRef)]);
        const entryFee = Number(g.entryFee || 0);
        const gMode = getVerifiedGameMode(g.gameMode);
        if (g.coinsLocked !== false && entryFee > 0 && !refundDoc.exists && userDoc.exists) {
          const prev = Number(userDoc.data()!.balance || 0);
          const next = prev + entryFee;
          tx.update(userRef, { balance: next, lockedBalance: Math.max(0, Number(userDoc.data()!.lockedBalance || 0) - entryFee) });
          tx.set(refundRef, {
            id: refundRef.id,
            userId: g.creatorId,
            type: 'GAME_EXPIRED_REFUND',
            amount: entryFee,
            balanceBefore: prev,
            balanceAfter: next,
            referenceId: doc.id,
            ...(gMode ? { gameMode: gMode } : {}),
            createdAt: now,
            status: 'COMPLETED',
          });
        }
        tx.update(doc.ref, { status: 'EXPIRED', coinsLocked: false, coinsReleased: true, expiredAt: now, updatedAt: now });
        tx.delete(db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(doc.id));
        writeTxNotification(tx, {
          userId: g.creatorId,
          recipientRole: 'USER',
          type: 'LISTING_EXPIRED',
          title: 'Listing Expired',
          message: 'Your public game listing has expired.',
          metadata: { listingId: doc.id, gameMode: gMode },
        }, now);
      })
    )
  );
});

// =========================================================================
// 6. 1 Kill Mode Wrong-Mode Report & Admin Resolution Callables
// =========================================================================
export const submitOneKillWrongModeReport = onCall(async (request) => {
  const reporterId = request.auth?.uid;
  if (!reporterId) throw new HttpsError('unauthenticated', 'Authentication required.');

  const matchId = String(request.data?.matchId || '').trim();
  const screenshotUrl = String(request.data?.screenshotUrl || '').trim();
  const cloudinaryPublicId = request.data?.cloudinaryPublicId ? String(request.data.cloudinaryPublicId) : null;
  const fileHash = request.data?.fileHash ? String(request.data.fileHash) : null;
  const description = String(request.data?.description || '').trim();

  if (!matchId || !screenshotUrl) {
    throw new HttpsError('invalid-argument', 'matchId and screenshotUrl are required.');
  }

  const now = getServerNowMs();
  const reportId = `RPT_${matchId}_${reporterId}`;

  return await db.runTransaction(async (tx) => {
    const matchRef = db.collection('matches').doc(matchId);
    const reportRef = db.collection(MATCH_REPORTS_COLLECTION).doc(reportId);
    const reporterRef = db.collection('users').doc(reporterId);

    const [matchDoc, existingReportDoc, reporterDoc] = await Promise.all([
      tx.get(matchRef),
      tx.get(reportRef),
      tx.get(reporterRef),
    ]);

    if (!matchDoc.exists) throw new HttpsError('not-found', 'Match not found.');
    const m = matchDoc.data()!;
    const mode = assertExpectedMatchMode(m, request.data?.expectedGameMode ?? GAME_MODES.ONE_KILL);
    if (mode !== GAME_MODES.ONE_KILL) {
      throw new HttpsError('failed-precondition', 'Reports only allowed on 1 Kill Ludo matches.');
    }
    const isA = m.playerA === reporterId;
    const isB = m.playerB === reporterId;
    if (!isA && !isB) throw new HttpsError('permission-denied', 'Participants only.');
    const opponentId = isA ? m.playerB : m.playerA;
    if (!opponentId || !m.roomCode) {
      throw new HttpsError('failed-precondition', 'Opponent and room code required.');
    }
    if (FINALIZED_STATUSES.includes(m.status) || m.settled === true || m.wrongModeDisputeOutcome === 'VERIFIED') {
      throw new HttpsError('failed-precondition', 'Match already finalized.');
    }
    if (existingReportDoc.exists) {
      const ed = existingReportDoc.data()!;
      if (!(ed.status === REPORT_STATUSES.INSUFFICIENT_EVIDENCE && ed.additionalEvidenceRequested === true)) {
        throw new HttpsError('already-exists', 'Duplicate wrong-mode report.');
      }
    }

    const rName = reporterDoc.data()?.displayName || (isA ? m.playerAName : m.playerBName) || 'Player';
    const oName = (isA ? m.playerBName : m.playerAName) || 'Opponent';
    const preStatus = m.preReportStatus && m.preReportStatus !== MATCH_STATUSES.DISPUTED
      ? m.preReportStatus
      : m.status !== MATCH_STATUSES.DISPUTED ? m.status : MATCH_STATUSES.ROOM_CODE_SUBMITTED;

    const payload = {
      reportId,
      matchId,
      gameMode: GAME_MODES.ONE_KILL,
      reporterId,
      reporterName: rName,
      reporterRole: isA ? 'playerA' : 'playerB',
      reportedUserId: opponentId,
      reportedUserName: oName,
      roomCode: m.roomCode,
      roomCodeSubmittedBy: m.roomCodeSubmittedBy || m.playerA || null,
      entryAmount: Number(m.entryAmount || 0),
      screenshotUrl,
      cloudinaryPublicId,
      fileHash,
      description,
      reason: 'WRONG_GAME_MODE_CLASSIC_CODE_IN_ONE_KILL',
      status: REPORT_STATUSES.PENDING_ADMIN_REVIEW,
      penaltyApplied: false,
      penaltyAmount: 0,
      preReportStatus: preStatus,
      createdAt: existingReportDoc.exists ? existingReportDoc.data()?.createdAt || now : now,
      updatedAt: now,
    };

    tx.set(reportRef, payload);
    const prevHist = Array.isArray(m.statusHistory) ? m.statusHistory : [];
    tx.update(matchRef, {
      status: MATCH_STATUSES.DISPUTED,
      frozen: true,
      frozenAt: m.frozenAt || now,
      frozenBy: 'WRONG_MODE_REPORT',
      requiresAdminReview: true,
      wasDisputed: true,
      preReportStatus: preStatus,
      wrongModeReportId: m.wrongModeReportId || reportId,
      wrongModeReportedAt: m.wrongModeReportedAt || now,
      wrongModeReportedBy: m.wrongModeReportedBy || reporterId,
      wrongModeDisputeOutcome: 'PENDING_ADMIN_REVIEW',
      statusHistory: [...prevHist, { status: MATCH_STATUSES.DISPUTED, changedBy: reporterId, reason: 'ONE_KILL_WRONG_MODE_REPORT', timestamp: now }],
      updatedAt: now,
    });

    writeTxNotification(tx, {
      recipientRole: 'ADMIN',
      type: 'ONE_KILL_REPORT_SUBMITTED',
      title: '1 Kill Wrong Mode Report Submitted',
      message: `${rName} reported ${oName} for Classic room code in Match ${matchId}.`,
      matchId,
      metadata: { reportId, gameMode: GAME_MODES.ONE_KILL },
    }, now);

    return { success: true, report: payload };
  });
});

export const resolveOneKillDispute = onCall(async (request) => {
  const admin = await requireAdminUid(request.auth?.uid);
  const reportId = String(request.data?.reportId || '').trim();
  const decision = String(request.data?.decision || '').trim();
  const adminNotes = String(request.data?.adminNotes || '').trim();
  if (!reportId || !decision) throw new HttpsError('invalid-argument', 'reportId and decision required.');

  const now = getServerNowMs();

  return await db.runTransaction(async (tx) => {
    const reportRef = db.collection(MATCH_REPORTS_COLLECTION).doc(reportId);
    const settingsRef = db.collection('settings').doc('platform');
    const [reportDoc, settingsDoc] = await Promise.all([tx.get(reportRef), tx.get(settingsRef)]);
    if (!reportDoc.exists) throw new HttpsError('not-found', 'Report not found.');

    const r = reportDoc.data()!;
    if (r.status === REPORT_STATUSES.VERIFIED || r.status === REPORT_STATUSES.REJECTED) {
      throw new HttpsError('already-exists', 'Report already resolved.');
    }

    const matchId = String(r.matchId || '');
    const matchRef = db.collection('matches').doc(matchId);
    const responsibleId = String(request.data?.responsibleUserId || r.reportedUserId || '');
    const penaltyTxId = `PENALTY_1KILL_${matchId}_${responsibleId}`;
    const adminPenaltyTxId = `PENALTY_ADMIN_${matchId.replace(/[^a-zA-Z0-9_-]/g, '_')}_${responsibleId}`;
    const [matchDoc, penaltyTxDoc, adminPenaltyTxDoc] = await Promise.all([
      tx.get(matchRef),
      tx.get(db.collection('coinTransactions').doc(penaltyTxId)),
      tx.get(db.collection('coinTransactions').doc(adminPenaltyTxId)),
    ]);

    if (!matchDoc.exists) throw new HttpsError('not-found', 'Match not found.');
    const m = matchDoc.data()!;
    if (isRecordAmbiguousGameMode(m) || m.gameMode !== GAME_MODES.ONE_KILL) {
      throw new HttpsError('failed-precondition', 'Not a verified 1 Kill match.');
    }

    if (decision === REPORT_STATUSES.VERIFIED) {
      const innocentId = responsibleId === m.playerA ? m.playerB : m.playerA;
      const payoutPolicy = request.data?.payoutPolicy === 'REFUND_INNOCENT_ONLY' ? 'REFUND_INNOCENT_ONLY' : 'AWARD_WINNER_PRIZE';
      const settleRes = await runAtomicSettlementInTx(tx, {
        matchRef,
        matchData: m,
        matchId,
        mode: payoutPolicy === 'REFUND_INNOCENT_ONLY' ? 'INNOCENT_REFUND' : 'WINNER',
        winnerId: innocentId,
        loserPenalty: {
          txId: penaltyTxId,
          amount: ONE_KILL_PENALTY_AMOUNT,
          txType: 'PENALTY_ONE_KILL_WRONG_MODE',
          description: `₹${ONE_KILL_PENALTY_AMOUNT} wrong mode penalty for 1 Kill Match ${matchId}`,
          alreadyApplied: Boolean(r.penaltyApplied || m.oneKillPenaltyApplied || penaltyTxDoc.exists || adminPenaltyTxDoc.exists),
        },
        actorId: admin.uid,
        reason: adminNotes || 'Verified wrong mode code in 1 Kill match',
        decisionMethod: 'ADMIN_ONE_KILL_WRONG_MODE_VERIFIED',
        finalMatchStatus: MATCH_STATUSES.ADMIN_RESOLVED,
        platformSettings: settingsDoc.exists ? settingsDoc.data() : undefined,
        now,
      });

      tx.update(reportRef, {
        status: REPORT_STATUSES.VERIFIED,
        responsibleUserId: responsibleId,
        innocentUserId: innocentId,
        penaltyApplied: true,
        penaltyAmount: settleRes.penaltyAppliedAmount || 0,
        penaltyShortfall: settleRes.penaltyShortfall || 0,
        penaltyTxId: settleRes.penaltyTxId || penaltyTxId,
        reviewedBy: admin.uid,
        reviewedByName: admin.name,
        reviewedAt: now,
        adminNotes,
        updatedAt: now,
      });
      return { success: true, decision, matchStatus: MATCH_STATUSES.ADMIN_RESOLVED };
    }

    if (decision === REPORT_STATUSES.REJECTED) {
      const restored = m.preReportStatus && !FINALIZED_STATUSES.includes(m.preReportStatus) ? m.preReportStatus : MATCH_STATUSES.ROOM_CODE_SUBMITTED;
      tx.update(reportRef, { status: REPORT_STATUSES.REJECTED, penaltyApplied: false, reviewedBy: admin.uid, reviewedAt: now, adminNotes, updatedAt: now });
      tx.update(matchRef, { status: restored, frozen: false, requiresAdminReview: false, wrongModeDisputeOutcome: REPORT_STATUSES.REJECTED, updatedAt: now });
      return { success: true, decision, matchStatus: restored };
    }

    if (decision === REPORT_STATUSES.INSUFFICIENT_EVIDENCE) {
      tx.update(reportRef, { status: REPORT_STATUSES.INSUFFICIENT_EVIDENCE, additionalEvidenceRequested: true, reviewedBy: admin.uid, reviewedAt: now, adminNotes, updatedAt: now });
      return { success: true, decision, matchStatus: MATCH_STATUSES.DISPUTED };
    }

    throw new HttpsError('invalid-argument', 'Invalid decision.');
  });
});
