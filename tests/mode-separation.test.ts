import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GAME_MODES,
  MATCH_REPORTS_COLLECTION,
  MATCH_STATUSES,
  PUBLIC_GAME_SECRETS_COLLECTION,
  getVerifiedGameMode,
  isRecordAmbiguousGameMode,
  isRecordInGameMode,
  isValidGameMode,
} from '@/lib/matches/constants';
import {
  cancelPublicGameListing,
  createPublicGameListing,
  expirePublicGameListing,
  getCreatorListingRoomCode,
  joinPublicGameListing,
  MatchmakingError,
} from '@/lib/matches/matchmaking';
import {
  declareMatchWinnerOrResolveDispute,
  finalizeEvidenceSubmission,
  MatchVerificationError,
  startResultSubmissionTimer,
  submitMatchEvidence,
} from '@/lib/matches/verification';
import {
  OneKillReportError,
  submitWrongModeReport,
} from '@/lib/matches/oneKillReports';
import {
  assignAllAmbiguousLegacyRecords,
  assignManualGameModeReview,
  classifyMatchRecord,
  classifyPublicGameRecord,
  runGameModeAuditAndMigration,
} from '@/lib/matches/modeMigration';

function applyUpdates(target: Record<string, any>, updates: Record<string, any>) {
  const next = { ...target };
  for (const [k, v] of Object.entries(updates)) {
    if (k.includes('.')) {
      const parts = k.split('.');
      let cur = next;
      for (let i = 0; i < parts.length - 1; i++) {
        cur[parts[i]] = cur[parts[i]] && typeof cur[parts[i]] === 'object' ? { ...cur[parts[i]] } : {};
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = v;
    } else {
      next[k] = v;
    }
  }
  return next;
}

class ModeSeparationFirestore {
  private collections: Map<string, Map<string, Record<string, any>>> = new Map();
  private docVersions: Map<string, number> = new Map();
  private colVersions: Map<string, number> = new Map();
  private autoIdCounter = 0;

  private ensureCol(path: string) {
    let col = this.collections.get(path);
    if (!col) {
      col = new Map();
      this.collections.set(path, col);
    }
    return col;
  }

  private nextId(prefix = 'doc') {
    this.autoIdCounter += 1;
    return `${prefix}_${this.autoIdCounter}`;
  }

  private deepClone<T>(val: T): T {
    if (val === undefined) throw new Error('Undefined value in Firestore write');
    return JSON.parse(JSON.stringify(val));
  }

  private getVersion(docPath: string): number {
    return this.docVersions.get(docPath) || 0;
  }

  private getColVersion(colPath: string): number {
    return this.colVersions.get(colPath) || 0;
  }

  private makeQuerySnapshot(
    colPath: string,
    filters: Array<{ field: string; op: string; value: any }>,
    maxLimit?: number
  ) {
    const col = this.ensureCol(colPath);
    let rows = Array.from(col.entries()).map(([id, data]) => ({
      id,
      ref: this.makeDocRef(colPath, id),
      data: () => this.deepClone(data),
    }));

    for (const f of filters) {
      rows = rows.filter((r) => {
        const v = r.data()[f.field];
        if (f.op === '==') return v === f.value;
        if (f.op === 'in') return Array.isArray(f.value) && f.value.includes(v);
        if (f.op === '<=') return typeof v === 'number' && v <= f.value;
        return false;
      });
    }

    if (typeof maxLimit === 'number') {
      rows = rows.slice(0, maxLimit);
    }

    return {
      empty: rows.length === 0,
      size: rows.length,
      docs: rows.map((row) => ({ ...row, exists: true })),
      forEach: (cb: (doc: any) => void) => rows.forEach(cb),
    };
  }

  private makeDocRef(colPath: string, id?: string): any {
    const docId = id || this.nextId(colPath.replace(/\//g, '_').slice(0, 6));
    const fullPath = `${colPath}/${docId}`;
    return {
      id: docId,
      path: fullPath,
      collectionName: colPath,
      collection: (subName: string) => this.collection(`${fullPath}/${subName}`),
      get: async () => {
        const col = this.ensureCol(colPath);
        const data = col.get(docId);
        return {
          exists: Boolean(data),
          id: docId,
          ref: this.makeDocRef(colPath, docId),
          data: () => (data ? this.deepClone(data) : undefined),
        };
      },
      set: async (data: Record<string, any>, opts?: { merge?: boolean }) => {
        const col = this.ensureCol(colPath);
        const prev = col.get(docId) || {};
        const cloned = this.deepClone(data);
        col.set(docId, opts?.merge ? { ...prev, ...cloned } : cloned);
        this.docVersions.set(fullPath, this.getVersion(fullPath) + 1);
        this.colVersions.set(colPath, this.getColVersion(colPath) + 1);
      },
      update: async (updates: Record<string, any>) => {
        const col = this.ensureCol(colPath);
        const prev = col.get(docId);
        if (!prev) throw new Error(`Missing document ${fullPath}`);
        col.set(docId, applyUpdates(this.deepClone(prev), this.deepClone(updates)));
        this.docVersions.set(fullPath, this.getVersion(fullPath) + 1);
        this.colVersions.set(colPath, this.getColVersion(colPath) + 1);
      },
      delete: async () => {
        const col = this.ensureCol(colPath);
        col.delete(docId);
        this.docVersions.set(fullPath, this.getVersion(fullPath) + 1);
        this.colVersions.set(colPath, this.getColVersion(colPath) + 1);
      },
    };
  }

  collection(colPath: string): any {
    const buildQuery = (
      filters: Array<{ field: string; op: string; value: any }> = [],
      maxLimit?: number
    ): any => ({
      _isQuery: true,
      colPath,
      filters,
      maxLimit,
      where: (field: string, op: string, value: any) =>
        buildQuery([...filters, { field, op, value }], maxLimit),
      limit: (n: number) => buildQuery(filters, n),
      get: async () => this.makeQuerySnapshot(colPath, filters, maxLimit),
    });

    return {
      doc: (id?: string) => this.makeDocRef(colPath, id),
      where: (field: string, op: string, value: any) => buildQuery([{ field, op, value }]),
      limit: (n: number) => buildQuery([], n),
      get: async () => this.makeQuerySnapshot(colPath, []),
    };
  }

  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const maxAttempts = 8;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let wrote = false;
      const readDocVersions = new Map<string, number>();
      const readColVersions = new Map<string, number>();
      const pendingOps: Array<{ colPath: string; docId: string; fullPath: string; exec: () => void }> = [];

      const tx = {
        get: async (target: any) => {
          if (wrote) {
            throw new Error('FIRESTORE_ORDER_VIOLATION: transaction.get after write');
          }
          if (target?._isQuery) {
            if (!readColVersions.has(target.colPath)) {
              readColVersions.set(target.colPath, this.getColVersion(target.colPath));
            }
            const snap = await target.get();
            for (const d of snap.docs) {
              const p = `${target.colPath}/${d.id}`;
              if (!readDocVersions.has(p)) {
                readDocVersions.set(p, this.getVersion(p));
              }
            }
            return snap;
          }
          if (!readDocVersions.has(target.path)) {
            readDocVersions.set(target.path, this.getVersion(target.path));
          }
          await Promise.resolve();
          return await target.get();
        },
        set: (ref: any, data: Record<string, any>, opts?: { merge?: boolean }) => {
          wrote = true;
          const cloned = this.deepClone(data);
          pendingOps.push({
            colPath: ref.collectionName,
            docId: ref.id,
            fullPath: ref.path,
            exec: () => {
              const col = this.ensureCol(ref.collectionName);
              const prev = col.get(ref.id) || {};
              col.set(ref.id, opts?.merge ? { ...prev, ...cloned } : cloned);
            },
          });
        },
        update: (ref: any, updates: Record<string, any>) => {
          wrote = true;
          const cloned = this.deepClone(updates);
          pendingOps.push({
            colPath: ref.collectionName,
            docId: ref.id,
            fullPath: ref.path,
            exec: () => {
              const col = this.ensureCol(ref.collectionName);
              const prev = col.get(ref.id);
              if (!prev) throw new Error(`Missing document ${ref.path}`);
              col.set(ref.id, applyUpdates(prev, cloned));
            },
          });
        },
        delete: (ref: any) => {
          wrote = true;
          pendingOps.push({
            colPath: ref.collectionName,
            docId: ref.id,
            fullPath: ref.path,
            exec: () => {
              const col = this.ensureCol(ref.collectionName);
              col.delete(ref.id);
            },
          });
        },
      };

      const res = await fn(tx);

      let conflicted = false;
      for (const [docPath, v] of readDocVersions.entries()) {
        if (this.getVersion(docPath) !== v) {
          conflicted = true;
          break;
        }
      }
      if (!conflicted) {
        for (const [colPath, v] of readColVersions.entries()) {
          if (this.getColVersion(colPath) !== v) {
            conflicted = true;
            break;
          }
        }
      }

      if (conflicted) continue;

      for (const op of pendingOps) {
        op.exec();
        this.docVersions.set(op.fullPath, this.getVersion(op.fullPath) + 1);
        this.colVersions.set(op.colPath, this.getColVersion(op.colPath) + 1);
      }
      return res;
    }

    throw new Error('Transaction failed due to repeated concurrent contention');
  }

  getAllDocs(colPath: string): Record<string, any>[] {
    const col = this.ensureCol(colPath);
    return Array.from(col.entries()).map(([id, data]) => ({ id, ...this.deepClone(data) }));
  }
}

async function setupWorld() {
  const memDb = new ModeSeparationFirestore();
  const db = memDb as any;
  const now = 1_760_500_000_000;

  await db.collection('settings').doc('platform').set({
    publicGameExpirationMinutes: 10,
    feeConfig: {
      feeMode: 'tiered',
      defaultFeePercent: 10,
      highStakesFeePercent: 6,
      highStakesThreshold: 500,
    },
    resultVerification: { autoSettleMode: 'AUTO_SETTLE' },
  });

  await db.collection('settings').doc('referrals').set({
    enabled: true,
    commissionPercentage: 2,
  });

  await db.collection('users').doc('userA').set({
    uid: 'userA',
    displayName: 'Player A',
    role: 'USER',
    balance: 2000,
    lockedBalance: 0,
  });
  await db.collection('users').doc('userB').set({
    uid: 'userB',
    displayName: 'Player B',
    role: 'USER',
    balance: 2000,
    lockedBalance: 0,
  });
  await db.collection('users').doc('referrerX').set({
    uid: 'referrerX',
    displayName: 'Referrer X',
    role: 'USER',
    balance: 500,
    lockedBalance: 0,
  });
  await db.collection('users').doc('admin1').set({
    uid: 'admin1',
    displayName: 'Chief Admin',
    role: 'ADMIN',
    balance: 0,
    lockedBalance: 0,
  });

  await db.collection('referrals').doc('userB').set({
    referredUserId: 'userB',
    referrerId: 'referrerX',
    status: 'ACTIVE',
    matchesPlayed: 0,
    totalWinningsProfit: 0,
    totalCommissionGenerated: 0,
  });

  return { db, memDb, now };
}

test('01. Strict gameMode helpers reject missing/invalid/ambiguous records without coercing to CLASSIC', () => {
  assert.equal(isValidGameMode('CLASSIC'), true);
  assert.equal(isValidGameMode('ONE_KILL'), true);
  assert.equal(isValidGameMode(undefined), false);
  assert.equal(isValidGameMode(null), false);
  assert.equal(isValidGameMode('TURBO'), false);

  assert.equal(getVerifiedGameMode('CLASSIC'), 'CLASSIC');
  assert.equal(getVerifiedGameMode('ONE_KILL'), 'ONE_KILL');
  assert.equal(getVerifiedGameMode(undefined), null);

  assert.equal(isRecordAmbiguousGameMode({}), true);
  assert.equal(isRecordAmbiguousGameMode({ gameMode: 'CLASSIC', gameModeNeedsAdminReview: true }), true);
  assert.equal(isRecordAmbiguousGameMode({ gameMode: 'CLASSIC', gameModeStatus: 'AMBIGUOUS_NEEDS_REVIEW' }), true);
  assert.equal(isRecordAmbiguousGameMode({ gameMode: 'ONE_KILL', gameModeNeedsAdminReview: false }), false);

  assert.equal(isRecordInGameMode({ gameMode: 'CLASSIC' }, GAME_MODES.CLASSIC), true);
  assert.equal(isRecordInGameMode({ gameMode: 'CLASSIC' }, GAME_MODES.ONE_KILL), false);
  assert.equal(isRecordInGameMode({}, GAME_MODES.CLASSIC), false);
  assert.equal(isRecordInGameMode({ gameMode: 'CLASSIC', gameModeNeedsAdminReview: true }, GAME_MODES.CLASSIC), false);
});

test('02. Listing creation & manual cancellation strictly isolate modes and stamp per-listing gameMode', async () => {
  const { db, memDb, now } = await setupWorld();

  const classicListing = await createPublicGameListing(db, {
    userId: 'userA',
    entryFee: 100,
    roomCode: '11223344',
    gameMode: GAME_MODES.CLASSIC,
    now,
  });
  const oneKillListing = await createPublicGameListing(db, {
    userId: 'userA',
    entryFee: 200,
    roomCode: '55667788',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 1,
  });

  const allGames = memDb.getAllDocs('publicGames');
  const classicOpen = allGames.filter((g) => isRecordInGameMode(g, GAME_MODES.CLASSIC));
  const oneKillOpen = allGames.filter((g) => isRecordInGameMode(g, GAME_MODES.ONE_KILL));
  assert.equal(classicOpen.length, 1);
  assert.equal(oneKillOpen.length, 1);
  assert.equal(classicOpen[0].gameId, classicListing.gameId);
  assert.equal(oneKillOpen[0].gameId, oneKillListing.gameId);

  // Reading room code with wrong expectedGameMode rejects
  await assert.rejects(
    () =>
      getCreatorListingRoomCode(db, {
        gameId: oneKillListing.gameId,
        userId: 'userA',
        expectedGameMode: GAME_MODES.CLASSIC,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'GAME_MODE_MISMATCH'
  );

  // Attempting to cancel a ONE_KILL listing from CLASSIC context fails cleanly
  await assert.rejects(
    () =>
      cancelPublicGameListing(db, {
        gameId: oneKillListing.gameId,
        userId: 'userA',
        expectedGameMode: GAME_MODES.CLASSIC,
        now: now + 10,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'GAME_MODE_MISMATCH'
  );

  // Cancelling Classic listing ONLY cancels Classic listing and keeps ONE_KILL listing open
  const cancelRes = await cancelPublicGameListing(db, {
    gameId: classicListing.gameId,
    userId: 'userA',
    expectedGameMode: GAME_MODES.CLASSIC,
    now: now + 20,
  });
  assert.equal(cancelRes.refundedAmount, 100);

  const oneKillDoc = (await db.collection('publicGames').doc(oneKillListing.gameId).get()).data();
  assert.equal(oneKillDoc.status, 'OPEN');

  const refundTx = (await db.collection('coinTransactions').doc(`TX_REFUND_${classicListing.gameId}`).get()).data();
  assert.equal(refundTx.gameMode, GAME_MODES.CLASSIC);
  assert.equal(refundTx.type, 'GAME_CANCEL_REFUND');
});

test('03. Cross-mode join, ambiguous listing join, and mismatched expiration are blocked; auto-cancelled listings keep their own gameMode', async () => {
  const { db, now } = await setupWorld();

  const classicListing = await createPublicGameListing(db, {
    userId: 'userA',
    entryFee: 100,
    roomCode: '11223344',
    gameMode: GAME_MODES.CLASSIC,
    now,
  });
  const oneKillListing = await createPublicGameListing(db, {
    userId: 'userA',
    entryFee: 250,
    roomCode: '99887766',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 1,
  });

  // Cannot join ONE_KILL listing while claiming CLASSIC
  await assert.rejects(
    () =>
      joinPublicGameListing(db, {
        gameId: oneKillListing.gameId,
        joinerId: 'userB',
        expectedGameMode: GAME_MODES.CLASSIC,
        roomCodeWarningConfirmed: true,
        now: now + 5,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'GAME_MODE_MISMATCH'
  );

  // Cannot join CLASSIC listing while claiming ONE_KILL
  await assert.rejects(
    () =>
      joinPublicGameListing(db, {
        gameId: classicListing.gameId,
        joinerId: 'userB',
        expectedGameMode: GAME_MODES.ONE_KILL,
        now: now + 5,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'GAME_MODE_MISMATCH'
  );

  // Ambiguous legacy listing cannot be joined until admin review completes
  await db.collection('publicGames').doc('LEGACY_GAME_1').set({
    gameId: 'LEGACY_GAME_1',
    creatorId: 'userA',
    creatorName: 'Player A',
    entryFee: 100,
    status: 'OPEN',
    coinsLocked: true,
    createdAt: now - 5000,
    expiresAt: now + 600_000,
    gameModeNeedsAdminReview: true,
    gameMode: null,
  });

  await assert.rejects(
    () =>
      joinPublicGameListing(db, {
        gameId: 'LEGACY_GAME_1',
        joinerId: 'userB',
        expectedGameMode: GAME_MODES.CLASSIC,
        now: now + 5,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'AMBIGUOUS_GAME_MODE'
  );

  // Mismatched expire call fails cleanly
  await assert.rejects(
    () =>
      expirePublicGameListing(db, {
        gameId: oneKillListing.gameId,
        expectedGameMode: GAME_MODES.CLASSIC,
        now: now + 900_000,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'GAME_MODE_MISMATCH'
  );

  // Valid join on CLASSIC listing auto-cancels creator's ONE_KILL & legacy open listings
  // and stamps the ONE_KILL refund transaction with gameMode: 'ONE_KILL'
  const joined = await joinPublicGameListing(db, {
    gameId: classicListing.gameId,
    joinerId: 'userB',
    expectedGameMode: GAME_MODES.CLASSIC,
    now: now + 10,
  });
  assert.equal(joined.gameMode, GAME_MODES.CLASSIC);

  const matchDoc = (await db.collection('matches').doc(joined.matchId).get()).data();
  assert.equal(matchDoc.gameMode, GAME_MODES.CLASSIC);
  assert.equal(matchDoc.gameModeVerified, true);
  assert.equal(matchDoc.gameModeStatus, 'VERIFIED');
  assert.equal(matchDoc.gameModeNeedsAdminReview, false);

  const autoCancelTxOneKill = (
    await db.collection('coinTransactions').doc(`TX_REFUND_${oneKillListing.gameId}`).get()
  ).data();
  assert.equal(autoCancelTxOneKill.type, 'GAME_AUTO_CANCEL_REFUND');
  assert.equal(autoCancelTxOneKill.gameMode, GAME_MODES.ONE_KILL);
});

test('04. Evidence, timer, settlements, referrals, wrong-mode guards & refunds strictly preserve match gameMode', async () => {
  const { db, memDb, now } = await setupWorld();

  const oneKillListing = await createPublicGameListing(db, {
    userId: 'userA',
    entryFee: 200,
    roomCode: '44556677',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now,
  });

  const joined = await joinPublicGameListing(db, {
    gameId: oneKillListing.gameId,
    joinerId: 'userB',
    expectedGameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 5,
  });

  // Cannot start timer claiming CLASSIC on a ONE_KILL match
  await assert.rejects(
    () =>
      startResultSubmissionTimer(db, {
        matchId: joined.matchId,
        callerId: 'userA',
        expectedGameMode: GAME_MODES.CLASSIC,
        now: now + 100,
      }),
    (err: any) => err instanceof MatchVerificationError && err.code === 'GAME_MODE_MISMATCH'
  );

  await startResultSubmissionTimer(db, {
    matchId: joined.matchId,
    callerId: 'userA',
    expectedGameMode: GAME_MODES.ONE_KILL,
    now: now + 100,
  });

  // Cannot submit evidence claiming CLASSIC on ONE_KILL match
  await assert.rejects(
    () =>
      submitMatchEvidence(db, {
        matchId: joined.matchId,
        callerId: 'userB',
        screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/win.png',
        cloudinaryPublicId: 'win_1',
        fileHash: 'hash_userB_win',
        mimeType: 'image/png',
        byteSize: 24000,
        width: 1080,
        height: 1920,
        claimedOutcome: 'WON',
        expectedGameMode: GAME_MODES.CLASSIC,
        now: now + 200,
      }),
    (err: any) => err instanceof MatchVerificationError && err.code === 'GAME_MODE_MISMATCH'
  );

  await submitMatchEvidence(db, {
    matchId: joined.matchId,
    callerId: 'userB',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/win.png',
    cloudinaryPublicId: 'win_1',
    fileHash: 'hash_userB_win',
    mimeType: 'image/png',
    byteSize: 24000,
    width: 1080,
    height: 1920,
    claimedOutcome: 'WON',
    expectedGameMode: GAME_MODES.ONE_KILL,
    now: now + 200,
  });

  const evidenceDoc = (await db.collection('matchEvidence').doc(`${joined.matchId}_userB`).get()).data();
  assert.equal(evidenceDoc.gameMode, GAME_MODES.ONE_KILL);

  // Finalize after 7 minutes -> AUTO_SETTLE credits userB & creates referral tx with gameMode ONE_KILL
  await finalizeEvidenceSubmission(db, {
    matchId: joined.matchId,
    triggerSource: 'SYSTEM',
    expectedGameMode: GAME_MODES.ONE_KILL,
    now: now + 100 + 8 * 60 * 1000,
  });

  const settlementDoc = (await db.collection('settlements').doc(`STL_${joined.matchId}`).get()).data();
  assert.equal(settlementDoc.gameMode, GAME_MODES.ONE_KILL);
  assert.equal(settlementDoc.gameModeVerified, true);

  const refDoc = (await db.collection('referralTransactions').doc(`REF_${joined.matchId}`).get()).data();
  assert.equal(refDoc.gameMode, GAME_MODES.ONE_KILL);

  const winTx = memDb.getAllDocs('coinTransactions').find((t) => t.type === 'MATCH_WIN' && t.referenceId === joined.matchId);
  assert.equal(winTx?.gameMode, GAME_MODES.ONE_KILL);

  // Admin CANCEL on another CLASSIC match stamps CLASSIC on MATCH_REFUND coinTransactions
  const classicCancelListing = await createPublicGameListing(db, {
    userId: 'userA',
    entryFee: 100,
    roomCode: '22223333',
    gameMode: GAME_MODES.CLASSIC,
    now: now + 600_000,
  });
  const classicCancelJoined = await joinPublicGameListing(db, {
    gameId: classicCancelListing.gameId,
    joinerId: 'userB',
    expectedGameMode: GAME_MODES.CLASSIC,
    now: now + 600_020,
  });

  await declareMatchWinnerOrResolveDispute(db, {
    matchId: classicCancelJoined.matchId,
    adminId: 'admin1',
    action: 'CANCEL',
    reason: 'Both agreed to cancel classic room',
    now: now + 600_050,
  });

  const cancelRefunds = memDb
    .getAllDocs('coinTransactions')
    .filter((t) => t.type === 'MATCH_REFUND' && t.referenceId === classicCancelJoined.matchId);
  assert.equal(cancelRefunds.length, 2);
  assert.ok(cancelRefunds.every((t) => t.gameMode === GAME_MODES.CLASSIC));

  // Classic wrong-mode report stamps CLASSIC cleanly on matchReports
  const classicListing = await createPublicGameListing(db, {
    userId: 'userA',
    entryFee: 100,
    roomCode: '11112222',
    gameMode: GAME_MODES.CLASSIC,
    now: now + 600_100,
  });
  const classicJoined = await joinPublicGameListing(db, {
    gameId: classicListing.gameId,
    joinerId: 'userB',
    expectedGameMode: GAME_MODES.CLASSIC,
    now: now + 600_120,
  });

  const classicRpt = await submitWrongModeReport(db, {
    matchId: classicJoined.matchId,
    reporterId: 'userB',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/classic-rpt.png',
    now: now + 600_150,
  });
  assert.equal(classicRpt.report.gameMode, GAME_MODES.CLASSIC);

  // Wrong mode report rejected on ambiguous match
  await db.collection('matches').doc('M_AMBIG_REPORT').set({
    matchId: 'M_AMBIG_REPORT',
    playerA: 'userA',
    playerB: 'userB',
    roomCode: '99990000',
    gameModeNeedsAdminReview: true,
    status: MATCH_STATUSES.ROOM_CODE_SUBMITTED,
  });

  await assert.rejects(
    () =>
      submitWrongModeReport(db, {
        matchId: 'M_AMBIG_REPORT',
        reporterId: 'userB',
        screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/rpt.png',
        now: now + 600_200,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'AMBIGUOUS_GAME_MODE'
  );
  assert.equal(memDb.getAllDocs(MATCH_REPORTS_COLLECTION).length, 1);
});

test('05. Legacy migration deterministically migrates verifiable docs, flags ambiguous ones, and supports admin manual assignment without data loss', async () => {
  const { db, memDb, now } = await setupWorld();

  // Case A: Legacy match with ONE_KILL penalty signal and missing gameMode
  await db.collection('matches').doc('M_LEGACY_1KILL').set({
    matchId: 'M_LEGACY_1KILL',
    playerA: 'userA',
    playerB: 'userB',
    entryAmount: 100,
    status: MATCH_STATUSES.ADMIN_RESOLVED,
    oneKillPenaltyApplied: true,
    oneKillPenaltyAmount: 100,
    createdAt: now - 10000,
  });

  // Case B: Legacy match linked to an explicit CLASSIC publicGame + legacy coinTransaction missing gameMode
  await db.collection('publicGames').doc('G_LEGACY_CLASSIC').set({
    gameId: 'G_LEGACY_CLASSIC',
    creatorId: 'userA',
    entryFee: 150,
    gameMode: GAME_MODES.CLASSIC,
    status: 'MATCHED',
    matchId: 'M_LEGACY_CLASSIC',
    createdAt: now - 9000,
  });
  await db.collection('matches').doc('M_LEGACY_CLASSIC').set({
    matchId: 'M_LEGACY_CLASSIC',
    publicGameId: 'G_LEGACY_CLASSIC',
    playerA: 'userA',
    playerB: 'userB',
    entryAmount: 150,
    status: MATCH_STATUSES.SETTLED,
    settled: true,
    createdAt: now - 9000,
  });
  await db.collection('coinTransactions').doc('TX_LEGACY_WIN').set({
    id: 'TX_LEGACY_WIN',
    userId: 'userA',
    type: 'MATCH_WIN',
    amount: 270,
    referenceId: 'M_LEGACY_CLASSIC',
    createdAt: now - 8500,
  });
  await db.collection('referralTransactions').doc('REF_M_LEGACY_CLASSIC').set({
    id: 'REF_M_LEGACY_CLASSIC',
    matchId: 'M_LEGACY_CLASSIC',
    commissionAmount: 2.4,
    createdAt: now - 8400,
  });

  // Case C: Legacy match with ZERO signals -> AMBIGUOUS (must NOT guess CLASSIC)
  await db.collection('matches').doc('M_LEGACY_AMBIGUOUS').set({
    matchId: 'M_LEGACY_AMBIGUOUS',
    playerA: 'userA',
    playerB: 'userB',
    entryAmount: 50,
    status: MATCH_STATUSES.SETTLED,
    settled: true,
    createdAt: now - 7000,
  });

  // Case D: Legacy conflicting match (publicGame says CLASSIC, wrongModeReportId says ONE_KILL) -> AMBIGUOUS
  await db.collection('matches').doc('M_LEGACY_CONFLICT').set({
    matchId: 'M_LEGACY_CONFLICT',
    publicGameId: 'G_LEGACY_CONFLICT',
    wrongModeReportId: 'RPT_M_LEGACY_CONFLICT_userB',
    gameMode: GAME_MODES.CLASSIC,
    playerA: 'userA',
    playerB: 'userB',
    entryAmount: 100,
    status: MATCH_STATUSES.DISPUTED,
    createdAt: now - 6000,
  });

  assert.equal(classifyMatchRecord({ matchData: { matchId: 'X' } }).status, 'AMBIGUOUS_NEEDS_REVIEW');
  assert.equal(classifyPublicGameRecord({ gameData: { gameId: 'G' } }).status, 'AMBIGUOUS_NEEDS_REVIEW');

  const dryRun = await runGameModeAuditAndMigration(db, { adminId: 'admin1', dryRun: true, now });
  assert.equal(dryRun.summary.dryRun, true);
  assert.equal(dryRun.summary.matchesFlaggedAmbiguous, 2);

  // Dry run must NOT have written updates yet
  assert.equal((await db.collection('matches').doc('M_LEGACY_1KILL').get()).data()?.gameMode, undefined);

  // Apply real migration
  const applied = await runGameModeAuditAndMigration(db, { adminId: 'admin1', dryRun: false, now });
  assert.equal(applied.summary.dryRun, false);
  assert.equal(applied.summary.matchesFlaggedAmbiguous, 2);

  const m1Kill = (await db.collection('matches').doc('M_LEGACY_1KILL').get()).data();
  assert.equal(m1Kill.gameMode, GAME_MODES.ONE_KILL);
  assert.equal(m1Kill.gameModeVerified, true);
  assert.equal(m1Kill.gameModeStatus, 'VERIFIED');

  const mClassic = (await db.collection('matches').doc('M_LEGACY_CLASSIC').get()).data();
  assert.equal(mClassic.gameMode, GAME_MODES.CLASSIC);
  assert.equal(mClassic.gameModeVerified, true);

  const childTx = (await db.collection('coinTransactions').doc('TX_LEGACY_WIN').get()).data();
  assert.equal(childTx.gameMode, GAME_MODES.CLASSIC);
  assert.equal(childTx.gameModeVerified, true);

  const childRef = (await db.collection('referralTransactions').doc('REF_M_LEGACY_CLASSIC').get()).data();
  assert.equal(childRef.gameMode, GAME_MODES.CLASSIC);

  const mAmbig = (await db.collection('matches').doc('M_LEGACY_AMBIGUOUS').get()).data();
  assert.equal(mAmbig.gameMode, null);
  assert.equal(mAmbig.gameModeStatus, 'AMBIGUOUS_NEEDS_REVIEW');
  assert.equal(mAmbig.gameModeNeedsAdminReview, true);
  assert.equal(isRecordInGameMode(mAmbig, GAME_MODES.CLASSIC), false);
  assert.equal(isRecordInGameMode(mAmbig, GAME_MODES.ONE_KILL), false);

  const mConflict = (await db.collection('matches').doc('M_LEGACY_CONFLICT').get()).data();
  assert.equal(mConflict.gameMode, null);
  assert.equal(mConflict.gameModeNeedsAdminReview, true);

  // Admin manually classifies ambiguous match to ONE_KILL
  await assignManualGameModeReview(db, {
    recordType: 'match',
    recordId: 'M_LEGACY_AMBIGUOUS',
    gameMode: GAME_MODES.ONE_KILL,
    adminId: 'admin1',
    reason: 'Confirmed via room screenshot archive',
    now: now + 50,
  });

  const mResolved = (await db.collection('matches').doc('M_LEGACY_AMBIGUOUS').get()).data();
  assert.equal(mResolved.gameMode, GAME_MODES.ONE_KILL);
  assert.equal(mResolved.gameModeVerified, true);
  assert.equal(mResolved.gameModeNeedsAdminReview, false);
  assert.equal(mResolved.gameModeReviewedBy, 'admin1');
  assert.equal(isRecordInGameMode(mResolved, GAME_MODES.ONE_KILL), true);

  // No records were deleted
  assert.equal(memDb.getAllDocs('matches').length, 4);
  assert.equal(memDb.getAllDocs('publicGames').length, 1);
  assert.equal(
    memDb.getAllDocs(PUBLIC_GAME_SECRETS_COLLECTION).length >= 0,
    true
  );
});

test('06. assignManualGameModeReview updates reverse-linked publicGames & bulk classification clears remaining ambiguous listings/matches', async () => {
  const { db, memDb, now } = await setupWorld();

  await db.collection('publicGames').doc('PG_REVERSE_1').set({
    gameId: 'PG_REVERSE_1',
    creatorId: 'userA',
    entryFee: 100,
    status: 'MATCHED',
    matchId: 'M_REVERSE_1',
    createdAt: now - 5000,
  });
  await db.collection('matches').doc('M_REVERSE_1').set({
    matchId: 'M_REVERSE_1',
    playerA: 'userA',
    playerB: 'userB',
    entryAmount: 100,
    status: MATCH_STATUSES.SETTLED,
    createdAt: now - 5000,
  });
  await db.collection('publicGames').doc('PG_UNLINKED_1').set({
    gameId: 'PG_UNLINKED_1',
    creatorId: 'userA',
    entryFee: 200,
    status: 'CANCELLED',
    createdAt: now - 4000,
  });

  // Assigning match M_REVERSE_1 also classifies reverse-linked PG_REVERSE_1 even when publicGameId wasn't stored
  await assignManualGameModeReview(db, {
    recordType: 'match',
    recordId: 'M_REVERSE_1',
    gameMode: GAME_MODES.CLASSIC,
    adminId: 'admin1',
    now: now + 10,
  });

  const pgRev = (await db.collection('publicGames').doc('PG_REVERSE_1').get()).data();
  assert.equal(pgRev.gameMode, GAME_MODES.CLASSIC);
  assert.equal(pgRev.gameModeVerified, true);

  // Bulk-assign clears unlinked legacy cancelled listing PG_UNLINKED_1
  const bulk = await assignAllAmbiguousLegacyRecords(db, {
    gameMode: GAME_MODES.CLASSIC,
    adminId: 'admin1',
    scope: 'ALL',
    now: now + 20,
  });
  assert.equal(bulk.updatedPublicGames, 1);
  assert.equal(memDb.getAllDocs('publicGames').every((g) => !isRecordAmbiguousGameMode(g)), true);
});
