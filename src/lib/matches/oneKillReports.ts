import crypto from 'crypto';
import {
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  MATCH_REPORTS_COLLECTION,
  MATCH_STATUSES,
  ONE_KILL_PENALTY_AMOUNT,
  REPORT_STATUSES,
  getGameModeLabel,
  getVerifiedGameMode,
  isRecordAmbiguousGameMode,
  normalizeGameMode,
} from './constants';
import { writeNotificationInTransaction } from './notifications';
import {
  ADMIN_SETTLEMENT_ROLES,
  executeAtomicSettlementInTransaction,
} from './verification';
import { syncLiveMatchInTransaction } from './runningBattles';
import { normalizePenaltyReferenceKey } from '@/lib/wallet/balance';

export class OneKillReportError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: number = 400, code: string = 'ONE_KILL_REPORT_ERROR') {
    super(message);
    this.name = 'OneKillReportError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export type AdminOneKillReportDecision = 'VERIFIED' | 'REJECTED' | 'INSUFFICIENT_EVIDENCE';
export type OneKillVerifiedPayoutPolicy = 'AWARD_WINNER_PRIZE' | 'REFUND_INNOCENT_ONLY';

/**
 * Player reports that opponent pasted a Ludo Classic room code inside a 1 Kill Ludo match.
 * Atomically saves the evidence-backed report, freezes/disputes the match, and notifies Admin + opponent.
 */
export async function submitWrongModeReport(
  db: FirebaseFirestore.Firestore,
  params: {
    matchId: string;
    reporterId: string;
    screenshotUrl: string;
    cloudinaryPublicId?: string | null;
    fileHash?: string | null;
    description?: string;
    now?: number;
  }
) {
  const now = params.now ?? Date.now();
  const cleanUrl = String(params.screenshotUrl || '').trim();
  const cleanDescription = String(params.description || '').trim();

  if (!params.matchId) {
    throw new OneKillReportError('Missing matchId.', 400, 'MISSING_MATCH_ID');
  }
  if (!cleanUrl) {
    throw new OneKillReportError(
      'Screenshot evidence is mandatory to report a wrong game mode room code.',
      400,
      'SCREENSHOT_REQUIRED'
    );
  }

  const reportId = `RPT_${params.matchId}_${params.reporterId}`;

  return await db.runTransaction(async (transaction) => {
    const matchRef = db.collection('matches').doc(params.matchId);
    const reportRef = db.collection(MATCH_REPORTS_COLLECTION).doc(reportId);
    const reporterRef = db.collection('users').doc(params.reporterId);

    const [matchDoc, existingReportDoc, reporterDoc] = await Promise.all([
      transaction.get(matchRef),
      transaction.get(reportRef),
      transaction.get(reporterRef),
    ]);

    if (!matchDoc.exists) {
      throw new OneKillReportError('Match not found.', 404, 'MATCH_NOT_FOUND');
    }

    const matchData = matchDoc.data()!;
    if (isRecordAmbiguousGameMode(matchData)) {
      throw new OneKillReportError(
        'Cannot submit wrong mode report until match game mode is verified.',
        409,
        'AMBIGUOUS_GAME_MODE'
      );
    }
    const matchGameMode = getVerifiedGameMode(matchData.gameMode);
    if (matchGameMode !== GAME_MODES.ONE_KILL && matchGameMode !== GAME_MODES.CLASSIC) {
      throw new OneKillReportError(
        'Wrong game mode reporting is only supported for Ludo Classic and 1 Kill Ludo matches.',
        400,
        'INVALID_GAME_MODE'
      );
    }

    const isPlayerA = matchData.playerA === params.reporterId;
    const isPlayerB = matchData.playerB === params.reporterId;
    if (!isPlayerA && !isPlayerB) {
      throw new OneKillReportError(
        'Only match participants can report a wrong game mode.',
        403,
        'FORBIDDEN'
      );
    }

    const isRoomCodeSubmitter =
      Boolean(matchData.roomCodeSubmittedBy) &&
      matchData.roomCodeSubmittedBy === params.reporterId;
    if (isPlayerA || isRoomCodeSubmitter) {
      throw new OneKillReportError(
        'Match creator or room code submitter cannot report a wrong game mode.',
        403,
        'CREATOR_CANNOT_REPORT'
      );
    }

    const opponentId = isPlayerA ? matchData.playerB : matchData.playerA;
    if (!opponentId) {
      throw new OneKillReportError(
        'Cannot submit wrong mode report without a matched opponent.',
        400,
        'NO_OPPONENT'
      );
    }

    if (!matchData.roomCode) {
      throw new OneKillReportError(
        'A room code must be submitted before reporting a wrong game mode.',
        400,
        'NO_ROOM_CODE'
      );
    }

    if (
      FINALIZED_MATCH_STATUSES.includes(matchData.status) ||
      matchData.settled === true ||
      matchData.wrongModeDisputeOutcome === 'VERIFIED'
    ) {
      throw new OneKillReportError(
        'Cannot report a match that has already been finalized or settled.',
        400,
        'MATCH_ALREADY_FINALIZED'
      );
    }

    let isAdditionalEvidenceUpload = false;
    let prevEvidenceHistory: any[] = [];
    if (existingReportDoc.exists) {
      const existingData = existingReportDoc.data()!;
      const reopenAllowed =
        existingData.status === REPORT_STATUSES.INSUFFICIENT_EVIDENCE &&
        existingData.additionalEvidenceRequested === true;
      if (!reopenAllowed) {
        throw new OneKillReportError(
          'You have already submitted a wrong game mode report for this match.',
          409,
          'DUPLICATE_REPORT'
        );
      }
      isAdditionalEvidenceUpload = true;
      prevEvidenceHistory = [
        ...(Array.isArray(existingData.evidenceHistory) ? existingData.evidenceHistory : []),
        {
          screenshotUrl: existingData.screenshotUrl,
          fileHash: existingData.fileHash || null,
          description: existingData.description || '',
          submittedAt: existingData.updatedAt || existingData.createdAt || now,
        },
      ];
    }

    const reporterData = reporterDoc.exists ? reporterDoc.data() : null;
    const reporterName =
      reporterData?.displayName ||
      reporterData?.phoneNumber ||
      (isPlayerA ? matchData.playerAName : matchData.playerBName) ||
      'Player';
    const opponentName =
      (isPlayerA ? matchData.playerBName : matchData.playerAName) || 'Opponent';

    const existingPreReportStatus =
      matchData.preReportStatus && matchData.preReportStatus !== MATCH_STATUSES.DISPUTED
        ? matchData.preReportStatus
        : matchData.status !== MATCH_STATUSES.DISPUTED
          ? matchData.status
          : MATCH_STATUSES.ROOM_CODE_SUBMITTED;

    const isOneKillMatch = matchGameMode === GAME_MODES.ONE_KILL;
    const matchModeLabel = getGameModeLabel(matchGameMode);
    const oppositeClaimLabel = isOneKillMatch ? 'Ludo Classic' : '1 Goti / 1 Kill Ludo';

    const reportPayload = {
      reportId,
      matchId: params.matchId,
      publicGameId: matchData.publicGameId || null,
      gameMode: matchGameMode,
      reporterId: params.reporterId,
      reporterName,
      reporterRole: isPlayerA ? 'playerA' : 'playerB',
      reportedUserId: opponentId,
      reportedUserName: opponentName,
      roomCode: matchData.roomCode || null,
      roomCodeSubmittedBy: matchData.roomCodeSubmittedBy || matchData.playerA || null,
      roomCodeSubmittedAt: matchData.roomCodeSubmittedAt || null,
      roomCodeHistory: Array.isArray(matchData.roomCodeHistory) ? matchData.roomCodeHistory : [],
      entryAmount: Number(matchData.entryAmount || 0),
      poolAmount: Number(matchData.poolAmount || Number(matchData.entryAmount || 0) * 2),
      winnerPrize: Number(matchData.winnerPrize || 0),
      screenshotUrl: cleanUrl,
      cloudinaryPublicId: params.cloudinaryPublicId || null,
      fileHash: params.fileHash || null,
      evidenceHistory: prevEvidenceHistory,
      description: cleanDescription,
      reason: isOneKillMatch
        ? 'WRONG_GAME_MODE_CLASSIC_CODE_IN_ONE_KILL'
        : 'WRONG_GAME_MODE_ONE_KILL_CODE_IN_CLASSIC',
      status: REPORT_STATUSES.PENDING_ADMIN_REVIEW,
      penaltyApplied: false,
      penaltyAmount: 0,
      penaltyTxId: null,
      additionalEvidenceRequested: false,
      reviewedBy: null,
      reviewedAt: null,
      adminNotes: null,
      preReportStatus: existingPreReportStatus,
      createdAt: existingReportDoc.exists
        ? existingReportDoc.data()?.createdAt || now
        : now,
      updatedAt: now,
    };

    transaction.set(reportRef, reportPayload);

    const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];
    const existingReportIds = Array.isArray(matchData.wrongModeReportIds)
      ? matchData.wrongModeReportIds
      : [];
    const nextReportIds = Array.from(new Set([...existingReportIds, reportId]));

    transaction.update(matchRef, {
      status: MATCH_STATUSES.DISPUTED,
      frozen: true,
      frozenAt: matchData.frozenAt || now,
      frozenBy: 'WRONG_MODE_REPORT',
      requiresAdminReview: true,
      wasDisputed: true,
      preReportStatus: existingPreReportStatus,
      wrongModeReportId: matchData.wrongModeReportId || reportId,
      wrongModeReportIds: nextReportIds,
      wrongModeReportedAt: matchData.wrongModeReportedAt || now,
      wrongModeReportedBy: matchData.wrongModeReportedBy || params.reporterId,
      wrongModeDisputeOutcome: 'PENDING_ADMIN_REVIEW',
      disputeNotes: `${matchModeLabel} wrong-mode report submitted with screenshot evidence. Match frozen pending Admin review.`,
      statusHistory: [
        ...prevHistory,
        {
          status: MATCH_STATUSES.DISPUTED,
          changedBy: params.reporterId,
          reason: isAdditionalEvidenceUpload
            ? isOneKillMatch
              ? 'ONE_KILL_WRONG_MODE_ADDITIONAL_EVIDENCE'
              : 'CLASSIC_WRONG_MODE_ADDITIONAL_EVIDENCE'
            : isOneKillMatch
              ? 'ONE_KILL_WRONG_MODE_REPORT'
              : 'CLASSIC_WRONG_MODE_REPORT',
          reportId,
          timestamp: now,
        },
      ],
      updatedAt: now,
    });
    syncLiveMatchInTransaction(
      db,
      transaction,
      params.matchId,
      { ...matchData, status: MATCH_STATUSES.DISPUTED, frozen: true, updatedAt: now },
      { now }
    );

    const auditRef = db.collection('auditLogs').doc();
    transaction.set(auditRef, {
      id: auditRef.id,
      action: isAdditionalEvidenceUpload
        ? isOneKillMatch
          ? 'ONE_KILL_WRONG_MODE_ADDITIONAL_EVIDENCE'
          : 'CLASSIC_WRONG_MODE_ADDITIONAL_EVIDENCE'
        : isOneKillMatch
          ? 'ONE_KILL_WRONG_MODE_REPORTED'
          : 'CLASSIC_WRONG_MODE_REPORTED',
      target: params.matchId,
      reportId,
      reporterId: params.reporterId,
      reportedUserId: opponentId,
      gameMode: matchGameMode,
      timestamp: now,
    });

    // Notify Admin
    writeNotificationInTransaction(
      transaction,
      db,
      {
        recipientRole: 'ADMIN',
        type: 'ONE_KILL_REPORT_SUBMITTED',
        title: `${matchModeLabel} Wrong Mode Report Submitted`,
        message: `${reporterName} reported ${opponentName} for submitting a ${oppositeClaimLabel} room code in ${matchModeLabel} Match ${params.matchId}.`,
        matchId: params.matchId,
        metadata: {
          reportId,
          gameMode: matchGameMode,
          entryAmount: Number(matchData.entryAmount || 0),
          reporterId: params.reporterId,
          reportedUserId: opponentId,
        },
      },
      now
    );

    // Notify Opponent
    if (!opponentId.startsWith('MOCK_')) {
      writeNotificationInTransaction(
        transaction,
        db,
        {
          userId: opponentId,
          recipientRole: 'USER',
          type: 'ONE_KILL_REPORT_SUBMITTED',
          title: 'Match Reported: Wrong Game Mode Claim',
          message: `Your ${matchModeLabel} match has been frozen for Admin review after a wrong-mode room code report was submitted.`,
          matchId: params.matchId,
          metadata: { reportId, gameMode: matchGameMode },
        },
        now
      );
    }

    // Notify Reporter confirmation
    if (!params.reporterId.startsWith('MOCK_')) {
      writeNotificationInTransaction(
        transaction,
        db,
        {
          userId: params.reporterId,
          recipientRole: 'USER',
          type: 'ONE_KILL_REPORT_SUBMITTED',
          title: 'Wrong Game Mode Report Submitted',
          message: `Your ${matchModeLabel} wrong-mode report is now under Admin review. Settlement is paused safely.`,
          matchId: params.matchId,
          metadata: { reportId, gameMode: matchGameMode },
        },
        now
      );
    }

    return {
      report: reportPayload,
      matchStatus: MATCH_STATUSES.DISPUTED,
      frozen: true,
    };
  });
}

