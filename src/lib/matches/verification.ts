import crypto from 'crypto';
import {
  AUTO_SETTLE_MODES,
  AutoSettleMode,
  EVIDENCE_DEADLINE_ACTIVE_STATUSES,
  EVIDENCE_START_ALLOWED_STATUSES,
  EVIDENCE_UPLOAD_ALLOWED_STATUSES,
  EVIDENCE_WINDOW_MINUTES,
  EVIDENCE_WINDOW_MS,
  EvidenceSubmissionRecord,
  FINALIZED_MATCH_STATUSES,
  MATCH_REPORTS_COLLECTION,
  MATCH_STATUSES,
  REPORT_STATUSES,
  getVerifiedGameMode,
  isRecordAmbiguousGameMode,
  isValidGameMode,
  normalizeGameMode,
} from './constants';
import { EvidenceAntiFraudReport } from './antifraud';
import { writeNotificationInTransaction } from './notifications';
import { getUserMatchmakingLockRef, releaseUserMatchmakingLockInTx } from './matchmaking';
import { syncLiveMatchInTransaction } from './runningBattles';
import {
  calculateMatchFee,
  getFeeConfigFromPlatformSettings,
  roundCurrency2,
} from '@/lib/utils/fee';
import { processMatchReferralCommissionInTransaction } from '@/lib/referral/service';
import { DEFAULT_REFERRAL_SETTINGS } from '@/lib/referral/types';
import { applyWalletCredit, applyWalletPenalty } from '@/lib/wallet/balance';
import {
  PLATFORM_FEE_EARNINGS_COLLECTION,
  buildPlatformFeeEarningRecord,
  getPlatformFeeDocId,
} from '@/lib/admin/platformFees';

export const ADMIN_SETTLEMENT_ROLES = ['ADMIN', 'SUPER_ADMIN', 'REVIEWER', 'MODERATOR'];

export class MatchVerificationError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: number = 400, code: string = 'VERIFICATION_ERROR') {
    super(message);
    this.name = 'MatchVerificationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function isMockOpponent(id?: string | null): boolean {
  return !id || id.startsWith('MOCK_');
}

function makeTxId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

export function resolveAutoSettleMode(platformSettings?: any): AutoSettleMode {
  const raw =
    platformSettings?.resultVerification?.autoSettleMode ??
    platformSettings?.autoSettleMode;
  return raw === AUTO_SETTLE_MODES.AUTO_SETTLE
    ? AUTO_SETTLE_MODES.AUTO_SETTLE
    : AUTO_SETTLE_MODES.ADMIN_REVIEW;
}

function assertExpectedMatchGameMode(matchData: any, expectedGameMode?: unknown) {
  if (expectedGameMode === undefined || expectedGameMode === null) return;
  if (!isValidGameMode(expectedGameMode)) {
    throw new MatchVerificationError('Invalid game mode specified.', 400, 'INVALID_GAME_MODE');
  }
  if (isRecordAmbiguousGameMode(matchData)) {
    throw new MatchVerificationError(
      'This legacy match requires administrator game-mode verification.',
      409,
      'AMBIGUOUS_GAME_MODE'
    );
  }
  if (matchData.gameMode !== expectedGameMode) {
    throw new MatchVerificationError(
      `Game mode mismatch. This match belongs to ${matchData.gameMode}.`,
      409,
      'GAME_MODE_MISMATCH'
    );
  }
}

export function computeMatchPayoutDetails(matchData: any, platformSettings?: any) {
  const entryAmount = Number(matchData.entryAmount || matchData.entryFee || 0);
  const feeConfig = getFeeConfigFromPlatformSettings(platformSettings);
  const calculated = calculateMatchFee(entryAmount, 2, feeConfig);

  const poolAmount =
    typeof matchData.poolAmount === 'number' && matchData.poolAmount > 0
      ? matchData.poolAmount
      : calculated.totalStack;
  const originalPlatformFee =
    typeof matchData.originalPlatformFee === 'number' && matchData.originalPlatformFee >= 0
      ? matchData.originalPlatformFee
      : typeof matchData.platformFee === 'number' && matchData.platformFee >= 0
        ? matchData.platformFee
        : calculated.totalPlatformFee;
  const winnerPrize =
    typeof matchData.winnerPrize === 'number' && matchData.winnerPrize > 0
      ? matchData.winnerPrize
      : Math.max(0, roundCurrency2(poolAmount - originalPlatformFee));
  const feePercent =
    typeof matchData.feePercent === 'number' && Number.isFinite(matchData.feePercent)
      ? matchData.feePercent
      : poolAmount > 0 && originalPlatformFee >= 0
        ? roundCurrency2((originalPlatformFee / poolAmount) * 100)
        : calculated.feePercent;

  return {
    entryAmount,
    poolAmount,
    feePercent,
    platformFee: originalPlatformFee,
    originalPlatformFee,
    winnerPrize,
  };
}

/**
 * 1. Start synchronized 15-minute result screenshot submission window using trusted server time.
 */
export async function startResultSubmissionTimer(
  db: FirebaseFirestore.Firestore,
  params: {
    matchId: string;
    callerId: string;
    expectedGameMode?: unknown;
    now?: number;
  }
) {
  const now = params.now ?? Date.now();

  return await db.runTransaction(async (transaction) => {
    const matchRef = db.collection('matches').doc(params.matchId);
    const callerRef = db.collection('users').doc(params.callerId);

    const [matchDoc, callerDoc] = await Promise.all([
      transaction.get(matchRef),
      transaction.get(callerRef),
    ]);

    if (!matchDoc.exists) {
      throw new MatchVerificationError('Match not found', 404, 'MATCH_NOT_FOUND');
    }

    const matchData = matchDoc.data()!;
    assertExpectedMatchGameMode(matchData, params.expectedGameMode);
    const callerRole = callerDoc.exists ? callerDoc.data()?.role : undefined;
    const isAdmin = Boolean(callerRole && ADMIN_SETTLEMENT_ROLES.includes(callerRole));
    const isParticipant =
      matchData.playerA === params.callerId || matchData.playerB === params.callerId;

    if (!isAdmin && !isParticipant) {
      throw new MatchVerificationError('You are not a participant of this match.', 403, 'FORBIDDEN');
    }

    if (FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true) {
      throw new MatchVerificationError(
        `Match is already finalized (${matchData.status}).`,
        400,
        'ALREADY_FINALIZED'
      );
    }

    if (matchData.frozen === true) {
      throw new MatchVerificationError(
        'Match is currently frozen by admin.',
        409,
        'MATCH_FROZEN'
      );
    }

    if (!matchData.playerB || !matchData.roomCode) {
      throw new MatchVerificationError(
        'A joined opponent and valid Ludo King room code are required before marking the match completed.',
        400,
        'MATCH_NOT_STARTED'
      );
    }

    // Idempotent: if already started and active, do not reset or extend the 15-minute deadline
    if (
      matchData.evidenceDeadlineAt &&
      EVIDENCE_DEADLINE_ACTIVE_STATUSES.includes(matchData.status)
    ) {
      return {
        matchId: params.matchId,
        alreadyStarted: true,
        status: matchData.status,
        resultSubmissionStartedAt: matchData.resultSubmissionStartedAt,
        evidenceDeadlineAt: matchData.evidenceDeadlineAt,
        serverNow: now,
      };
    }

    if (!EVIDENCE_START_ALLOWED_STATUSES.includes(matchData.status)) {
      throw new MatchVerificationError(
        `Cannot start result evidence timer from status ${matchData.status}.`,
        400,
        'INVALID_STATUS'
      );
    }

    const startedAt = now;
    const deadlineAt = startedAt + EVIDENCE_WINDOW_MS;
    const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];

    transaction.update(matchRef, {
      status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
      matchCompletedAt: matchData.matchCompletedAt || startedAt,
      matchCompletedBy: matchData.matchCompletedBy || params.callerId,
      resultSubmissionStartedAt: startedAt,
      evidenceDeadlineAt: deadlineAt,
      evidenceWindowMs: EVIDENCE_WINDOW_MS,
      evidenceTimerStartedBy: params.callerId,
      resultStatus: 'EVIDENCE_SUBMISSION_OPEN',
      decisionFinalized: false,
      updatedAt: startedAt,
      statusHistory: [
        ...prevHistory,
        {
          status: MATCH_STATUSES.MATCH_COMPLETED,
          changedBy: params.callerId,
          timestamp: startedAt,
        },
        {
          status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
          changedBy: params.callerId,
          timestamp: startedAt,
          evidenceDeadlineAt: deadlineAt,
        },
      ],
    });
    syncLiveMatchInTransaction(
      db,
      transaction,
      params.matchId,
      { ...matchData, status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN, decisionFinalized: false, updatedAt: startedAt },
      { now: startedAt }
    );

    const participants = [matchData.playerA, matchData.playerB].filter(
      (id): id is string => Boolean(id && !isMockOpponent(id))
    );
    for (const uid of participants) {
      writeNotificationInTransaction(
        transaction,
        db,
        {
          userId: uid,
          recipientRole: 'USER',
          type: 'EVIDENCE_TIMER_STARTED',
          title: 'Match Completed — 7 Min Screenshot Window Open',
          message: `Upload your Ludo King result screenshot for Match ${matchData.matchId || params.matchId} within 7 minutes.`,
          matchId: params.matchId,
          metadata: {
            evidenceDeadlineAt: deadlineAt,
            startedBy: params.callerId,
            gameMode: getVerifiedGameMode(matchData.gameMode),
          },
        },
        startedAt
      );
    }

    return {
      matchId: params.matchId,
      alreadyStarted: false,
      status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
      resultSubmissionStartedAt: startedAt,
      evidenceDeadlineAt: deadlineAt,
      serverNow: startedAt,
    };
  });
}

/**
 * 2. Submit validated Cloudinary evidence screenshot for Player A or Player B.
 * Enforces participant-only access, 15-min deadline, immutable original submissions (with auditable
 * correction only when admin requests additional evidence), duplicate hash checks, and auto-dispute
 * if both players submit.
 */
