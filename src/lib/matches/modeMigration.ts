import {
  GAME_MODES,
  GameMode,
  MATCH_REPORTS_COLLECTION,
  PUBLIC_GAME_SECRETS_COLLECTION,
  getVerifiedGameMode,
} from './constants';

export type ModeResolutionStatus = 'VERIFIED' | 'AMBIGUOUS_NEEDS_REVIEW';

export interface ModeClassificationResult {
  gameMode: GameMode | null;
  status: ModeResolutionStatus;
  needsAdminReview: boolean;
  reason: string;
  migrated: boolean;
}

export interface MigrationAuditSummary {
  dryRun: boolean;
  matchesScanned: number;
  matchesVerifiedClassic: number;
  matchesVerifiedOneKill: number;
  matchesMigrated: number;
  matchesFlaggedAmbiguous: number;
  publicGamesScanned: number;
  publicGamesVerifiedClassic: number;
  publicGamesVerifiedOneKill: number;
  publicGamesMigrated: number;
  publicGamesFlaggedAmbiguous: number;
  childRecordsUpdated: number;
  childRecordsFlaggedAmbiguous: number;
}

const MATCH_LINKED_TX_TYPES = new Set([
  'GAME_CREATE_LOCK',
  'GAME_CANCEL_REFUND',
  'GAME_AUTO_CANCEL_REFUND',
  'GAME_EXPIRED_REFUND',
  'MATCH_JOIN_LOCK',
  'MATCH_WIN',
  'MATCH_DRAW',
  'MATCH_REFUND',
  'MATCH_CLAIMS_REJECTED',
  'ONE_KILL_DISPUTE_REFUND',
  'PENALTY_ONE_KILL_WRONG_MODE',
]);

function hasOneKillSignalsOnRecord(data: Record<string, any> | null | undefined): boolean {
  if (!data) return false;
  if (data.gameMode === GAME_MODES.ONE_KILL) return true;
  if (
    Boolean(data.wrongModeReportId) ||
    (Array.isArray(data.wrongModeReportIds) && data.wrongModeReportIds.length > 0) ||
    Boolean(data.wrongModeDisputeOutcome) ||
    data.oneKillPenaltyApplied === true ||
    typeof data.oneKillPenaltyAmount === 'number' ||
    Boolean(data.oneKillPenaltyTxId) ||
    data.roomCodeWarningConfirmed === true ||
    data.roomCodeWarningConfirmedByCreator === true ||
    data.roomCodeWarningConfirmedByJoiner === true
  ) {
    return true;
  }

  const textSignals = [
    data.reason,
    data.decisionMethod,
    data.disputeNotes,
    data.description,
    data.cancelledReason,
  ]
    .filter((v): v is string => typeof v === 'string')
    .join(' ');

  if (
    /ONE_KILL|1\s*Kill|1\s*Goti|ADMIN_ONE_KILL_WRONG_MODE|WRONG_GAME_MODE_CLASSIC_CODE_IN_ONE_KILL/i.test(
      textSignals
    )
  ) {
    return true;
  }

  if (Array.isArray(data.statusHistory)) {
    for (const entry of data.statusHistory) {
      const s = `${entry?.status || ''} ${entry?.reason || ''}`;
      if (/ONE_KILL|1_KILL/i.test(s)) return true;
    }
  }

  return false;
}

function hasClassicSignalsOnRecord(data: Record<string, any> | null | undefined): boolean {
  if (!data) return false;
  if (data.gameMode === GAME_MODES.CLASSIC) return true;
  const desc = typeof data.description === 'string' ? data.description : '';
  if (/Ludo Classic Listing|Ludo Classic Match/i.test(desc)) return true;
  return false;
}

/**
 * Classifies an existing `matches` document strictly from deterministic evidence without guessing.
 */