/**
 * Admin reviews and resolves a 1 Kill wrong-mode dispute report atomically:
 * - VERIFIED: forfeits responsible player stake, rewards/refunds innocent player, marks match ADMIN_RESOLVED, and deducts ₹100 penalty cleanly once.
 * - REJECTED: no penalty, unfreezes match and restores verification flow.
 * - INSUFFICIENT_EVIDENCE: holds under review with optional additional evidence request.
 */
export async function resolveOneKillDisputeReport(
  db: FirebaseFirestore.Firestore,
  params: {
    reportId: string;
    adminId: string;
    decision: AdminOneKillReportDecision;
    adminNotes?: string;
    responsibleUserId?: string;
    payoutPolicy?: OneKillVerifiedPayoutPolicy;
    requestAdditionalEvidence?: boolean;
    dismissIfMatchFinalized?: boolean;
    now?: number;
  }
) {
  const now = params.now ?? Date.now();
  const cleanNotes = String(params.adminNotes || '').trim();

  if (!params.reportId) {
    throw new OneKillReportError('Missing reportId.', 400, 'MISSING_REPORT_ID');
  }

  return await db.runTransaction(async (transaction) => {
    const reportRef = db.collection(MATCH_REPORTS_COLLECTION).doc(params.reportId);
    const adminRef = db.collection('users').doc(params.adminId);
    const settingsRef = db.collection('settings').doc('platform');

    // Wave 1 reads
    const [reportDoc, adminDoc, settingsDoc] = await Promise.all([
      transaction.get(reportRef),
      transaction.get(adminRef),
      transaction.get(settingsRef),
    ]);

    if (!reportDoc.exists) {
      throw new OneKillReportError('Wrong-mode report not found.', 404, 'REPORT_NOT_FOUND');
    }

    const adminData = adminDoc.exists ? adminDoc.data() : null;
    const adminRole = adminData?.role;
    if (!adminRole || !ADMIN_SETTLEMENT_ROLES.includes(adminRole)) {
      throw new OneKillReportError(
        'Only administrators or reviewers can resolve 1 Kill disputes.',
        403,
        'UNAUTHORIZED'
      );
    }

    const reportData = reportDoc.data()!;
    if (
      reportData.status === REPORT_STATUSES.VERIFIED ||
      reportData.status === REPORT_STATUSES.REJECTED
    ) {
      throw new OneKillReportError(
        `Report is already finalized with status: ${reportData.status}`,
        409,
        'REPORT_ALREADY_RESOLVED'
      );
    }

    const matchId = String(reportData.matchId || '');
    const matchRef = db.collection('matches').doc(matchId);

    const candidateResponsibleId = String(
      params.responsibleUserId || reportData.reportedUserId || ''
    ).trim();
    const preliminaryMode = getVerifiedGameMode(reportData.gameMode) ?? GAME_MODES.ONE_KILL;
    const penaltyTxId =
      preliminaryMode === GAME_MODES.ONE_KILL
        ? `PENALTY_1KILL_${matchId}_${candidateResponsibleId}`
        : `PENALTY_CLASSIC_WRONG_MODE_${matchId}_${candidateResponsibleId}`;
    const penaltyTxRef = db.collection('coinTransactions').doc(penaltyTxId);
    const adminMatchPenaltyTxRef = db
      .collection('coinTransactions')
      .doc(`PENALTY_ADMIN_${normalizePenaltyReferenceKey(matchId)}_${candidateResponsibleId}`);
    const adminReportPenaltyTxRef = db
      .collection('coinTransactions')
      .doc(`PENALTY_ADMIN_${normalizePenaltyReferenceKey(params.reportId)}_${candidateResponsibleId}`);

    // Wave 2 reads (must finish BEFORE any writes)
    const [matchDoc, penaltyTxDoc, adminMatchPenaltyDoc, adminReportPenaltyDoc] = await Promise.all([
      transaction.get(matchRef),
      transaction.get(penaltyTxRef),
      transaction.get(adminMatchPenaltyTxRef),
      transaction.get(adminReportPenaltyTxRef),
    ]);

    if (!matchDoc.exists) {
      throw new OneKillReportError('Associated match not found.', 404, 'MATCH_NOT_FOUND');
    }

    const matchData = matchDoc.data()!;
    const matchGameMode = getVerifiedGameMode(matchData.gameMode);
    if (
      isRecordAmbiguousGameMode(matchData) ||
      (matchGameMode !== GAME_MODES.ONE_KILL && matchGameMode !== GAME_MODES.CLASSIC)
    ) {
      throw new OneKillReportError(
        'Wrong game mode resolution requires a verified Ludo Classic or 1 Kill match.',
        400,
        'INVALID_GAME_MODE'
      );
    }
    const isOneKillMatch = matchGameMode === GAME_MODES.ONE_KILL;
    const matchModeLabel = getGameModeLabel(matchGameMode);
    const oppositeClaimLabel = isOneKillMatch ? 'Ludo Classic' : '1 Kill Ludo';

    const adminName = adminData?.displayName || adminData?.email || 'Admin';
    const platformSettings = settingsDoc.exists ? settingsDoc.data() : undefined;

    if (params.decision === REPORT_STATUSES.VERIFIED) {
      if (FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true) {
        throw new OneKillReportError(
          `Associated match is already finalized with status: ${matchData.status}`,
          409,
          'MATCH_ALREADY_FINALIZED'
        );
      }

      if (
        candidateResponsibleId !== matchData.playerA &&
        candidateResponsibleId !== matchData.playerB
      ) {
        throw new OneKillReportError(
          'Responsible player must be one of the match participants.',
          400,
          'INVALID_RESPONSIBLE_PLAYER'
        );
      }

      const innocentUserId =
        candidateResponsibleId === matchData.playerA ? matchData.playerB : matchData.playerA;
      if (!innocentUserId) {
        throw new OneKillReportError(
          'Cannot identify innocent counterparty on match.',
          400,
          'NO_OPPONENT'
        );
      }

      const payoutPolicy: OneKillVerifiedPayoutPolicy =
        params.payoutPolicy === 'AWARD_WINNER_PRIZE'
          ? 'AWARD_WINNER_PRIZE'
          : 'REFUND_INNOCENT_ONLY';

      const penaltyAlreadyApplied =
        reportData.penaltyApplied === true ||
        matchData.oneKillPenaltyApplied === true ||
        penaltyTxDoc.exists ||
        adminMatchPenaltyDoc.exists ||
        adminReportPenaltyDoc.exists;

      const reasonText =
        cleanNotes ||
        `Admin verified ${oppositeClaimLabel} room code was submitted inside a ${matchModeLabel} match.`;

      const settlementResult = await executeAtomicSettlementInTransaction(transaction, db, {
        matchRef,
        matchData,
        matchId,
        mode: payoutPolicy === 'REFUND_INNOCENT_ONLY' ? 'INNOCENT_REFUND' : 'WINNER',
        winnerId: innocentUserId,
        loserPenalty: {
          txId: penaltyTxId,
          amount: ONE_KILL_PENALTY_AMOUNT,
          txType: 'PENALTY_ONE_KILL_WRONG_MODE',
          description: `₹${ONE_KILL_PENALTY_AMOUNT} penalty for submitting wrong game mode code in ${matchModeLabel} Match ${matchId}`,
          alreadyApplied: penaltyAlreadyApplied,
        },
        actorId: params.adminId,
        actorName: adminName,
        reason: reasonText,
        decisionMethod: isOneKillMatch
          ? 'ADMIN_ONE_KILL_WRONG_MODE_VERIFIED'
          : 'ADMIN_CLASSIC_WRONG_MODE_VERIFIED',
        finalMatchStatus: MATCH_STATUSES.ADMIN_RESOLVED,
        extraMatchFields: {
          wrongModeDisputeOutcome: REPORT_STATUSES.VERIFIED,
          wrongModeResolvedAt: now,
          wrongModeResolvedBy: params.adminId,
          wrongModeResponsibleUserId: candidateResponsibleId,
          wrongModeInnocentUserId: innocentUserId,
        },
        now,
        platformSettings,
      });

      const appliedPenalty = settlementResult.penaltyAppliedAmount || 0;
      const shortfall = settlementResult.penaltyShortfall || 0;
      const penaltyBalanceBefore = settlementResult.penaltyBalanceBefore ?? null;
      const penaltyBalanceAfter = settlementResult.penaltyBalanceAfter ?? null;
      const penaltyDebtAfter = settlementResult.penaltyDebtAfter ?? 0;

      transaction.update(reportRef, {
        status: REPORT_STATUSES.VERIFIED,
        responsibleUserId: candidateResponsibleId,
        innocentUserId,
        payoutPolicy,
        payoutAmount: settlementResult.prizeAmount || 0,
        settlementId: settlementResult.settlementId,
        penaltyApplied: true,
        penaltyAmount: appliedPenalty,
        penaltyConfiguredAmount: ONE_KILL_PENALTY_AMOUNT,
        penaltyShortfall: shortfall,
        penaltyBalanceBefore,
        penaltyBalanceAfter,
        penaltyDebtAfter,
        penaltyTxId: settlementResult.penaltyTxId || penaltyTxId,
        reviewedBy: params.adminId,
        reviewedByName: adminName,
        reviewedAt: now,
        adminNotes: reasonText,
        additionalEvidenceRequested: false,
        updatedAt: now,
      });

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: 'ONE_KILL_DISPUTE_VERIFIED',
        target: matchId,
        reportId: params.reportId,
        adminUserId: params.adminId,
        adminName,
        responsibleUserId: candidateResponsibleId,
        innocentUserId,
        payoutPolicy,
        payoutAmount: settlementResult.prizeAmount || 0,
        penaltyAmount: appliedPenalty,
        penaltyBalanceBefore,
        penaltyBalanceAfter,
        penaltyDebtAfter,
        penaltyShortfall: shortfall,
        reason: reasonText,
        timestamp: now,
      });

      if (!candidateResponsibleId.startsWith('MOCK_')) {
        const negativeSuffix =
          penaltyDebtAfter > 0
            ? ` Wallet balance: ₹${penaltyBalanceAfter} (Outstanding debt: ₹${penaltyDebtAfter}).`
            : '';
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: candidateResponsibleId,
            recipientRole: 'USER',
            type: 'ONE_KILL_PENALTY_APPLIED',
            title: `${matchModeLabel} Wrong Mode Verified — Penalty Applied`,
            message: `Admin verified a ${oppositeClaimLabel} room code was submitted in your ${matchModeLabel} match. Your stake was forfeited and a ₹${appliedPenalty} penalty was deducted.${negativeSuffix}`,
            matchId,
            metadata: {
              reportId: params.reportId,
              penaltyAmount: appliedPenalty,
              penaltyBalanceBefore,
              penaltyBalanceAfter,
              penaltyDebtAfter,
              shortfall,
              gameMode: matchGameMode,
            },
          },
          now
        );
      }

      return {
        success: true,
        decision: REPORT_STATUSES.VERIFIED,
        reportId: params.reportId,
        matchId,
        matchStatus: MATCH_STATUSES.ADMIN_RESOLVED,
        innocentUserId,
        responsibleUserId: candidateResponsibleId,
        payoutAmount: settlementResult.prizeAmount || 0,
        penaltyApplied: appliedPenalty,
        penaltyShortfall: shortfall,
        penaltyBalanceBefore,
        penaltyBalanceAfter,
        penaltyDebtAfter,
        adminId: params.adminId,
        settlementId: settlementResult.settlementId,
      };
    }

    if (params.decision === REPORT_STATUSES.REJECTED) {
      const matchIsAlreadyFinalized =
        FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true;
      if (matchIsAlreadyFinalized) {
        if (!params.dismissIfMatchFinalized) {
          throw new OneKillReportError(
            `Cannot unfreeze match because it is already finalized (${matchData.status}).`,
            409,
            'MATCH_ALREADY_FINALIZED'
          );
        }

        const dismissNotes =
          cleanNotes ||
          `Dismissed report cleanly because associated match was already finalized (${matchData.status}).`;

        transaction.update(reportRef, {
          status: REPORT_STATUSES.REJECTED,
          penaltyApplied: false,
          penaltyAmount: 0,
          reviewedBy: params.adminId,
          reviewedByName: adminName,
          reviewedAt: now,
          adminNotes: dismissNotes,
          additionalEvidenceRequested: false,
          dismissedDueToFinalizedMatch: true,
          updatedAt: now,
        });

        const auditRef = db.collection('auditLogs').doc();
        transaction.set(auditRef, {
          id: auditRef.id,
          action: isOneKillMatch
            ? 'ONE_KILL_DISPUTE_DISMISSED_FINALIZED'
            : 'CLASSIC_WRONG_MODE_DISMISSED_FINALIZED',
          target: matchId,
          reportId: params.reportId,
          adminUserId: params.adminId,
          adminName,
          matchStatus: matchData.status,
          reason: dismissNotes,
          timestamp: now,
        });

        return {
          success: true,
          decision: REPORT_STATUSES.REJECTED,
          reportId: params.reportId,
          matchId,
          matchStatus: matchData.status,
          penaltyApplied: 0,
          dismissedFinalizedMatch: true,
        };
      }

      const reasonText =
        cleanNotes || 'Wrong game mode report rejected by Admin. No violation confirmed.';

      const restoredStatus =
        matchData.preReportStatus &&
        matchData.preReportStatus !== MATCH_STATUSES.DISPUTED &&
        !FINALIZED_MATCH_STATUSES.includes(matchData.preReportStatus)
          ? matchData.preReportStatus
          : matchData.evidence?.playerA?.screenshotUrl || matchData.evidence?.playerB?.screenshotUrl
            ? MATCH_STATUSES.AWAITING_DEADLINE
            : MATCH_STATUSES.ROOM_CODE_SUBMITTED;

      const prevHistory = Array.isArray(matchData.statusHistory) ? matchData.statusHistory : [];

      transaction.update(reportRef, {
        status: REPORT_STATUSES.REJECTED,
        penaltyApplied: false,
        penaltyAmount: 0,
        reviewedBy: params.adminId,
        reviewedByName: adminName,
        reviewedAt: now,
        adminNotes: reasonText,
        additionalEvidenceRequested: false,
        updatedAt: now,
      });

      transaction.update(matchRef, {
        status: restoredStatus,
        frozen: false,
        frozenAt: null,
        frozenBy: null,
        requiresAdminReview: false,
        wrongModeDisputeOutcome: REPORT_STATUSES.REJECTED,
        wrongModeResolvedAt: now,
        wrongModeResolvedBy: params.adminId,
        disputeNotes: reasonText,
        statusHistory: [
          ...prevHistory,
          {
            status: restoredStatus,
            changedBy: params.adminId,
            reason: isOneKillMatch
              ? `ONE_KILL_REPORT_REJECTED: ${reasonText}`
              : `CLASSIC_REPORT_REJECTED: ${reasonText}`,
            reportId: params.reportId,
            timestamp: now,
          },
        ],
        updatedAt: now,
      });
      syncLiveMatchInTransaction(
        db,
        transaction,
        matchId,
        { ...matchData, status: restoredStatus, frozen: false, updatedAt: now },
        { now }
      );

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: isOneKillMatch ? 'ONE_KILL_DISPUTE_REJECTED' : 'CLASSIC_WRONG_MODE_REJECTED',
        target: matchId,
        reportId: params.reportId,
        adminUserId: params.adminId,
        adminName,
        restoredStatus,
        reason: reasonText,
        timestamp: now,
      });

      for (const uid of [matchData.playerA, matchData.playerB].filter(
        (id): id is string => Boolean(id && !id.startsWith('MOCK_'))
      )) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: uid,
            recipientRole: 'USER',
            type: 'ONE_KILL_REPORT_RESOLVED',
            title: `${matchModeLabel} Wrong Mode Report Rejected`,
            message: `Admin reviewed your ${matchModeLabel} match and found no wrong-mode violation (${reasonText}). Match resumed normally with no penalty.`,
            matchId,
            metadata: {
              reportId: params.reportId,
              decision: REPORT_STATUSES.REJECTED,
              restoredStatus,
              gameMode: matchGameMode,
            },
          },
          now
        );
      }

      return {
        success: true,
        decision: REPORT_STATUSES.REJECTED,
        reportId: params.reportId,
        matchId,
        matchStatus: restoredStatus,
        penaltyApplied: 0,
      };
    }

    if (params.decision === REPORT_STATUSES.INSUFFICIENT_EVIDENCE) {
      const reasonText =
        cleanNotes || 'Insufficient proof provided. Please upload clearer screenshot evidence showing the game mode.';
      const requestMore = params.requestAdditionalEvidence !== false;

      transaction.update(reportRef, {
        status: REPORT_STATUSES.INSUFFICIENT_EVIDENCE,
        penaltyApplied: false,
        penaltyAmount: 0,
        additionalEvidenceRequested: requestMore,
        reviewedBy: params.adminId,
        reviewedByName: adminName,
        reviewedAt: now,
        adminNotes: reasonText,
        updatedAt: now,
      });

      transaction.update(matchRef, {
        status: MATCH_STATUSES.DISPUTED,
        frozen: true,
        requiresAdminReview: true,
        wrongModeDisputeOutcome: REPORT_STATUSES.INSUFFICIENT_EVIDENCE,
        disputeNotes: `Admin marked wrong-mode report Insufficient Evidence: ${reasonText}`,
        updatedAt: now,
      });
      syncLiveMatchInTransaction(
        db,
        transaction,
        matchId,
        { ...matchData, status: MATCH_STATUSES.DISPUTED, frozen: true, updatedAt: now },
        { now }
      );

      const auditRef = db.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        action: isOneKillMatch
          ? 'ONE_KILL_DISPUTE_INSUFFICIENT_EVIDENCE'
          : 'CLASSIC_WRONG_MODE_INSUFFICIENT_EVIDENCE',
        target: matchId,
        reportId: params.reportId,
        adminUserId: params.adminId,
        adminName,
        additionalEvidenceRequested: requestMore,
        reason: reasonText,
        timestamp: now,
      });

      if (reportData.reporterId && !String(reportData.reporterId).startsWith('MOCK_')) {
        writeNotificationInTransaction(
          transaction,
          db,
          {
            userId: reportData.reporterId,
            recipientRole: 'USER',
            type: 'ONE_KILL_REPORT_RESOLVED',
            title: `Additional Evidence Requested (${matchModeLabel} Report)`,
            message: requestMore
              ? `Admin marked your ${matchModeLabel} wrong-mode report as Insufficient Evidence. You may submit clearer proof: ${reasonText}`
              : `Admin placed your ${matchModeLabel} wrong-mode report on hold: ${reasonText}`,
            matchId,
            metadata: {
              reportId: params.reportId,
              decision: REPORT_STATUSES.INSUFFICIENT_EVIDENCE,
              additionalEvidenceRequested: requestMore,
              gameMode: matchGameMode,
            },
          },
          now
        );
      }

      return {
        success: true,
        decision: REPORT_STATUSES.INSUFFICIENT_EVIDENCE,
        reportId: params.reportId,
        matchId,
        matchStatus: MATCH_STATUSES.DISPUTED,
        additionalEvidenceRequested: requestMore,
        penaltyApplied: 0,
      };
    }

    throw new OneKillReportError(`Unsupported decision: ${params.decision}`, 400, 'INVALID_DECISION');
  });
}

export function computeImageSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}