export async function submitMatchEvidence(
  db: FirebaseFirestore.Firestore,
  params: {
    matchId: string;
    callerId: string;
    screenshotUrl: string;
    cloudinaryPublicId: string;
    fileHash: string;
    mimeType: string;
    byteSize: number;
    width: number | null;
    height: number | null;
    claimedOutcome?: 'WON' | 'LOST';
    antiFraudReport?: EvidenceAntiFraudReport;
    correctionReason?: string;
    expectedGameMode?: unknown;
    now?: number;
  }
) {
  const now = params.now ?? Date.now();
  const claimedOutcome = params.claimedOutcome === 'LOST' ? 'LOST' : 'WON';

  return await db.runTransaction(async (transaction) => {
    const matchRef = db.collection('matches').doc(params.matchId);
    const callerRef = db.collection('users').doc(params.callerId);
    const evidenceDocId = `${params.matchId}_${params.callerId}`;
    const evidenceRef = db.collection('matchEvidence').doc(evidenceDocId);
    const hashRef = db.collection('evidenceHashes').doc(params.fileHash);
    const callerLockRef = getUserMatchmakingLockRef(db, params.callerId);

    // ALL READS FIRST
    const [matchDoc, callerDoc, existingEvidenceDoc, hashDoc, callerLockDoc] = await Promise.all([
      transaction.get(matchRef),
      transaction.get(callerRef),
      transaction.get(evidenceRef),
      transaction.get(hashRef),
      callerLockRef ? transaction.get(callerLockRef) : Promise.resolve(null),
    ]);

    if (!matchDoc.exists) {
      throw new MatchVerificationError('Match not found.', 404, 'MATCH_NOT_FOUND');
    }

    const matchData = matchDoc.data()!;
    assertExpectedMatchGameMode(matchData, params.expectedGameMode);
    const isPlayerA = matchData.playerA === params.callerId;
    const isPlayerB = matchData.playerB === params.callerId;

    if (!isPlayerA && !isPlayerB) {
      throw new MatchVerificationError(
        'Only match participants can submit match evidence.',
        403,
        'FORBIDDEN'
      );
    }

    if (FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true) {
      throw new MatchVerificationError(
        'Cannot submit evidence for an already settled or finalized match.',
        400,
        'ALREADY_FINALIZED'
      );
    }

    if (matchData.frozen === true) {
      throw new MatchVerificationError(
        'This match is frozen by an administrator and cannot accept new uploads.',
        409,
        'MATCH_FROZEN'
      );
    }

    const playerRole: 'playerA' | 'playerB' = isPlayerA ? 'playerA' : 'playerB';
    const otherRole: 'playerA' | 'playerB' = isPlayerA ? 'playerB' : 'playerA';

    const correctionOpen =
      matchData.additionalEvidenceRequested === true &&
      (!Array.isArray(matchData.correctionAllowedFor) ||
        matchData.correctionAllowedFor.includes(params.callerId));

    const existingOnMatch = matchData.evidence?.[playerRole];
    const alreadySubmitted = existingEvidenceDoc.exists || Boolean(existingOnMatch?.screenshotUrl);

    if (alreadySubmitted && !correctionOpen) {
      throw new MatchVerificationError(
        'Evidence already submitted and locked. Only an admin-approved additional evidence request permits correction.',
        409,
        'EVIDENCE_LOCKED'
      );
    }

    const allowStatus =
      EVIDENCE_UPLOAD_ALLOWED_STATUSES.includes(matchData.status) || correctionOpen;

    if (!allowStatus) {
      throw new MatchVerificationError(
        `Evidence submission is not open for match status ${matchData.status}. Click "Match Completed" first.`,
        400,
        'EVIDENCE_NOT_OPEN'
      );
    }

    const deadlineAt = Number(matchData.evidenceDeadlineAt || 0);
    if (!deadlineAt) {
      throw new MatchVerificationError(
        'Result submission timer has not been started yet.',
        400,
        'TIMER_NOT_STARTED'
      );
    }

    if (now > deadlineAt && !correctionOpen) {
      throw new MatchVerificationError(
        'The 7-minute screenshot submission deadline has expired.',
        400,
        'DEADLINE_EXPIRED'
      );
    }

    const callerData = callerDoc.exists ? callerDoc.data() : null;
    const playerName =
      callerData?.displayName ||
      callerData?.phoneNumber ||
      (isPlayerA ? matchData.playerAName : matchData.playerBName) ||
      'Player';

    // Check duplicate hash against opponent within SAME match + other historical matches
    const otherEvidence = matchData.evidence?.[otherRole];
    const sameMatchDuplicate = Boolean(
      otherEvidence?.fileHash && otherEvidence.fileHash === params.fileHash
    );
    const hashData = hashDoc.exists ? hashDoc.data()! : null;
    const existingHashMatchIds: string[] = Array.isArray(hashData?.matchIds)
      ? hashData.matchIds
      : [];
    const foreignMatchIds = existingHashMatchIds.filter((id) => id !== params.matchId);

    // Clone & enrich antiFraudReport cleanly
    const baseReport: EvidenceAntiFraudReport = params.antiFraudReport
      ? {
        ...params.antiFraudReport,
        flags: [...(params.antiFraudReport.flags || [])],
        duplicateHashMatchIds: Array.from(
          new Set([
            ...(params.antiFraudReport.duplicateHashMatchIds || []),
            ...foreignMatchIds,
          ])
        ),
        sameMatchDuplicateHash:
          Boolean(params.antiFraudReport.sameMatchDuplicateHash) || sameMatchDuplicate,
      }
      : {
        riskLevel: 'LOW',
        flagCount: 0,
        flags: [],
        ocrSummary: {
          status: 'UNAVAILABLE',
          snippet: '',
          confidence: null,
          roomCodeMatched: null,
          detectedRoomCodes: [],
          matchedPlayers: [],
          inferredOutcome: 'UNKNOWN',
        },
        duplicateHashMatchIds: foreignMatchIds,
        sameMatchDuplicateHash: sameMatchDuplicate,
        analyzedAt: now,
      };

    if (
      sameMatchDuplicate &&
      !baseReport.flags.some((f) => f.code === 'IDENTICAL_HASH_IN_SAME_MATCH')
    ) {
      baseReport.flags.push({
        code: 'IDENTICAL_HASH_IN_SAME_MATCH',
        severity: 'HIGH',
        message: 'Uploaded screenshot hash is identical to opponent submission in this match.',
      });
    }

    if (
      foreignMatchIds.length > 0 &&
      !baseReport.flags.some((f) => f.code === 'DUPLICATE_HASH_PREVIOUSLY_USED')
    ) {
      baseReport.flags.push({
        code: 'DUPLICATE_HASH_PREVIOUSLY_USED',
        severity: 'HIGH',
        message: `Identical screenshot hash previously used in match(es): ${foreignMatchIds.slice(0, 3).join(', ')}.`,
      });
    }

    baseReport.flagCount = baseReport.flags.length;
    if (baseReport.flags.some((f) => f.severity === 'HIGH')) baseReport.riskLevel = 'HIGH';
    else if (
      baseReport.flags.some((f) => f.severity === 'MEDIUM') ||
      baseReport.flags.length >= 2
    ) {
      baseReport.riskLevel = 'MEDIUM';
    }

    const correctionReasonText = alreadySubmitted
      ? params.correctionReason || 'Additional evidence submitted upon admin request'
      : null;

    const submissionRecord: EvidenceSubmissionRecord = {
      matchId: params.matchId,
      userId: params.callerId,
      playerRole,
      playerName,
      gameMode: normalizeGameMode(matchData.gameMode),
      screenshotUrl: params.screenshotUrl,
      cloudinaryPublicId: params.cloudinaryPublicId,
      fileHash: params.fileHash,
      mimeType: params.mimeType,
      byteSize: params.byteSize,
      width: params.width ?? null,
      height: params.height ?? null,
      claimedOutcome,
      submittedAt: now,
      submissionStatus: MATCH_STATUSES.EVIDENCE_SUBMITTED,
      isCorrection: alreadySubmitted,
      ...(correctionReasonText ? { correctionReason: correctionReasonText } : {}),
      antiFraudReport: baseReport,
    };

    const otherHasSubmitted = Boolean(otherEvidence?.screenshotUrl);
    const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];
    const nextHistory = [
      ...prevHistory,
      {
        status: MATCH_STATUSES.EVIDENCE_SUBMITTED,
        changedBy: params.callerId,
        playerRole,
        timestamp: now,
      },
    ];

    let nextMatchStatus: string;
    const matchUpdates: Record<string, any> = {
      updatedAt: now,
      [`evidence.${playerRole}`]: submissionRecord,
      ...(isPlayerA
        ? {
          proofUrlA: params.screenshotUrl,
          submittedAtA: now,
          fileHashA: params.fileHash,
          cloudinaryPublicIdA: params.cloudinaryPublicId,
          claimA: claimedOutcome,
        }
        : {
          proofUrlB: params.screenshotUrl,
          submittedAtB: now,
          fileHashB: params.fileHash,
          cloudinaryPublicIdB: params.cloudinaryPublicId,
          claimB: claimedOutcome,
        }),
      screenshotUrl: matchData.screenshotUrl || params.screenshotUrl,
      submittedBy: matchData.submittedBy || params.callerId,
    };

    // Track auditable correction archive cleanly without losing original proof
    if (alreadySubmitted && existingEvidenceDoc.exists) {
      const prevArchive = Array.isArray(matchData.evidenceCorrectionHistory)
        ? matchData.evidenceCorrectionHistory
        : [];
      const oldData = existingEvidenceDoc.data()!;
      const correctionArchiveRef = db.collection('auditLogs').doc();
      transaction.set(correctionArchiveRef, {
        id: correctionArchiveRef.id,
        action: 'EVIDENCE_CORRECTION_SUBMITTED',
        target: params.matchId,
        gameMode: getVerifiedGameMode(matchData.gameMode),
        userId: params.callerId,
        playerRole,
        previousScreenshotUrl: oldData.screenshotUrl,
        previousFileHash: oldData.fileHash,
        newScreenshotUrl: params.screenshotUrl,
        newFileHash: params.fileHash,
        reason: submissionRecord.correctionReason,
        timestamp: now,
      });

      matchUpdates.evidenceCorrectionHistory = [
        ...prevArchive,
        {
          userId: params.callerId,
          playerRole,
          previousScreenshotUrl: oldData.screenshotUrl,
          previousFileHash: oldData.fileHash,
          previousSubmittedAt: oldData.submittedAt,
          replacedAt: now,
          reason: submissionRecord.correctionReason,
        },
      ];

      // Remove this user from remaining correction slots cleanly
      if (Array.isArray(matchData.correctionAllowedFor)) {
        const remaining = matchData.correctionAllowedFor.filter(
          (id: string) => id !== params.callerId
        );
        matchUpdates.correctionAllowedFor = remaining;
        if (remaining.length === 0) {
          matchUpdates.additionalEvidenceRequested = false;
        }
      } else {
        matchUpdates.additionalEvidenceRequested = false;
      }
    }

    if (otherHasSubmitted) {
      // CASE 3: Both players have uploaded -> Move immediately to DISPUTED
      nextMatchStatus = MATCH_STATUSES.DISPUTED;
      nextHistory.push({
        status: MATCH_STATUSES.DISPUTED,
        reason: 'BOTH_PLAYERS_SUBMITTED',
        timestamp: now,
      });
      matchUpdates.status = MATCH_STATUSES.DISPUTED;
      matchUpdates.wasDisputed = true;
      matchUpdates.requiresAdminReview = true;
      matchUpdates.decisionFinalized = true;
      matchUpdates.finalizedAt = now;
      matchUpdates.decisionReason = 'BOTH_PLAYERS_SUBMITTED';
      matchUpdates.provisionalWinner = null;
      matchUpdates.disputeNotes =
        'Both players submitted result screenshots. Held in Disputed Matches for admin verification.';

      const disputeAuditRef = db.collection('auditLogs').doc();
      transaction.set(disputeAuditRef, {
        id: disputeAuditRef.id,
        action: 'MATCH_MOVED_TO_DISPUTE',
        target: params.matchId,
        gameMode: getVerifiedGameMode(matchData.gameMode),
        reason: 'BOTH_PLAYERS_SUBMITTED',
        details: `Both Player A and Player B uploaded screenshots for match ${matchData.matchId || params.matchId}.`,
        timestamp: now,
      });

      for (const uid of [matchData.playerA, matchData.playerB].filter(
        (id): id is string => Boolean(id && !isMockOpponent(id))
      )) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: uid,
            recipientRole: 'USER',
            type: 'MATCH_DISPUTED',
            title: 'Match Held for Admin Review (Disputed)',
            message: `Both players submitted screenshots for Match ${matchData.matchId || params.matchId}. Admin is reviewing the evidence before releasing coins.`,
            matchId: params.matchId,
            metadata: {
              decisionReason: 'BOTH_PLAYERS_SUBMITTED',
              gameMode: getVerifiedGameMode(matchData.gameMode),
            },
          },
          now
        );
      }

      writeNotificationInTransaction(
        transaction,
        db,
        {
          recipientRole: 'ADMIN',
          type: 'MATCH_DISPUTED',
          title: 'New Disputed Match Requires Review',
          message: `Match ${matchData.matchId || params.matchId} (Pool 🪙${matchData.poolAmount || matchData.entryAmount * 2}) moved to DISPUTED after both players uploaded screenshots.`,
          matchId: params.matchId,
          metadata: {
            playerA: matchData.playerA,
            playerB: matchData.playerB,
            riskLevel: baseReport.riskLevel,
            gameMode: getVerifiedGameMode(matchData.gameMode),
          },
        },
        now
      );
    } else {
      // Only one player uploaded so far; keep open for opponent until 15-min deadline
      nextMatchStatus = MATCH_STATUSES.AWAITING_DEADLINE;
      nextHistory.push({
        status: MATCH_STATUSES.AWAITING_DEADLINE,
        changedBy: params.callerId,
        timestamp: now,
      });
      matchUpdates.status = MATCH_STATUSES.AWAITING_DEADLINE;

      // Notify opponent cleanly so they can upload or contest before deadline
      const opponentId = isPlayerA ? matchData.playerB : matchData.playerA;
      if (opponentId && !isMockOpponent(opponentId)) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: opponentId,
            recipientRole: 'USER',
            type: 'EVIDENCE_SUBMITTED',
            title: 'Opponent Submitted Result Screenshot',
            message: `${playerName} uploaded a result screenshot for Match ${matchData.matchId || params.matchId}. Upload your screenshot before the 7-min deadline ends.`,
            matchId: params.matchId,
            metadata: {
              evidenceDeadlineAt: deadlineAt,
              uploadedBy: params.callerId,
              gameMode: getVerifiedGameMode(matchData.gameMode),
            },
          },
          now
        );
      }
    }

    matchUpdates.statusHistory = nextHistory;

    // Alert Admin immediately on high-risk fraud flags
    if (baseReport.riskLevel === 'HIGH') {
      writeNotificationInTransaction(
        transaction,
        db,
        {
          recipientRole: 'ADMIN',
          type: 'FRAUD_ALERT',
          title: 'High-Risk Screenshot Flagged',
          message: `Match ${matchData.matchId || params.matchId}: ${baseReport.flags.filter((f) => f.severity === 'HIGH').map((f) => f.code).join(', ')}`,
          matchId: params.matchId,
          metadata: {
            userId: params.callerId,
            flags: baseReport.flags,
            gameMode: getVerifiedGameMode(matchData.gameMode),
          },
        },
        now
      );
    }

    // Write matchEvidence doc + evidenceHashes entry + match updates
    const previousHistory = existingEvidenceDoc.exists
      ? [
        ...(Array.isArray(existingEvidenceDoc.data()?.correctionHistory)
          ? existingEvidenceDoc.data()!.correctionHistory
          : []),
        {
          screenshotUrl: existingEvidenceDoc.data()!.screenshotUrl,
          fileHash: existingEvidenceDoc.data()!.fileHash,
          submittedAt: existingEvidenceDoc.data()!.submittedAt,
          archivedAt: now,
        },
      ]
      : [];

    transaction.set(evidenceRef, {
      ...submissionRecord,
      ...(previousHistory.length > 0 ? { correctionHistory: previousHistory } : {}),
    });

    transaction.set(hashRef, {
      fileHash: params.fileHash,
      matchIds: Array.from(new Set([...existingHashMatchIds, params.matchId])),
      uploaderIds: Array.from(
        new Set([...(Array.isArray(hashData?.uploaderIds) ? hashData.uploaderIds : []), params.callerId])
      ),
      firstSeenAt: hashData?.firstSeenAt || now,
      lastSeenAt: now,
    });

    transaction.update(matchRef, matchUpdates);
    syncLiveMatchInTransaction(
      db,
      transaction,
      params.matchId,
      { ...matchData, ...matchUpdates, updatedAt: now },
      { now }
    );

    // Gameplay finished & evidence submitted: unlock uploader's matchmaking lock so they may join/create next game
    releaseUserMatchmakingLockInTx(transaction, db, {
      userId: params.callerId,
      lockDoc: callerLockDoc,
      matchId: params.matchId,
      now,
    });

    return {
      matchId: params.matchId,
      status: nextMatchStatus,
      playerRole,
      bothSubmitted: otherHasSubmitted,
      evidenceDeadlineAt: deadlineAt,
      antiFraudReport: baseReport,
      submittedAt: now,
    };
  });
}