export function classifyMatchRecord(params: {
  matchData: Record<string, any>;
  linkedPublicGame?: Record<string, any> | null;
  linkedReports?: Record<string, any>[];
  linkedEvidence?: Record<string, any>[];
  linkedSettlement?: Record<string, any> | null;
  linkedTransactions?: Record<string, any>[];
}): ModeClassificationResult {
  const {
    matchData,
    linkedPublicGame,
    linkedReports = [],
    linkedEvidence = [],
    linkedSettlement,
    linkedTransactions = [],
  } = params;

  const explicit = getVerifiedGameMode(matchData.gameMode);
  const oneKillSignals: string[] = [];
  const classicSignals: string[] = [];

  if (explicit === GAME_MODES.ONE_KILL) oneKillSignals.push('match.gameMode=ONE_KILL');
  if (explicit === GAME_MODES.CLASSIC) classicSignals.push('match.gameMode=CLASSIC');

  if (hasOneKillSignalsOnRecord({ ...matchData, gameMode: undefined })) {
    oneKillSignals.push('match_one_kill_fields');
  }
  if (linkedReports.length > 0) {
    oneKillSignals.push('linked_match_reports');
  }

  if (linkedPublicGame) {
    const pgMode = getVerifiedGameMode(linkedPublicGame.gameMode);
    if (pgMode === GAME_MODES.ONE_KILL || hasOneKillSignalsOnRecord(linkedPublicGame)) {
      oneKillSignals.push('linked_public_game_ONE_KILL');
    } else if (pgMode === GAME_MODES.CLASSIC) {
      classicSignals.push('linked_public_game_CLASSIC');
    }
  }

  for (const ev of linkedEvidence) {
    const m = getVerifiedGameMode(ev?.gameMode);
    if (m === GAME_MODES.ONE_KILL) oneKillSignals.push('linked_evidence_ONE_KILL');
    if (m === GAME_MODES.CLASSIC) classicSignals.push('linked_evidence_CLASSIC');
  }

  if (linkedSettlement) {
    const sMode = getVerifiedGameMode(linkedSettlement.gameMode);
    if (sMode === GAME_MODES.ONE_KILL || hasOneKillSignalsOnRecord(linkedSettlement)) {
      oneKillSignals.push('linked_settlement_ONE_KILL');
    } else if (sMode === GAME_MODES.CLASSIC) {
      classicSignals.push('linked_settlement_CLASSIC');
    }
  }

  for (const tx of linkedTransactions) {
    const txMode = getVerifiedGameMode(tx?.gameMode);
    if (
      txMode === GAME_MODES.ONE_KILL ||
      tx?.type === 'PENALTY_ONE_KILL_WRONG_MODE' ||
      tx?.type === 'ONE_KILL_DISPUTE_REFUND' ||
      hasOneKillSignalsOnRecord(tx)
    ) {
      oneKillSignals.push('linked_tx_ONE_KILL');
    } else if (txMode === GAME_MODES.CLASSIC || hasClassicSignalsOnRecord(tx)) {
      classicSignals.push('linked_tx_CLASSIC');
    }
  }

  if (oneKillSignals.length > 0 && classicSignals.length > 0) {
    return {
      gameMode: null,
      status: 'AMBIGUOUS_NEEDS_REVIEW',
      needsAdminReview: true,
      reason: `Conflicting mode signals (${oneKillSignals[0]} vs ${classicSignals[0]})`,
      migrated: false,
    };
  }

  if (oneKillSignals.length > 0) {
    return {
      gameMode: GAME_MODES.ONE_KILL,
      status: 'VERIFIED',
      needsAdminReview: false,
      reason: explicit ? 'Verified explicit ONE_KILL' : `Migrated via ${oneKillSignals[0]}`,
      migrated: explicit !== GAME_MODES.ONE_KILL,
    };
  }

  if (classicSignals.length > 0) {
    return {
      gameMode: GAME_MODES.CLASSIC,
      status: 'VERIFIED',
      needsAdminReview: false,
      reason: explicit ? 'Verified explicit CLASSIC' : `Migrated via ${classicSignals[0]}`,
      migrated: explicit !== GAME_MODES.CLASSIC,
    };
  }

  return {
    gameMode: null,
    status: 'AMBIGUOUS_NEEDS_REVIEW',
    needsAdminReview: true,
    reason: 'Missing gameMode and no deterministic linked Classic/1-Kill marker found',
    migrated: false,
  };
}

/**
 * Classifies an existing `publicGames` listing strictly from deterministic evidence without guessing.
 */
export function classifyPublicGameRecord(params: {
  gameData: Record<string, any>;
  linkedMatch?: Record<string, any> | null;
  linkedSecret?: Record<string, any> | null;
  linkedTransactions?: Record<string, any>[];
}): ModeClassificationResult {
  const { gameData, linkedMatch, linkedSecret, linkedTransactions = [] } = params;
  const explicit = getVerifiedGameMode(gameData.gameMode);
  const oneKillSignals: string[] = [];
  const classicSignals: string[] = [];

  if (explicit === GAME_MODES.ONE_KILL) oneKillSignals.push('game.gameMode=ONE_KILL');
  if (explicit === GAME_MODES.CLASSIC) classicSignals.push('game.gameMode=CLASSIC');
  if (hasOneKillSignalsOnRecord({ ...gameData, gameMode: undefined })) {
    oneKillSignals.push('game_one_kill_fields');
  }

  if (linkedMatch) {
    const mMode = getVerifiedGameMode(linkedMatch.gameMode);
    if (mMode === GAME_MODES.ONE_KILL || hasOneKillSignalsOnRecord(linkedMatch)) {
      oneKillSignals.push('linked_match_ONE_KILL');
    } else if (mMode === GAME_MODES.CLASSIC) {
      classicSignals.push('linked_match_CLASSIC');
    }
  }

  if (linkedSecret) {
    const sMode = getVerifiedGameMode(linkedSecret.gameMode);
    if (sMode === GAME_MODES.ONE_KILL) oneKillSignals.push('linked_secret_ONE_KILL');
    if (sMode === GAME_MODES.CLASSIC) classicSignals.push('linked_secret_CLASSIC');
  }

  for (const tx of linkedTransactions) {
    const txMode = getVerifiedGameMode(tx?.gameMode);
    if (txMode === GAME_MODES.ONE_KILL || hasOneKillSignalsOnRecord(tx)) {
      oneKillSignals.push('linked_tx_ONE_KILL');
    } else if (txMode === GAME_MODES.CLASSIC || hasClassicSignalsOnRecord(tx)) {
      classicSignals.push('linked_tx_CLASSIC');
    }
  }

  if (oneKillSignals.length > 0 && classicSignals.length > 0) {
    return {
      gameMode: null,
      status: 'AMBIGUOUS_NEEDS_REVIEW',
      needsAdminReview: true,
      reason: `Conflicting listing mode signals (${oneKillSignals[0]} vs ${classicSignals[0]})`,
      migrated: false,
    };
  }

  if (oneKillSignals.length > 0) {
    return {
      gameMode: GAME_MODES.ONE_KILL,
      status: 'VERIFIED',
      needsAdminReview: false,
      reason: explicit ? 'Verified explicit ONE_KILL' : `Migrated via ${oneKillSignals[0]}`,
      migrated: explicit !== GAME_MODES.ONE_KILL,
    };
  }

  if (classicSignals.length > 0) {
    return {
      gameMode: GAME_MODES.CLASSIC,
      status: 'VERIFIED',
      needsAdminReview: false,
      reason: explicit ? 'Verified explicit CLASSIC' : `Migrated via ${classicSignals[0]}`,
      migrated: explicit !== GAME_MODES.CLASSIC,
    };
  }

  return {
    gameMode: null,
    status: 'AMBIGUOUS_NEEDS_REVIEW',
    needsAdminReview: true,
    reason: 'Legacy listing lacks verifiable gameMode; flagged for admin review',
    migrated: false,
  };
}

/**
 * Safely audits and migrates verifiable legacy records while flagging ambiguous records
 * (`gameModeNeedsAdminReview: true`) without ever deleting data or guessing a mode.
 */