/**
 * 3. Shared transactional settlement helper: credits winner or refunds draw / rejects forfeited claims
 * cleanly using deterministic `settlements/STL_{matchId}` lock so duplicate crediting is impossible.
 * NOTE: Caller MUST perform any user/match/settings reads BEFORE invoking writes via this helper, or
 * let `settleMatchWalletInTransaction` run all reads cleanly before any writes.
 */
export async function executeAtomicSettlementInTransaction(
  transaction: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  params: {
    matchRef: FirebaseFirestore.DocumentReference;
    matchData: any;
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
    actorName?: string;
    reason: string;
    decisionMethod: string;
    finalMatchStatus: string;
    statusHistoryPrefix?: any[];
    extraMatchFields?: Record<string, any>;
    now: number;
    platformSettings?: any;
  }
) {
  const { matchId, matchData, now } = params;
  const gameMode = normalizeGameMode(matchData.gameMode);
  const settlementId = `STL_${matchId}`;
  const settlementRef = db.collection('settlements').doc(settlementId);
  const feeEarningId = getPlatformFeeDocId(matchId);
  const feeEarningRef = db.collection(PLATFORM_FEE_EARNINGS_COLLECTION).doc(feeEarningId);

  const playerAId = matchData.playerA;
  const playerBId = matchData.playerB;
  const playerARef =
    playerAId && !isMockOpponent(playerAId) ? db.collection('users').doc(playerAId) : null;
  const playerBRef =
    playerBId && !isMockOpponent(playerBId) ? db.collection('users').doc(playerBId) : null;
  const publicGameRef = matchData.publicGameId
    ? db.collection('publicGames').doc(matchData.publicGameId)
    : null;
  const playerALockRef =
    playerAId && !isMockOpponent(playerAId) ? getUserMatchmakingLockRef(db, playerAId) : null;
  const playerBLockRef =
    playerBId && !isMockOpponent(playerBId) ? getUserMatchmakingLockRef(db, playerBId) : null;

  // ALL TRANSACTION READS FIRST
  const [
    settlementDoc,
    feeEarningDoc,
    playerADoc,
    playerBDoc,
    publicGameDoc,
    playerALockDoc,
    playerBLockDoc,
  ] = await Promise.all([
    transaction.get(settlementRef),
    transaction.get(feeEarningRef),
    playerARef ? transaction.get(playerARef) : Promise.resolve(null),
    playerBRef ? transaction.get(playerBRef) : Promise.resolve(null),
    publicGameRef ? transaction.get(publicGameRef) : Promise.resolve(null),
    playerALockRef ? transaction.get(playerALockRef) : Promise.resolve(null),
    playerBLockRef ? transaction.get(playerBLockRef) : Promise.resolve(null),
  ]);

  if (
    settlementDoc.exists ||
    feeEarningDoc.exists ||
    matchData.settled === true ||
    FINALIZED_MATCH_STATUSES.includes(matchData.status)
  ) {
    return {
      alreadySettled: true,
      settlementId,
      status: matchData.status,
      winnerId: matchData.verifiedWinner || null,
      prizeAmount: Number(matchData.winnerPrize || 0),
    };
  }

  const { entryAmount, poolAmount, feePercent, platformFee, winnerPrize } = computeMatchPayoutDetails(
    matchData,
    params.platformSettings
  );

  // If WINNER mode, process referral commission reads+writes AFTER player reads?
  // WAIT: `processMatchReferralCommissionInTransaction` executes transaction.get calls first, THEN writes.
  // So we MUST call it BEFORE writing to settlementRef, playerARef, playerBRef, or matchRef!
  let referralOutcome: any = null;
  if (params.mode === 'WINNER' && params.winnerId && !isMockOpponent(params.winnerId)) {
    try {
      referralOutcome = await processMatchReferralCommissionInTransaction(
        transaction,
        {
          matchId,
          winnerId: params.winnerId,
          entryAmount,
          winnerPrize,
          platformFee,
          gameMode,
        },
        db
      );
    } catch (refErr) {
      console.error('[SettleMatchWallet] Referral commission error:', refErr);
    }
  }

  // ALL WRITES BELOW THIS LINE
  const ledgerTxIds: string[] = [];
  let penaltyAppliedAmount = 0;
  let penaltyShortfall = 0;
  let penaltyTxId: string | null = null;
  let penaltyBalanceBefore: number | null = null;
  let penaltyBalanceAfter: number | null = null;
  let penaltyDebtAfter: number | null = null;

  if ((params.mode === 'WINNER' || params.mode === 'INNOCENT_REFUND') && params.winnerId) {
    const isWinnerA = params.winnerId === playerAId;
    const winnerRef = isWinnerA ? playerARef : playerBRef;
    const winnerDoc = isWinnerA ? playerADoc : playerBDoc;
    const loserRef = isWinnerA ? playerBRef : playerARef;
    const loserDoc = isWinnerA ? playerBDoc : playerADoc;
    const innocentCreditAmount = params.mode === 'INNOCENT_REFUND' ? entryAmount : winnerPrize;

    if (winnerRef && winnerDoc && winnerDoc.exists) {
      const wData = winnerDoc.data()!;
      const creditCalc = applyWalletCredit(wData.balance, innocentCreditAmount);
      const newLocked = Math.max(0, Number(wData.lockedBalance || 0) - entryAmount);
      transaction.update(winnerRef, { balance: creditCalc.balanceAfter, lockedBalance: newLocked });

      const txId = makeTxId('TXN');
      ledgerTxIds.push(txId);
      const baseDesc =
        params.mode === 'INNOCENT_REFUND'
          ? `Refunded entry for Match ${matchData.matchId || matchId} (${params.decisionMethod})`
          : `Won Match ${matchData.matchId || matchId} (${params.decisionMethod})`;
      transaction.set(db.collection('coinTransactions').doc(txId), {
        id: txId,
        userId: params.winnerId,
        type: params.mode === 'INNOCENT_REFUND' ? 'ONE_KILL_DISPUTE_REFUND' : 'MATCH_WIN',
        amount: innocentCreditAmount,
        balanceBefore: creditCalc.balanceBefore,
        balanceAfter: creditCalc.balanceAfter,
        debtBefore: creditCalc.debtBefore,
        debtAfter: creditCalc.debtAfter,
        debtRecovered: creditCalc.debtRecovered,
        netCreditedToAvailable: creditCalc.netCreditedToAvailable,
        referenceId: matchId,
        settlementId,
        gameMode,
        description:
          creditCalc.debtRecovered > 0
            ? `${baseDesc} (Debt recovered: 🪙${creditCalc.debtRecovered}, Available: 🪙${creditCalc.netCreditedToAvailable})`
            : baseDesc,
        createdAt: now,
        status: 'COMPLETED',
      });
    }

    if (loserRef && loserDoc && loserDoc.exists) {
      const lData = loserDoc.data()!;
      const newLocked = Math.max(0, Number(lData.lockedBalance || 0) - entryAmount);
      if (params.loserPenalty && !params.loserPenalty.alreadyApplied) {
        const penaltyCalc = applyWalletPenalty(lData.balance, params.loserPenalty.amount);
        penaltyAppliedAmount = penaltyCalc.penaltyAmount;
        penaltyShortfall = 0;
        penaltyTxId = params.loserPenalty.txId;
        penaltyBalanceBefore = penaltyCalc.balanceBefore;
        penaltyBalanceAfter = penaltyCalc.balanceAfter;
        penaltyDebtAfter = penaltyCalc.debtAfter;
        transaction.update(loserRef, {
          balance: penaltyCalc.balanceAfter,
          lockedBalance: newLocked,
          totalPenalties: Number(lData.totalPenalties || 0) + penaltyCalc.penaltyAmount,
          lastPenaltyAt: now,
        });
        ledgerTxIds.push(params.loserPenalty.txId);
        transaction.set(db.collection('coinTransactions').doc(params.loserPenalty.txId), {
          id: params.loserPenalty.txId,
          userId: isWinnerA ? playerBId : playerAId,
          type: params.loserPenalty.txType,
          amount: -penaltyCalc.penaltyAmount,
          configuredPenalty: params.loserPenalty.amount,
          penaltyAmount: penaltyCalc.penaltyAmount,
          penaltyShortfall: 0,
          balanceBefore: penaltyCalc.balanceBefore,
          balanceAfter: penaltyCalc.balanceAfter,
          debtBefore: penaltyCalc.debtBefore,
          debtAfter: penaltyCalc.debtAfter,
          debtAdded: penaltyCalc.debtAdded,
          adminId: params.actorId,
          referenceId: matchId,
          settlementId,
          gameMode,
          description: params.loserPenalty.description,
          createdAt: now,
          timestamp: now,
          status: 'COMPLETED',
        });
      } else {
        transaction.update(loserRef, { lockedBalance: newLocked });
      }
    }
  } else if (params.mode === 'DRAW' || params.mode === 'CANCEL') {
    const txType = params.mode === 'DRAW' ? 'MATCH_DRAW' : 'MATCH_REFUND';
    const label = params.mode === 'DRAW' ? 'Draw' : 'Cancelled';

    for (const [uid, uRef, uDoc] of [
      [playerAId, playerARef, playerADoc],
      [playerBId, playerBRef, playerBDoc],
    ] as const) {
      if (uid && uRef && uDoc && uDoc.exists) {
        const uData = uDoc.data()!;
        const creditCalc = applyWalletCredit(uData.balance, entryAmount);
        const newLocked = Math.max(0, (uData.lockedBalance || 0) - entryAmount);
        transaction.update(uRef, { balance: creditCalc.balanceAfter, lockedBalance: newLocked });

        const txId = makeTxId('TXN');
        ledgerTxIds.push(txId);
        const baseDesc = `Match ${label}: Entry fee refunded for ${matchData.matchId || matchId}`;
        transaction.set(db.collection('coinTransactions').doc(txId), {
          id: txId,
          userId: uid,
          type: txType,
          amount: entryAmount,
          balanceBefore: creditCalc.balanceBefore,
          balanceAfter: creditCalc.balanceAfter,
          debtBefore: creditCalc.debtBefore,
          debtAfter: creditCalc.debtAfter,
          debtRecovered: creditCalc.debtRecovered,
          netCreditedToAvailable: creditCalc.netCreditedToAvailable,
          referenceId: matchId,
          settlementId,
          gameMode,
          description:
            creditCalc.debtRecovered > 0
              ? `${baseDesc} (Debt recovered: 🪙${creditCalc.debtRecovered})`
              : baseDesc,
          createdAt: now,
          status: 'COMPLETED',
        });
      }
    }
  } else if (params.mode === 'REJECT_BOTH') {
    // Reject both claims: unlock locked stake cleanly with 0 prize payout / forfeited claims
    for (const [uid, uRef, uDoc] of [
      [playerAId, playerARef, playerADoc],
      [playerBId, playerBRef, playerBDoc],
    ] as const) {
      if (uid && uRef && uDoc && uDoc.exists) {
        const uData = uDoc.data()!;
        const newLocked = Math.max(0, (uData.lockedBalance || 0) - entryAmount);
        transaction.update(uRef, { lockedBalance: newLocked });

        const txId = makeTxId('TXN');
        ledgerTxIds.push(txId);
        transaction.set(db.collection('coinTransactions').doc(txId), {
          id: txId,
          userId: uid,
          type: 'MATCH_CLAIMS_REJECTED',
          amount: 0,
          balanceBefore: uData.balance || 0,
          balanceAfter: uData.balance || 0,
          referenceId: matchId,
          settlementId,
          gameMode,
          description: `Match ${matchData.matchId || matchId}: Both claims rejected by Admin (${params.reason})`,
          createdAt: now,
          status: 'COMPLETED',
        });
      }
    }
  }

  const isWinnerMode = params.mode === 'WINNER';
  const originalPlatformFee = isWinnerMode ? platformFee : 0;
  const finalWinnerPrize = isWinnerMode ? winnerPrize : 0;
  const winnerExtraWinningAmount = isWinnerMode
    ? referralOutcome?.extraWinningProfit ??
    Math.max(0, roundCurrency2(finalWinnerPrize - entryAmount))
    : 0;
  const referralCommissionPercentage = isWinnerMode
    ? referralOutcome?.commissionPercentage ?? DEFAULT_REFERRAL_SETTINGS.commissionPercentage
    : 0;
  const referralCommissionAmount = isWinnerMode
    ? Math.min(Number(referralOutcome?.commissionAmount || 0), originalPlatformFee)
    : 0;
  const finalPlatformFee = isWinnerMode
    ? Math.max(
      0,
      typeof referralOutcome?.finalPlatformFee === 'number'
        ? roundCurrency2(referralOutcome.finalPlatformFee)
        : roundCurrency2(originalPlatformFee - referralCommissionAmount)
    )
    : 0;

  // Persist idempotency settlement record
  transaction.set(settlementRef, {
    settlementId,
    matchId,
    gameMode,
    gameModeVerified: true,
    mode: params.mode,
    winnerId: params.mode === 'WINNER' ? params.winnerId : params.mode === 'DRAW' ? 'DRAW' : null,
    entryAmount,
    poolAmount,
    feePercent,
    platformFee: originalPlatformFee,
    originalPlatformFee,
    winnerPrize: finalWinnerPrize,
    winnerExtraWinningAmount,
    ledgerTxIds,
    decidedBy: params.actorId,
    reason: params.reason,
    decisionMethod: params.decisionMethod,
    referralCommissionAwarded: Boolean(isWinnerMode && referralOutcome?.awarded),
    referralCommissionPercentage,
    referralCommissionAmount,
    referralReferrerId: isWinnerMode ? referralOutcome?.referrerId || null : null,
    finalPlatformFee,
    createdAt: now,
  });

  // Record one immutable platform fee ledger doc ONLY for verified winning match settlements
  if (isWinnerMode && params.winnerId && !feeEarningDoc.exists) {
    const winnerName =
      params.winnerId === playerAId
        ? matchData.playerAName
        : params.winnerId === playerBId
          ? matchData.playerBName
          : null;
    const feeRecord = buildPlatformFeeEarningRecord({
      matchId,
      displayMatchId: String(matchData.matchId || matchId),
      settlementId,
      gameMode,
      entryAmount,
      poolAmount,
      feePercent,
      originalPlatformFee,
      referralCommissionPercentage,
      referralCommissionAmount,
      finalPlatformFee,
      winnerPrize: finalWinnerPrize,
      winnerExtraWinningAmount,
      winnerId: params.winnerId,
      winnerName: winnerName || 'Player',
      settledAt: now,
      decisionMethod: params.decisionMethod,
      settledBy: params.actorId,
    });
    transaction.set(feeEarningRef, feeRecord);
  }

  const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];
  const addedHistory = [
    ...(params.statusHistoryPrefix || []),
    {
      status: params.finalMatchStatus,
      changedBy: params.actorId,
      reason: params.reason,
      timestamp: now,
    },
  ];

  const isWinnerOutcome = params.mode === 'WINNER';
  const isInnocentRefund = params.mode === 'INNOCENT_REFUND';
  const verifiedWinnerVal = isWinnerOutcome
    ? params.winnerId
    : isInnocentRefund
      ? params.winnerId
      : params.mode === 'DRAW'
        ? 'DRAW'
        : null;

  transaction.update(params.matchRef, {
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
    verifiedWinner: verifiedWinnerVal,
    resolvedWinner: verifiedWinnerVal,
    settledAt: now,
    resolvedAt: now,
    resolvedBy: params.actorId,
    resolutionMethod: params.decisionMethod,
    disputeNotes: params.reason,
    decisionFinalized: true,
    frozen: false,
    requiresAdminReview: false,
    feePercent,
    originalPlatformFee,
    platformFee: originalPlatformFee,
    winnerExtraWinningAmount,
    referralCommissionAwarded: Boolean(isWinnerOutcome && referralOutcome?.awarded),
    referralCommissionPercentage,
    referralCommissionAmount,
    referralReferrerId: isWinnerOutcome ? referralOutcome?.referrerId || null : null,
    finalPlatformFee,
    statusHistory: [...prevHistory, ...addedHistory],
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
  syncLiveMatchInTransaction(
    db,
    transaction,
    matchId,
    {
      ...matchData,
      status: params.finalMatchStatus,
      settled: true,
      decisionFinalized: true,
      updatedAt: now,
    },
    { now }
  );

  if (publicGameRef && publicGameDoc && publicGameDoc.exists) {
    transaction.update(publicGameRef, {
      status: params.finalMatchStatus,
      settled: true,
      coinsLocked: false,
      resolvedAt: now,
      updatedAt: now,
    });
  }

  releaseUserMatchmakingLockInTx(transaction, db, {
    userId: playerAId,
    lockDoc: playerALockDoc,
    matchId,
    now,
  });
  releaseUserMatchmakingLockInTx(transaction, db, {
    userId: playerBId,
    lockDoc: playerBLockDoc,
    matchId,
    now,
  });

  // Notify both players
  for (const uid of [playerAId, playerBId].filter(
    (id): id is string => Boolean(id && !isMockOpponent(id))
  )) {
    let title = 'Match Settled';
    let message = `Match ${matchData.matchId || matchId} has been settled.`;
    if (params.mode === 'WINNER') {
      const won = uid === params.winnerId;
      title = won ? '🏆 Match Won & Coins Credited!' : 'Match Settled';
      message = won
        ? `Congratulations! You won 🪙 ${winnerPrize} coins for Match ${matchData.matchId || matchId}.`
        : `Match ${matchData.matchId || matchId} settled. Winner prize awarded per verification decision.`;
    } else if (params.mode === 'INNOCENT_REFUND') {
      const refunded = uid === params.winnerId;
      title = refunded ? '🛡️ Match Refunded (Wrong-Mode Dispute Verified)' : 'Match Forfeited (Wrong Mode Verified)';
      message = refunded
        ? `Your 🪙 ${entryAmount} entry fee for Match ${matchData.matchId || matchId} was refunded after wrong game mode verification.`
        : `Match ${matchData.matchId || matchId} was resolved by Admin. Your match stake was forfeited due to submitting a Classic code in a 1 Kill match.`;
    } else if (params.mode === 'DRAW') {
      title = 'Match Declared Draw — Entry Refunded';
      message = `Match ${matchData.matchId || matchId} was declared a Draw. Your 🪙 ${entryAmount} entry coins were refunded.`;
    } else if (params.mode === 'REJECT_BOTH') {
      title = 'Match Claims Rejected';
      message = `Claims for Match ${matchData.matchId || matchId} were rejected (${params.reason}).`;
    } else if (params.mode === 'CANCEL') {
      title = 'Match Cancelled — Entry Refunded';
      message = `Match ${matchData.matchId || matchId} was cancelled and 🪙 ${entryAmount} refunded.`;
    }

    writeNotificationInTransaction(
      transaction,
      db,
      {
        userId: uid,
        recipientRole: 'USER',
        type: 'MATCH_SETTLED',
        title,
        message,
        matchId,
        metadata: {
          settlementId,
          mode: params.mode,
          gameMode,
          winnerId: verifiedWinnerVal,
          winnerPrize: isWinnerOutcome ? winnerPrize : 0,
        },
      },
      now
    );
  }

  return {
    alreadySettled: false,
    settlementId,
    status: params.finalMatchStatus,
    winnerId: verifiedWinnerVal,
    prizeAmount: isWinnerOutcome ? winnerPrize : isInnocentRefund ? entryAmount : 0,
    platformFee: originalPlatformFee,
    originalPlatformFee,
    winnerExtraWinningAmount,
    referralCommissionPercentage,
    referralCommissionAmount,
    finalPlatformFee,
    ledgerTxIds,
    referralOutcome,
    penaltyAppliedAmount,
    penaltyShortfall,
    penaltyTxId,
    penaltyBalanceBefore,
    penaltyBalanceAfter,
    penaltyDebtAfter,
  };
}

/**
 * 4. Automatically finalize decision after the 15-minute deadline expires.
 * Executes exactly once inside a Firestore transaction.
 */
export async function finalizeEvidenceSubmission(
  db: FirebaseFirestore.Firestore,
  params: {
    matchId: string;
    expectedGameMode?: unknown;
    now?: number;
    triggerSource?: string;
  }
) {
  const now = params.now ?? Date.now();
  const source = params.triggerSource || 'SYSTEM_DEADLINE';

  return await db.runTransaction(async (transaction) => {
    const matchRef = db.collection('matches').doc(params.matchId);
    const settingsRef = db.collection('settings').doc('platform');

    const [matchDoc, settingsDoc] = await Promise.all([
      transaction.get(matchRef),
      transaction.get(settingsRef),
    ]);

    if (!matchDoc.exists) {
      throw new MatchVerificationError('Match not found.', 404, 'MATCH_NOT_FOUND');
    }

    const matchData = matchDoc.data()!;
    assertExpectedMatchGameMode(matchData, params.expectedGameMode);
    const platformSettings = settingsDoc.exists ? settingsDoc.data() : undefined;

    if (
      FINALIZED_MATCH_STATUSES.includes(matchData.status) ||
      matchData.settled === true ||
      matchData.decisionFinalized === true
    ) {
      return {
        matchId: params.matchId,
        alreadyFinalized: true,
        status: matchData.status,
        decisionReason: matchData.decisionReason || null,
        provisionalWinner: matchData.provisionalWinner || matchData.verifiedWinner || null,
      };
    }

    if (matchData.frozen === true || matchData.status === MATCH_STATUSES.DISPUTED || Boolean(matchData.wrongModeReportId)) {
      return {
        matchId: params.matchId,
        frozen: true,
        status: matchData.status,
      };
    }

    const evidenceA = Boolean(matchData.evidence?.playerA?.screenshotUrl || matchData.proofUrlA);
    const evidenceB = Boolean(matchData.evidence?.playerB?.screenshotUrl || matchData.proofUrlB);
    const deadlineAt = Number(matchData.evidenceDeadlineAt || 0);

    // Unless BOTH already submitted, never finalize before server deadline expires
    if (!(evidenceA && evidenceB) && (!deadlineAt || now < deadlineAt)) {
      return {
        matchId: params.matchId,
        pendingDeadline: true,
        status: matchData.status,
        remainingMs: deadlineAt ? Math.max(0, deadlineAt - now) : null,
        serverNow: now,
      };
    }

    const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];

    // CASE 3: Both players uploaded -> DISPUTED
    if (evidenceA && evidenceB) {
      transaction.update(matchRef, {
        status: MATCH_STATUSES.DISPUTED,
        wasDisputed: true,
        requiresAdminReview: true,
        decisionFinalized: true,
        finalizedAt: now,
        decisionReason: 'BOTH_PLAYERS_SUBMITTED',
        provisionalWinner: null,
        disputeNotes: 'Both players uploaded screenshots. Sent to Admin Disputed Matches.',
        statusHistory: [
          ...prevHistory,
          { status: MATCH_STATUSES.DISPUTED, reason: 'BOTH_PLAYERS_SUBMITTED', by: source, timestamp: now },
        ],
        updatedAt: now,
      });
      syncLiveMatchInTransaction(
        db,
        transaction,
        params.matchId,
        { ...matchData, status: MATCH_STATUSES.DISPUTED, updatedAt: now },
        { now }
      );

      writeNotificationInTransaction(
        transaction,
        db,
        {
          recipientRole: 'ADMIN',
          type: 'MATCH_DISPUTED',
          title: 'Disputed Match (Both Uploaded)',
          message: `Match ${matchData.matchId || params.matchId} requires admin review (both players submitted).`,
          matchId: params.matchId,
        },
        now
      );

      for (const uid of [matchData.playerA, matchData.playerB].filter(
        (id): id is string => Boolean(id && !isMockOpponent(id))
      )) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: uid,
            recipientRole: 'USER',
            type: 'MATCH_DISPUTED',
            title: 'Match Disputed — Admin Review Required',
            message: `Both screenshots were uploaded for Match ${matchData.matchId || params.matchId}. Admin is reviewing your proof.`,
            matchId: params.matchId,
          },
          now
        );
      }

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DEADLINE_DECISION_DISPUTED',
        target: params.matchId,
        reason: 'BOTH_PLAYERS_SUBMITTED',
        timestamp: now,
      });

      return {
        matchId: params.matchId,
        alreadyFinalized: false,
        status: MATCH_STATUSES.DISPUTED,
        decisionReason: 'BOTH_PLAYERS_SUBMITTED',
      };
    }

    // CASE 4: Neither player uploaded -> NO_EVIDENCE
    if (!evidenceA && !evidenceB) {
      transaction.update(matchRef, {
        status: MATCH_STATUSES.NO_EVIDENCE,
        wasDisputed: true,
        requiresAdminReview: true,
        decisionFinalized: true,
        finalizedAt: now,
        decisionReason: 'NO_EVIDENCE_SUBMITTED',
        provisionalWinner: null,
        disputeNotes: '7-minute deadline expired with zero screenshots uploaded. Held for admin review.',
        statusHistory: [
          ...prevHistory,
          { status: MATCH_STATUSES.NO_EVIDENCE, reason: 'NO_EVIDENCE_SUBMITTED', by: source, timestamp: now },
        ],
        updatedAt: now,
      });
      syncLiveMatchInTransaction(
        db,
        transaction,
        params.matchId,
        { ...matchData, status: MATCH_STATUSES.NO_EVIDENCE, updatedAt: now },
        { now }
      );

      writeNotificationInTransaction(
        transaction,
        db,
        {
          recipientRole: 'ADMIN',
          type: 'NO_EVIDENCE',
          title: 'No-Evidence Match Expired',
          message: `Match ${matchData.matchId || params.matchId} ended the 7-min timer with no uploads.`,
          matchId: params.matchId,
        },
        now
      );

      for (const uid of [matchData.playerA, matchData.playerB].filter(
        (id): id is string => Boolean(id && !isMockOpponent(id))
      )) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: uid,
            recipientRole: 'USER',
            type: 'NO_EVIDENCE',
            title: 'Evidence Window Expired (No Uploads)',
            message: `Neither player submitted a screenshot within 7 minutes for Match ${matchData.matchId || params.matchId}. Sent to admin review.`,
            matchId: params.matchId,
          },
          now
        );
      }

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DEADLINE_DECISION_NO_EVIDENCE',
        target: params.matchId,
        reason: 'NO_EVIDENCE_SUBMITTED',
        timestamp: now,
      });

      return {
        matchId: params.matchId,
        alreadyFinalized: false,
        status: MATCH_STATUSES.NO_EVIDENCE,
        decisionReason: 'NO_EVIDENCE_SUBMITTED',
      };
    }

    // CASE 1 (Only Player A) or CASE 2 (Only Player B)
    const soleWinnerId = evidenceA ? matchData.playerA : matchData.playerB;
    const reasonCode = evidenceA ? 'ONLY_PLAYER_A_SUBMITTED' : 'ONLY_PLAYER_B_SUBMITTED';
    const settleMode = resolveAutoSettleMode(platformSettings);

    if (settleMode === AUTO_SETTLE_MODES.AUTO_SETTLE) {
      // IMPORTANT: Execute atomic wallet settlement directly inside this transaction
      const settlementOutcome = await executeAtomicSettlementInTransaction(transaction, db, {
        matchRef,
        matchData,
        matchId: params.matchId,
        mode: 'WINNER',
        winnerId: soleWinnerId,
        actorId: source,
        actorName: 'Auto Settlement Engine',
        reason: `Automatic 7-min deadline settlement: ${reasonCode}`,
        decisionMethod: reasonCode,
        finalMatchStatus: MATCH_STATUSES.SETTLED,
        statusHistoryPrefix: [
          {
            status: MATCH_STATUSES.AUTO_WINNER_PROVISIONAL,
            winnerId: soleWinnerId,
            reason: reasonCode,
            timestamp: now,
          },
          {
            status: MATCH_STATUSES.WINNER_APPROVED,
            winnerId: soleWinnerId,
            reason: 'AUTO_SETTLE_POLICY',
            timestamp: now,
          },
        ],
        extraMatchFields: {
          provisionalWinner: soleWinnerId,
          decisionReason: reasonCode,
          settlementPolicy: AUTO_SETTLE_MODES.AUTO_SETTLE,
        },
        now,
        platformSettings,
      });

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DEADLINE_AUTO_SETTLED',
        target: params.matchId,
        winnerId: soleWinnerId,
        reason: reasonCode,
        settlementId: settlementOutcome.settlementId,
        timestamp: now,
      });

      return {
        matchId: params.matchId,
        alreadyFinalized: false,
        status: MATCH_STATUSES.SETTLED,
        decisionReason: reasonCode,
        provisionalWinner: soleWinnerId,
        settlementPolicy: AUTO_SETTLE_MODES.AUTO_SETTLE,
        settlement: settlementOutcome,
      };
    }

    // DEFAULT SAFETY POLICY: ADMIN_REVIEW — select provisional winner but hold wallet settlement for Admin Approval
    transaction.update(matchRef, {
      status: MATCH_STATUSES.ADMIN_REVIEW,
      provisionalWinner: soleWinnerId,
      decisionReason: reasonCode,
      decisionFinalized: true,
      finalizedAt: now,
      requiresAdminReview: true,
      wasDisputed: true,
      settlementPolicy: AUTO_SETTLE_MODES.ADMIN_REVIEW,
      disputeNotes: `7-min timer ended (${reasonCode}). Provisional winner selected; wallet settlement held for Admin Approval.`,
      statusHistory: [
        ...prevHistory,
        {
          status: MATCH_STATUSES.AUTO_WINNER_PROVISIONAL,
          winnerId: soleWinnerId,
          reason: reasonCode,
          timestamp: now,
        },
        {
          status: MATCH_STATUSES.ADMIN_REVIEW,
          provisionalWinner: soleWinnerId,
          reason: 'SAFETY_POLICY_ADMIN_REVIEW',
          timestamp: now,
        },
      ],
      updatedAt: now,
    });
    syncLiveMatchInTransaction(
      db,
      transaction,
      params.matchId,
      { ...matchData, status: MATCH_STATUSES.ADMIN_REVIEW, updatedAt: now },
      { now }
    );

    for (const uid of [matchData.playerA, matchData.playerB].filter(
      (id): id is string => Boolean(id && !isMockOpponent(id))
    )) {
      writeNotificationInTransaction(
        transaction,
        db,
        {
          userId: uid,
          recipientRole: 'USER',
          type: 'PROVISIONAL_WINNER',
          title: 'Provisional Result — Awaiting Admin Approval',
          message: `7-min evidence window closed (${reasonCode}). Provisional winner selected and queued for admin payout approval.`,
          matchId: params.matchId,
          metadata: { provisionalWinner: soleWinnerId, reasonCode },
        },
        now
      );
    }

    writeNotificationInTransaction(
      transaction,
      db,
      {
        recipientRole: 'ADMIN',
        type: 'PROVISIONAL_WINNER',
        title: 'Single-Upload Match Ready for Admin Approval',
        message: `Match ${matchData.matchId || params.matchId} (${reasonCode}) is awaiting Admin Approval in Disputed Matches.`,
        matchId: params.matchId,
        metadata: { provisionalWinner: soleWinnerId, reasonCode },
      },
      now
    );

    const auditRef = db.collection('auditLogs').doc();
    transaction.set(auditRef, {
      id: auditRef.id,
      action: 'DEADLINE_PROVISIONAL_ADMIN_REVIEW',
      target: params.matchId,
      provisionalWinner: soleWinnerId,
      reason: reasonCode,
      timestamp: now,
    });

    return {
      matchId: params.matchId,
      alreadyFinalized: false,
      status: MATCH_STATUSES.ADMIN_REVIEW,
      decisionReason: reasonCode,
      provisionalWinner: soleWinnerId,
      settlementPolicy: AUTO_SETTLE_MODES.ADMIN_REVIEW,
    };
  });
}