export async function runGameModeAuditAndMigration(
  db: FirebaseFirestore.Firestore,
  options: { adminId?: string; dryRun?: boolean; now?: number } = {}
): Promise<{
  summary: MigrationAuditSummary;
  ambiguousMatches: Array<{ id: string; matchId: string; status: string; reason: string; createdAt?: any }>;
  ambiguousPublicGames: Array<{ id: string; gameId: string; status: string; reason: string; createdAt?: any }>;
}> {
  const dryRun = Boolean(options.dryRun);
  const now = options.now ?? Date.now();

  const [
    matchesSnap,
    publicGamesSnap,
    secretsSnap,
    evidenceSnap,
    settlementsSnap,
    reportsSnap,
    coinTxSnap,
    refTxSnap,
  ] = await Promise.all([
    db.collection('matches').get(),
    db.collection('publicGames').get(),
    db.collection(PUBLIC_GAME_SECRETS_COLLECTION).get(),
    db.collection('matchEvidence').get(),
    db.collection('settlements').get(),
    db.collection(MATCH_REPORTS_COLLECTION).get(),
    db.collection('coinTransactions').get(),
    db.collection('referralTransactions').get(),
  ]);

  const matchesById = new Map<string, Record<string, any>>();
  matchesSnap.forEach((doc) => matchesById.set(doc.id, { id: doc.id, ...doc.data() }));

  const publicGamesById = new Map<string, Record<string, any>>();
  const publicGamesByMatchId = new Map<string, Record<string, any>>();
  publicGamesSnap.forEach((doc) => {
    const pg = { id: doc.id, ...doc.data() } as Record<string, any>;
    publicGamesById.set(doc.id, pg);
    if (typeof pg.matchId === 'string' && pg.matchId) {
      publicGamesByMatchId.set(pg.matchId, pg);
    }
  });

  const secretsById = new Map<string, Record<string, any>>();
  secretsSnap.forEach((doc) => secretsById.set(doc.id, doc.data()));

  const reportsByMatchId = new Map<string, Record<string, any>[]>();
  reportsSnap.forEach((doc) => {
    const d = { id: doc.id, ...doc.data() } as Record<string, any>;
    const mId = String(d.matchId || '');
    if (mId) {
      reportsByMatchId.set(mId, [...(reportsByMatchId.get(mId) || []), d]);
    }
  });

  const evidenceByMatchId = new Map<string, Record<string, any>[]>();
  evidenceSnap.forEach((doc) => {
    const d = { id: doc.id, ...doc.data() } as Record<string, any>;
    const mId = String(d.matchId || '');
    if (mId) {
      evidenceByMatchId.set(mId, [...(evidenceByMatchId.get(mId) || []), d]);
    }
  });

  const settlementsByMatchId = new Map<string, Record<string, any>>();
  settlementsSnap.forEach((doc) => {
    const d = { id: doc.id, ...doc.data() } as Record<string, any>;
    const mId = String(d.matchId || doc.id.replace(/^STL_/, ''));
    if (mId) settlementsByMatchId.set(mId, d);
  });

  const txByRefId = new Map<string, Record<string, any>[]>();
  coinTxSnap.forEach((doc) => {
    const d = { id: doc.id, ...doc.data() } as Record<string, any>;
    const keys = [d.matchId, d.referenceId].filter((v): v is string => typeof v === 'string' && Boolean(v));
    for (const k of Array.from(new Set(keys))) {
      txByRefId.set(k, [...(txByRefId.get(k) || []), d]);
    }
  });

  const summary: MigrationAuditSummary = {
    dryRun,
    matchesScanned: matchesSnap.size,
    matchesVerifiedClassic: 0,
    matchesVerifiedOneKill: 0,
    matchesMigrated: 0,
    matchesFlaggedAmbiguous: 0,
    publicGamesScanned: publicGamesSnap.size,
    publicGamesVerifiedClassic: 0,
    publicGamesVerifiedOneKill: 0,
    publicGamesMigrated: 0,
    publicGamesFlaggedAmbiguous: 0,
    childRecordsUpdated: 0,
    childRecordsFlaggedAmbiguous: 0,
  };

  const resolvedMatchModes = new Map<string, ModeClassificationResult>();
  const resolvedGameModes = new Map<string, ModeClassificationResult>();
  const ambiguousMatches: Array<{ id: string; matchId: string; status: string; reason: string; createdAt?: any }> = [];
  const ambiguousPublicGames: Array<{ id: string; gameId: string; status: string; reason: string; createdAt?: any }> = [];
  const pendingWrites: Array<{ ref: FirebaseFirestore.DocumentReference; updates: Record<string, any> }> = [];

  for (const doc of matchesSnap.docs) {
    const data = doc.data();
    const linkedPg =
      (data.publicGameId ? publicGamesById.get(data.publicGameId) || null : null) ||
      publicGamesByMatchId.get(doc.id) ||
      null;
    const res = classifyMatchRecord({
      matchData: data,
      linkedPublicGame: linkedPg,
      linkedReports: reportsByMatchId.get(doc.id) || [],
      linkedEvidence: evidenceByMatchId.get(doc.id) || [],
      linkedSettlement: settlementsByMatchId.get(doc.id) || null,
      linkedTransactions: txByRefId.get(doc.id) || [],
    });
    resolvedMatchModes.set(doc.id, res);

    if (res.gameMode === GAME_MODES.CLASSIC) summary.matchesVerifiedClassic += 1;
    else if (res.gameMode === GAME_MODES.ONE_KILL) summary.matchesVerifiedOneKill += 1;
    else {
      summary.matchesFlaggedAmbiguous += 1;
      ambiguousMatches.push({
        id: doc.id,
        matchId: data.matchId || doc.id,
        status: data.status || 'UNKNOWN',
        reason: res.reason,
        createdAt: data.createdAt,
      });
    }

    if (res.migrated) summary.matchesMigrated += 1;

    const alreadyTagged =
      data.gameMode === res.gameMode &&
      data.gameModeStatus === res.status &&
      Boolean(data.gameModeNeedsAdminReview) === res.needsAdminReview;

    if (!alreadyTagged) {
      pendingWrites.push({
        ref: doc.ref,
        updates: {
          gameMode: res.gameMode,
          gameModeVerified: res.gameMode !== null,
          gameModeStatus: res.status,
          gameModeNeedsAdminReview: res.needsAdminReview,
          gameModeAuditReason: res.reason,
          ...(res.migrated ? { gameModeMigratedFromLegacy: true } : {}),
          gameModeAuditedAt: now,
        },
      });
    }
  }

  for (const doc of publicGamesSnap.docs) {
    const data = doc.data();
    const linkedMatch = data.matchId ? matchesById.get(data.matchId) || null : null;
    const resolvedLinkedMatchMode = data.matchId ? resolvedMatchModes.get(data.matchId)?.gameMode : null;
    const effectiveLinkedMatch = linkedMatch
      ? { ...linkedMatch, gameMode: resolvedLinkedMatchMode ?? linkedMatch.gameMode }
      : null;

    const res = classifyPublicGameRecord({
      gameData: data,
      linkedMatch: effectiveLinkedMatch,
      linkedSecret: secretsById.get(doc.id) || null,
      linkedTransactions: txByRefId.get(doc.id) || [],
    });
    resolvedGameModes.set(doc.id, res);

    if (res.gameMode === GAME_MODES.CLASSIC) summary.publicGamesVerifiedClassic += 1;
    else if (res.gameMode === GAME_MODES.ONE_KILL) summary.publicGamesVerifiedOneKill += 1;
    else {
      summary.publicGamesFlaggedAmbiguous += 1;
      ambiguousPublicGames.push({
        id: doc.id,
        gameId: data.gameId || doc.id,
        status: data.status || 'UNKNOWN',
        reason: res.reason,
        createdAt: data.createdAt,
      });
    }

    if (res.migrated) summary.publicGamesMigrated += 1;

    const alreadyTagged =
      data.gameMode === res.gameMode &&
      data.gameModeStatus === res.status &&
      Boolean(data.gameModeNeedsAdminReview) === res.needsAdminReview;

    if (!alreadyTagged) {
      pendingWrites.push({
        ref: doc.ref,
        updates: {
          gameMode: res.gameMode,
          gameModeVerified: res.gameMode !== null,
          gameModeStatus: res.status,
          gameModeNeedsAdminReview: res.needsAdminReview,
          gameModeAuditReason: res.reason,
          ...(res.migrated ? { gameModeMigratedFromLegacy: true } : {}),
          gameModeAuditedAt: now,
        },
      });
    }
  }

  // Propagate verified or ambiguous classification to linked child records cleanly
  const propagateChildDoc = (
    doc: FirebaseFirestore.QueryDocumentSnapshot,
    parentMode: ModeClassificationResult | undefined
  ) => {
    const data = doc.data();
    const ownValid = getVerifiedGameMode(data.gameMode);
    if (ownValid && !parentMode?.needsAdminReview) {
      if (!data.gameModeVerified) {
        pendingWrites.push({
          ref: doc.ref,
          updates: {
            gameModeVerified: true,
            gameModeStatus: 'VERIFIED',
            gameModeNeedsAdminReview: false,
            gameModeAuditedAt: now,
          },
        });
        summary.childRecordsUpdated += 1;
      }
      return;
    }

    if (parentMode?.gameMode) {
      summary.childRecordsUpdated += 1;
      if (data.gameMode !== parentMode.gameMode || !data.gameModeVerified) {
        pendingWrites.push({
          ref: doc.ref,
          updates: {
            gameMode: parentMode.gameMode,
            gameModeVerified: true,
            gameModeStatus: 'VERIFIED',
            gameModeNeedsAdminReview: false,
            gameModeMigratedFromLegacy: true,
            gameModeAuditedAt: now,
          },
        });
      }
    } else if (!ownValid) {
      summary.childRecordsFlaggedAmbiguous += 1;
      if (!data.gameModeNeedsAdminReview) {
        pendingWrites.push({
          ref: doc.ref,
          updates: {
            gameMode: null,
            gameModeVerified: false,
            gameModeStatus: 'AMBIGUOUS_NEEDS_REVIEW',
            gameModeNeedsAdminReview: true,
            gameModeAuditedAt: now,
          },
        });
      }
    }
  };

  evidenceSnap.forEach((doc) => {
    const mId = String(doc.data().matchId || '');
    propagateChildDoc(doc, mId ? resolvedMatchModes.get(mId) : undefined);
  });

  settlementsSnap.forEach((doc) => {
    const mId = String(doc.data().matchId || doc.id.replace(/^STL_/, ''));
    propagateChildDoc(doc, mId ? resolvedMatchModes.get(mId) : undefined);
  });

  reportsSnap.forEach((doc) => {
    const mId = String(doc.data().matchId || '');
    const parent = mId ? resolvedMatchModes.get(mId) : undefined;
    if (!parent || parent.gameMode === GAME_MODES.ONE_KILL) {
      propagateChildDoc(doc, {
        gameMode: GAME_MODES.ONE_KILL,
        status: 'VERIFIED',
        needsAdminReview: false,
        reason: 'Wrong-mode report belongs strictly to ONE_KILL',
        migrated: false,
      });
    } else {
      propagateChildDoc(doc, {
        gameMode: null,
        status: 'AMBIGUOUS_NEEDS_REVIEW',
        needsAdminReview: true,
        reason: 'Report references a non-ONE_KILL parent match; requires admin review',
        migrated: false,
      });
    }
  });

  refTxSnap.forEach((doc) => {
    const mId = String(doc.data().matchId || doc.id.replace(/^REF_/, ''));
    propagateChildDoc(doc, mId ? resolvedMatchModes.get(mId) : undefined);
  });

  coinTxSnap.forEach((doc) => {
    const d = doc.data();
    if (!MATCH_LINKED_TX_TYPES.has(String(d.type || ''))) return;
    const mId = typeof d.matchId === 'string' ? d.matchId : '';
    const refId = typeof d.referenceId === 'string' ? d.referenceId : '';
    const parent =
      (mId ? resolvedMatchModes.get(mId) : undefined) ||
      (refId ? resolvedMatchModes.get(refId) || resolvedGameModes.get(refId) : undefined);
    propagateChildDoc(doc, parent);
  });

  if (!dryRun && pendingWrites.length > 0) {
    // Execute updates in chunks (compatible with both real Firestore and test DB)
    const chunkSize = 350;
    for (let i = 0; i < pendingWrites.length; i += chunkSize) {
      const slice = pendingWrites.slice(i, i + chunkSize);
      await Promise.all(slice.map((op) => op.ref.update(op.updates)));
    }

    if (options.adminId) {
      await db.collection('auditLogs').doc().set({
        action: 'GAME_MODE_AUDIT_MIGRATION',
        adminId: options.adminId,
        summary,
        timestamp: now,
      });
    }
  }

  return {
    summary,
    ambiguousMatches,
    ambiguousPublicGames,
  };
}

/**
 * Allows an authorized administrator to manually classify an ambiguous legacy match or public listing
 * and safely propagate that verified mode to all linked child records.
 */
export async function assignManualGameModeReview(
  db: FirebaseFirestore.Firestore,
  params: {
    recordType: 'match' | 'publicGame';
    recordId: string;
    gameMode: GameMode;
    adminId: string;
    reason?: string;
    now?: number;
  }
) {
  const now = params.now ?? Date.now();
  const modeUpdates = {
    gameMode: params.gameMode,
    gameModeVerified: true,
    gameModeStatus: 'VERIFIED',
    gameModeNeedsAdminReview: false,
    gameModeAuditReason: params.reason?.trim() || `Manually verified by admin (${params.adminId})`,
    gameModeReviewedBy: params.adminId,
    gameModeAuditedAt: now,
  };

  if (params.recordType === 'publicGame') {
    const gameRef = db.collection('publicGames').doc(params.recordId);
    const gameSnap = await gameRef.get();
    if (!gameSnap.exists) {
      throw new Error('Public game listing not found.');
    }
    const gData = gameSnap.data()!;
    await gameRef.update(modeUpdates);

    const txByRef = await db.collection('coinTransactions').where('referenceId', '==', params.recordId).get();
    await Promise.all(txByRef.docs.map((d) => d.ref.update(modeUpdates)));

    const secretRef = db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(params.recordId);
    const secretSnap = await secretRef.get();
    if (secretSnap.exists) {
      await secretRef.update({ gameMode: params.gameMode });
    }

    if (gData.matchId) {
      await assignManualGameModeReview(db, {
        recordType: 'match',
        recordId: String(gData.matchId),
        gameMode: params.gameMode,
        adminId: params.adminId,
        reason: params.reason,
        now,
      });
    }
  } else {
    const matchRef = db.collection('matches').doc(params.recordId);
    const matchSnap = await matchRef.get();
    if (!matchSnap.exists) {
      throw new Error('Match not found.');
    }
    const mData = matchSnap.data()!;
    await matchRef.update(modeUpdates);

    const linkedPgDocs = await Promise.all([
      mData.publicGameId ? db.collection('publicGames').doc(String(mData.publicGameId)).get() : Promise.resolve(null),
      db.collection('publicGames').where('matchId', '==', params.recordId).get(),
    ]);
    const pgUpdates = new Map<string, FirebaseFirestore.DocumentReference>();
    if (linkedPgDocs[0] && linkedPgDocs[0].exists) {
      pgUpdates.set(linkedPgDocs[0].id, linkedPgDocs[0].ref);
    }
    linkedPgDocs[1].docs.forEach((d) => pgUpdates.set(d.id, d.ref));
    await Promise.all(Array.from(pgUpdates.values()).map((ref) => ref.update(modeUpdates)));

    const [evSnap, txRefSnap, txMatchSnap] = await Promise.all([
      db.collection('matchEvidence').where('matchId', '==', params.recordId).get(),
      db.collection('coinTransactions').where('referenceId', '==', params.recordId).get(),
      db.collection('coinTransactions').where('matchId', '==', params.recordId).get(),
    ]);

    const stlRef = db.collection('settlements').doc(`STL_${params.recordId}`);
    const refTxRef = db.collection('referralTransactions').doc(`REF_${params.recordId}`);
    const [stlSnap, refTxSnap] = await Promise.all([stlRef.get(), refTxRef.get()]);

    const seenTxIds = new Set<string>();
    const txDocs = [...txRefSnap.docs, ...txMatchSnap.docs].filter((d) => {
      if (seenTxIds.has(d.id)) return false;
      seenTxIds.add(d.id);
      return true;
    });

    await Promise.all([
      ...evSnap.docs.map((d) => d.ref.update(modeUpdates)),
      ...txDocs.map((d) => d.ref.update(modeUpdates)),
      ...(stlSnap.exists ? [stlRef.update(modeUpdates)] : []),
      ...(refTxSnap.exists ? [refTxRef.update(modeUpdates)] : []),
    ]);
  }

  await db.collection('auditLogs').doc().set({
    action: 'ADMIN_ASSIGN_GAME_MODE',
    recordType: params.recordType,
    target: params.recordId,
    gameMode: params.gameMode,
    adminId: params.adminId,
    reason: modeUpdates.gameModeAuditReason,
    timestamp: now,
  });

  return { success: true, recordType: params.recordType, recordId: params.recordId, gameMode: params.gameMode };
}