/**
 * 5. Explicitly move a match to DISPUTED (admin/system/participant escalation).
 */
export async function moveMatchToDispute(
  db: FirebaseFirestore.Firestore,
  params: {
    matchId: string;
    actorId: string;
    reason: string;
    expectedGameMode?: unknown;
    now?: number;
  }
) {
  const now = params.now ?? Date.now();
  return await db.runTransaction(async (transaction) => {
    const matchRef = db.collection('matches').doc(params.matchId);
    const callerRef = db.collection('users').doc(params.actorId);
    const [matchDoc, callerDoc] = await Promise.all([
      transaction.get(matchRef),
      transaction.get(callerRef),
    ]);
    if (!matchDoc.exists) throw new MatchVerificationError('Match not found.', 404, 'MATCH_NOT_FOUND');

    const matchData = matchDoc.data()!;
    assertExpectedMatchGameMode(matchData, params.expectedGameMode);
    const callerRole = callerDoc.exists ? callerDoc.data()?.role : undefined;
    const isAdmin = Boolean(callerRole && ADMIN_SETTLEMENT_ROLES.includes(callerRole));
    const isParticipant =
      matchData.playerA === params.actorId || matchData.playerB === params.actorId;
    if (!isAdmin && !isParticipant) {
      throw new MatchVerificationError('Unauthorized to move match to dispute.', 403, 'FORBIDDEN');
    }

    if (FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true) {
      throw new MatchVerificationError('Match is already settled.', 400, 'ALREADY_FINALIZED');
    }

    const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];
    transaction.update(matchRef, {
      status: MATCH_STATUSES.DISPUTED,
      wasDisputed: true,
      requiresAdminReview: true,
      disputeNotes: params.reason || 'Moved to Disputed Matches queue',
      updatedAt: now,
      statusHistory: [
        ...prevHistory,
        { status: MATCH_STATUSES.DISPUTED, changedBy: params.actorId, reason: params.reason, timestamp: now },
      ],
    });
    syncLiveMatchInTransaction(
      db,
      transaction,
      params.matchId,
      { ...matchData, status: MATCH_STATUSES.DISPUTED, updatedAt: now },
      { now }
    );

    const auditRef = db.collection('auditLogs').doc();
    transaction.set(auditRef, {
      id: auditRef.id,
      action: 'MATCH_MOVED_TO_DISPUTE',
      target: params.matchId,
      gameMode: getVerifiedGameMode(matchData.gameMode),
      actorId: params.actorId,
      reason: params.reason,
      timestamp: now,
    });

    writeNotificationInTransaction(
      transaction,
      db,
      {
        recipientRole: 'ADMIN',
        type: 'MATCH_DISPUTED',
        title: 'Match Escalated to Dispute',
        message: `Match ${matchData.matchId || params.matchId}: ${params.reason}`,
        matchId: params.matchId,
      },
      now
    );

    return { matchId: params.matchId, status: MATCH_STATUSES.DISPUTED };
  });
}

export type AdminDisputeAction =
  | 'PLAYER_A_WIN'
  | 'PLAYER_B_WIN'
  | 'WINNER'
  | 'DRAW'
  | 'REJECT_BOTH'
  | 'REQUEST_ADDITIONAL_EVIDENCE'
  | 'FREEZE_MATCH'
  | 'UNFREEZE_MATCH'
  | 'CANCEL'
  | 'KEEP_DISPUTED';

/**
 * 6. Admin verification & dispute resolution handler requiring verified admin role and audit reason.
 */
export async function declareMatchWinnerOrResolveDispute(
  db: FirebaseFirestore.Firestore,
  params: {
    matchId: string;
    adminId: string;
    action: AdminDisputeAction;
    reason: string;
    winnerId?: string;
    extensionMinutes?: number;
    now?: number;
  }
) {
  const now = params.now ?? Date.now();
  const cleanReason = (params.reason || '').trim();
  if (!cleanReason || cleanReason.length < 3) {
    throw new MatchVerificationError(
      'An administrative reason is required for every decision.',
      400,
      'REASON_REQUIRED'
    );
  }

  return await db.runTransaction(async (transaction) => {
    const matchRef = db.collection('matches').doc(params.matchId);
    const adminRef = db.collection('users').doc(params.adminId);
    const settingsRef = db.collection('settings').doc('platform');

    const [matchDoc, adminDoc, settingsDoc] = await Promise.all([
      transaction.get(matchRef),
      transaction.get(adminRef),
      transaction.get(settingsRef),
    ]);

    const adminData = adminDoc.exists ? adminDoc.data() : null;
    const adminRole = adminData?.role;
    if (!adminDoc.exists || !adminRole || !ADMIN_SETTLEMENT_ROLES.includes(adminRole)) {
      throw new MatchVerificationError(
        'Unauthorized: Only authorized administrators can resolve disputes.',
        403,
        'UNAUTHORIZED'
      );
    }

    if (!matchDoc.exists) {
      throw new MatchVerificationError('Match not found.', 404, 'MATCH_NOT_FOUND');
    }

    const matchData = matchDoc.data()!;
    const adminName = adminData?.displayName || adminData?.email || 'Admin';
    const platformSettings = settingsDoc.exists ? settingsDoc.data() : undefined;
    const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];

    // Non-settling admin controls first
    if (params.action === 'FREEZE_MATCH') {
      if (FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true) {
        throw new MatchVerificationError('Cannot freeze an already settled match.', 400, 'ALREADY_FINALIZED');
      }
      transaction.update(matchRef, {
        frozen: true,
        frozenAt: now,
        frozenBy: params.adminId,
        frozenReason: cleanReason,
        status: MATCH_STATUSES.ADMIN_REVIEW,
        disputeNotes: cleanReason,
        updatedAt: now,
        statusHistory: [
          ...prevHistory,
          { status: 'FROZEN', changedBy: params.adminId, reason: cleanReason, timestamp: now },
        ],
      });
      syncLiveMatchInTransaction(
        db,
        transaction,
        params.matchId,
        { ...matchData, frozen: true, status: MATCH_STATUSES.ADMIN_REVIEW, updatedAt: now },
        { now }
      );

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DISPUTE_FREEZE_MATCH',
        decision: 'FREEZE_MATCH',
        target: params.matchId,
        adminUserId: params.adminId,
        adminName,
        reason: cleanReason,
        details: `Match ${params.matchId} frozen by ${adminName}: ${cleanReason}`,
        timestamp: now,
      });

      for (const uid of [matchData.playerA, matchData.playerB].filter(
        (id): id is string => Boolean(id && !isMockOpponent(id))
      )) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: uid,
            recipientRole: 'USER',
            type: 'ADMIN_ACTION',
            title: 'Match Frozen by Administrator',
            message: `Match ${matchData.matchId || params.matchId} has been frozen for verification (${cleanReason}).`,
            matchId: params.matchId,
          },
          now
        );
      }

      return { success: true, message: 'Match frozen for verification.' };
    }

    if (params.action === 'UNFREEZE_MATCH') {
      transaction.update(matchRef, {
        frozen: false,
        unfrozenAt: now,
        unfrozenBy: params.adminId,
        updatedAt: now,
        statusHistory: [
          ...prevHistory,
          { status: 'UNFROZEN', changedBy: params.adminId, reason: cleanReason, timestamp: now },
        ],
      });
      syncLiveMatchInTransaction(
        db,
        transaction,
        params.matchId,
        { ...matchData, frozen: false, updatedAt: now },
        { now }
      );
      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DISPUTE_UNFREEZE_MATCH',
        decision: 'UNFREEZE_MATCH',
        target: params.matchId,
        adminUserId: params.adminId,
        adminName,
        reason: cleanReason,
        timestamp: now,
      });
      return { success: true, message: 'Match unfrozen.' };
    }

    if (params.action === 'REQUEST_ADDITIONAL_EVIDENCE') {
      if (FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true) {
        throw new MatchVerificationError('Cannot reopen an already finalized match.', 400, 'ALREADY_FINALIZED');
      }
      const extMs = (params.extensionMinutes || EVIDENCE_WINDOW_MINUTES) * 60 * 1000;
      const newDeadline = Math.max(now, Number(matchData.evidenceDeadlineAt || 0)) + extMs;
      const allowedUsers = [matchData.playerA, matchData.playerB].filter(
        (id): id is string => Boolean(id && !isMockOpponent(id))
      );

      transaction.update(matchRef, {
        status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
        additionalEvidenceRequested: true,
        correctionAllowedFor: allowedUsers,
        additionalEvidenceRequestedAt: now,
        additionalEvidenceRequestedBy: params.adminId,
        additionalEvidenceReason: cleanReason,
        evidenceDeadlineAt: newDeadline,
        evidenceWindowMs: Math.max(EVIDENCE_WINDOW_MS, newDeadline - now),
        decisionFinalized: false,
        frozen: false,
        disputeNotes: `Admin requested additional evidence: ${cleanReason}`,
        updatedAt: now,
        statusHistory: [
          ...prevHistory,
          {
            status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
            changedBy: params.adminId,
            reason: `REQUEST_ADDITIONAL_EVIDENCE: ${cleanReason}`,
            timestamp: now,
          },
        ],
      });
      syncLiveMatchInTransaction(
        db,
        transaction,
        params.matchId,
        {
          ...matchData,
          status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
          decisionFinalized: false,
          frozen: false,
          updatedAt: now,
        },
        { now }
      );

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DISPUTE_REQUEST_ADDITIONAL_EVIDENCE',
        decision: 'REQUEST_ADDITIONAL_EVIDENCE',
        target: params.matchId,
        adminUserId: params.adminId,
        adminName,
        reason: cleanReason,
        newDeadline,
        details: `Requested additional evidence for ${params.matchId}: ${cleanReason}`,
        timestamp: now,
      });

      for (const uid of allowedUsers) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: uid,
            recipientRole: 'USER',
            type: 'ADMIN_ACTION',
            title: 'Admin Requested Additional Screenshot Proof',
            message: `Please upload clearer proof for Match ${matchData.matchId || params.matchId}: ${cleanReason}`,
            matchId: params.matchId,
            metadata: { evidenceDeadlineAt: newDeadline },
          },
          now
        );
      }

      return { success: true, message: 'Additional evidence requested and upload window reopened for players.' };
    }

    if (params.action === 'KEEP_DISPUTED') {
      transaction.update(matchRef, {
        status: MATCH_STATUSES.DISPUTED,
        disputeNotes: cleanReason,
        reviewedBy: params.adminId,
        updatedAt: now,
      });
      syncLiveMatchInTransaction(
        db,
        transaction,
        params.matchId,
        { ...matchData, status: MATCH_STATUSES.DISPUTED, updatedAt: now },
        { now }
      );
      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DISPUTE_KEEP_UNDER_REVIEW',
        decision: 'KEEP_DISPUTED',
        target: params.matchId,
        adminUserId: params.adminId,
        adminName,
        reason: cleanReason,
        timestamp: now,
      });
      return { success: true, message: 'Match kept in Disputed status.' };
    }

    // Settling admin actions
    if (FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true) {
      throw new MatchVerificationError(
        `Match is already finalized with status: ${matchData.status}`,
        400,
        'ALREADY_FINALIZED'
      );
    }

    const linkedReportIds = Array.from(
      new Set(
        [
          ...(Array.isArray(matchData.wrongModeReportIds) ? matchData.wrongModeReportIds : []),
          ...(matchData.wrongModeReportId ? [matchData.wrongModeReportId] : []),
        ].filter((id): id is string => typeof id === 'string' && id.trim() !== '')
      )
    );
    const linkedReportDocs =
      linkedReportIds.length > 0
        ? await Promise.all(
          linkedReportIds.map((rid) =>
            transaction.get(db.collection(MATCH_REPORTS_COLLECTION).doc(rid))
          )
        )
        : [];

    const closeOpenWrongModeReportsInTx = (decisionLabel: string) => {
      for (const reportDoc of linkedReportDocs) {
        if (!reportDoc || !reportDoc.exists) continue;
        const rData = reportDoc.data()!;
        if (
          rData.status === REPORT_STATUSES.PENDING_ADMIN_REVIEW ||
          rData.status === REPORT_STATUSES.INSUFFICIENT_EVIDENCE
        ) {
          transaction.update(reportDoc.ref, {
            status: REPORT_STATUSES.REJECTED,
            penaltyApplied: false,
            penaltyAmount: 0,
            additionalEvidenceRequested: false,
            dismissedDueToFinalizedMatch: true,
            reviewedBy: params.adminId,
            reviewedByName: adminName,
            reviewedAt: now,
            adminNotes: `Closed automatically because match was finalized (${decisionLabel}).`,
            updatedAt: now,
          });
        }
      }
    };

    if (params.action === 'PLAYER_A_WIN' || params.action === 'PLAYER_B_WIN' || params.action === 'WINNER') {
      const winnerId =
        params.action === 'PLAYER_A_WIN'
          ? matchData.playerA
          : params.action === 'PLAYER_B_WIN'
            ? matchData.playerB
            : params.winnerId;

      if (!winnerId || (winnerId !== matchData.playerA && winnerId !== matchData.playerB)) {
        throw new MatchVerificationError('Winner must be Player A or Player B.', 400, 'INVALID_WINNER');
      }

      const settlement = await executeAtomicSettlementInTransaction(transaction, db, {
        matchRef,
        matchData,
        matchId: params.matchId,
        mode: 'WINNER',
        winnerId,
        actorId: params.adminId,
        actorName: adminName,
        reason: cleanReason,
        decisionMethod: 'ADMIN_DISPUTE_RESOLUTION',
        finalMatchStatus: MATCH_STATUSES.SETTLED,
        statusHistoryPrefix: [
          {
            status: MATCH_STATUSES.WINNER_APPROVED,
            changedBy: params.adminId,
            winnerId,
            reason: cleanReason,
            timestamp: now,
          },
        ],
        now,
        platformSettings,
      });

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DISPUTE_RESOLVE_WIN',
        decision: params.action,
        winnerId,
        target: params.matchId,
        adminUserId: params.adminId,
        adminName,
        reason: cleanReason,
        settlementId: settlement.settlementId,
        details: `Declared ${winnerId} winner for match ${params.matchId} (🪙${settlement.prizeAmount}). Reason: ${cleanReason}`,
        timestamp: now,
      });
      closeOpenWrongModeReportsInTx('WINNER');

      return {
        success: true,
        message: `Match settled! Winner credited 🪙${settlement.prizeAmount}.`,
        settlement,
      };
    }

    if (params.action === 'DRAW') {
      const settlement = await executeAtomicSettlementInTransaction(transaction, db, {
        matchRef,
        matchData,
        matchId: params.matchId,
        mode: 'DRAW',
        actorId: params.adminId,
        actorName: adminName,
        reason: cleanReason,
        decisionMethod: 'ADMIN_DRAW',
        finalMatchStatus: MATCH_STATUSES.SETTLED,
        statusHistoryPrefix: [
          {
            status: MATCH_STATUSES.DRAW_APPROVED,
            changedBy: params.adminId,
            reason: cleanReason,
            timestamp: now,
          },
        ],
        now,
        platformSettings,
      });

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DISPUTE_RESOLVE_DRAW',
        decision: 'DRAW',
        target: params.matchId,
        adminUserId: params.adminId,
        adminName,
        reason: cleanReason,
        settlementId: settlement.settlementId,
        details: `Declared match ${params.matchId} Draw & refunded both players. Reason: ${cleanReason}`,
        timestamp: now,
      });
      closeOpenWrongModeReportsInTx('DRAW');

      return {
        success: true,
        message: 'Match declared Draw and entry coins returned to both players.',
        settlement,
      };
    }

    if (params.action === 'REJECT_BOTH') {
      const settlement = await executeAtomicSettlementInTransaction(transaction, db, {
        matchRef,
        matchData,
        matchId: params.matchId,
        mode: 'REJECT_BOTH',
        actorId: params.adminId,
        actorName: adminName,
        reason: cleanReason,
        decisionMethod: 'ADMIN_REJECT_BOTH',
        finalMatchStatus: MATCH_STATUSES.REJECTED,
        now,
        platformSettings,
      });

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DISPUTE_REJECT_BOTH_CLAIMS',
        decision: 'REJECT_BOTH',
        target: params.matchId,
        adminUserId: params.adminId,
        adminName,
        reason: cleanReason,
        settlementId: settlement.settlementId,
        details: `Rejected both claims on match ${params.matchId}. Reason: ${cleanReason}`,
        timestamp: now,
      });
      closeOpenWrongModeReportsInTx('REJECT_BOTH');

      return {
        success: true,
        message: 'Both claims rejected and match closed as REJECTED.',
        settlement,
      };
    }

    if (params.action === 'CANCEL') {
      const settlement = await executeAtomicSettlementInTransaction(transaction, db, {
        matchRef,
        matchData,
        matchId: params.matchId,
        mode: 'CANCEL',
        actorId: params.adminId,
        actorName: adminName,
        reason: cleanReason,
        decisionMethod: 'ADMIN_CANCEL',
        finalMatchStatus: MATCH_STATUSES.CANCELLED,
        now,
        platformSettings,
      });

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'DISPUTE_CANCEL_REFUND',
        decision: 'CANCEL',
        target: params.matchId,
        adminUserId: params.adminId,
        adminName,
        reason: cleanReason,
        settlementId: settlement.settlementId,
        details: `Cancelled match ${params.matchId} and refunded entry fees. Reason: ${cleanReason}`,
        timestamp: now,
      });
      closeOpenWrongModeReportsInTx('CANCEL');

      return {
        success: true,
        message: 'Match cancelled and entry fees refunded.',
        settlement,
      };
    }

    throw new MatchVerificationError(`Unsupported action: ${params.action}`, 400, 'INVALID_ACTION');
  });
}