/**
 * Bulk-classifies all remaining unverified/ambiguous legacy matches and public listings
 * (`gameModeNeedsAdminReview == true` or missing/invalid `gameMode`) using admin confirmation.
 */
export async function assignAllAmbiguousLegacyRecords(
  db: FirebaseFirestore.Firestore,
  params: {
    gameMode: GameMode;
    adminId: string;
    scope?: 'ALL' | 'MATCHES' | 'PUBLIC_GAMES';
    reason?: string;
    now?: number;
  }
) {
  const now = params.now ?? Date.now();
  const scope = params.scope || 'ALL';
  const isAmbiguous = (d: Record<string, any> | undefined): boolean => {
    if (!d) return false;
    if (d.gameModeNeedsAdminReview === true || d.gameModeStatus === 'AMBIGUOUS_NEEDS_REVIEW') return true;
    return !getVerifiedGameMode(d.gameMode);
  };

  let updatedMatches = 0;
  let updatedPublicGames = 0;

  if (scope === 'ALL' || scope === 'MATCHES') {
    const matchesSnap = await db.collection('matches').get();
    for (const doc of matchesSnap.docs) {
      if (isAmbiguous(doc.data())) {
        await assignManualGameModeReview(db, {
          recordType: 'match',
          recordId: doc.id,
          gameMode: params.gameMode,
          adminId: params.adminId,
          reason: params.reason || `Bulk admin classification (${params.gameMode})`,
          now,
        });
        updatedMatches += 1;
      }
    }
  }

  if (scope === 'ALL' || scope === 'PUBLIC_GAMES') {
    const publicGamesSnap = await db.collection('publicGames').get();
    for (const doc of publicGamesSnap.docs) {
      if (isAmbiguous(doc.data())) {
        await assignManualGameModeReview(db, {
          recordType: 'publicGame',
          recordId: doc.id,
          gameMode: params.gameMode,
          adminId: params.adminId,
          reason: params.reason || `Bulk admin classification (${params.gameMode})`,
          now,
        });
        updatedPublicGames += 1;
      }
    }
  }

  return {
    success: true,
    scope,
    gameMode: params.gameMode,
    updatedMatches,
    updatedPublicGames,
  };
}