/**
 * 7. Lazily finalizes any expired 15-min evidence matches involving a player right before
 * creating or joining a new game so settlements (or ADMIN_REVIEW/NO_EVIDENCE) stay up to date
 * even if Cloud Scheduler is not active.
 */
export async function autoFinalizeExpiredEvidenceMatchesForUser(
  db: FirebaseFirestore.Firestore,
  userId: string,
  now: number = Date.now()
): Promise<void> {
  const waitStatuses = [
    MATCH_STATUSES.MATCH_COMPLETED,
    MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
    MATCH_STATUSES.EVIDENCE_SUBMITTED,
    MATCH_STATUSES.AWAITING_DEADLINE,
  ];

  const [snapA, snapB] = await Promise.all([
    db.collection('matches').where('playerA', '==', userId).where('status', 'in', waitStatuses).get(),
    db.collection('matches').where('playerB', '==', userId).where('status', 'in', waitStatuses).get(),
  ]);

  const expiredIds = new Set<string>();
  for (const snap of [snapA, snapB]) {
    for (const doc of snap.docs) {
      const d = doc.data();
      if (
        !d.settled &&
        !d.decisionFinalized &&
        !d.frozen &&
        d.evidenceDeadlineAt &&
        Number(d.evidenceDeadlineAt) <= now
      ) {
        expiredIds.add(doc.id);
      }
    }
  }

  if (expiredIds.size === 0) return;

  await Promise.allSettled(
    Array.from(expiredIds).map((matchId) =>
      finalizeEvidenceSubmission(db, {
        matchId,
        now,
        triggerSource: `AUTO_SYNC:${userId}`,
      })
    )
  );
}
