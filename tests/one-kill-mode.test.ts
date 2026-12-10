import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLASSIC_HINDI_ROOM_CODE_WARNING_COPY,
  EVIDENCE_WINDOW_MS,
  GAME_MODES,
  MATCH_REPORTS_COLLECTION,
  MATCH_STATUSES,
  ONE_KILL_HINDI_ROOM_CODE_WARNING_COPY,
  ONE_KILL_PENALTY_AMOUNT,
  ONE_KILL_WARNING_COPY,
  PUBLIC_GAME_SECRETS_COLLECTION,
  REPORT_STATUSES,
  getGameModeLabel,
  normalizeGameMode,
} from '@/lib/matches/constants';
import {
  createPublicGameListing,
  joinPublicGameListing,
  MatchmakingError,
} from '@/lib/matches/matchmaking';
import {
  finalizeEvidenceSubmission,
  startResultSubmissionTimer,
  submitMatchEvidence,
} from '@/lib/matches/verification';
import {
  OneKillReportError,
  resolveOneKillDisputeReport,
  submitWrongModeReport,
} from '@/lib/matches/oneKillReports';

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

class OneKillInMemoryFirestore {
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
  const db = new OneKillInMemoryFirestore() as any;
  const now = 1_760_000_000_000;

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

  await db.collection('users').doc('creatorA').set({
    uid: 'creatorA',
    displayName: 'Creator A',
    role: 'USER',
    balance: 1000,
    lockedBalance: 0,
  });
  await db.collection('users').doc('joinerB').set({
    uid: 'joinerB',
    displayName: 'Joiner B',
    role: 'USER',
    balance: 1000,
    lockedBalance: 0,
  });
  await db.collection('users').doc('joinerC').set({
    uid: 'joinerC',
    displayName: 'Joiner C',
    role: 'USER',
    balance: 1000,
    lockedBalance: 0,
  });
  await db.collection('users').doc('admin1').set({
    uid: 'admin1',
    displayName: 'Chief Admin',
    role: 'ADMIN',
    balance: 0,
    lockedBalance: 0,
  });

  return { db, now };
}

test('01. Classic mode remains unaffected and requires no 1 Kill warning confirmation', async () => {
  const { db, now } = await setupWorld();
  assert.equal(normalizeGameMode(undefined), GAME_MODES.CLASSIC);
  assert.equal(getGameModeLabel('CLASSIC'), 'Ludo Classic');
  assert.equal(getGameModeLabel('ONE_KILL'), '1 Goti / 1 Kill Ludo');
  assert.ok(ONE_KILL_WARNING_COPY.checkboxLabel.includes('1 Kill Ludo room code'));

  const listing = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 100,
    roomCode: '123456',
    gameMode: GAME_MODES.CLASSIC,
    now,
  });

  assert.equal(listing.gameMode, GAME_MODES.CLASSIC);
  assert.equal(listing.roomCodeWarningConfirmed, false);

  const joinRes = await joinPublicGameListing(db, {
    gameId: listing.gameId,
    joinerId: 'joinerB',
    expectedGameMode: GAME_MODES.CLASSIC,
    now: now + 100,
  });

  assert.equal(joinRes.gameMode, GAME_MODES.CLASSIC);
  const match = (await db.collection('matches').doc(joinRes.matchId).get()).data();
  assert.equal(match.gameMode, GAME_MODES.CLASSIC);

  // Start evidence & verify normal Classic auto-settle still works
  await startResultSubmissionTimer(db, { matchId: joinRes.matchId, callerId: 'joinerB', now: now + 500 });
  await submitMatchEvidence(db, {
    matchId: joinRes.matchId,
    callerId: 'joinerB',
    screenshotUrl: 'https://cdn.example/win.png',
    cloudinaryPublicId: 'pub1',
    fileHash: 'hash_classic_win',
    mimeType: 'image/png',
    byteSize: 2048,
    width: 1080,
    height: 1920,
    claimedOutcome: 'WON',
    now: now + 600,
  });

  const evDoc = (await db.collection('matchEvidence').doc(`${joinRes.matchId}_joinerB`).get()).data();
  assert.equal(evDoc.gameMode, GAME_MODES.CLASSIC);

  const fin = await finalizeEvidenceSubmission(db, {
    matchId: joinRes.matchId,
    now: now + 600 + EVIDENCE_WINDOW_MS + 1000,
  });
  assert.equal(fin.status, MATCH_STATUSES.SETTLED);
  const stl = (await db.collection('settlements').doc(`STL_${joinRes.matchId}`).get()).data();
  assert.equal(stl.gameMode, GAME_MODES.CLASSIC);
  const settledMatch = (await db.collection('matches').doc(joinRes.matchId).get()).data();
  assert.equal(settledMatch.oneKillPenaltyApplied, undefined);
});

test('02. 1 Kill listing creation requires explicit warning confirmation', async () => {
  const { db, now } = await setupWorld();
  await assert.rejects(
    () =>
      createPublicGameListing(db, {
        userId: 'creatorA',
        entryFee: 200,
        roomCode: '654321',
        gameMode: GAME_MODES.ONE_KILL,
        roomCodeWarningConfirmed: false,
        now,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'ONE_KILL_WARNING_REQUIRED'
  );
});

test('03-04. 1 Kill listing & join store gameMode=ONE_KILL, enforce warning, and block cross-mode join', async () => {
  const { db, now } = await setupWorld();
  const listing = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 200,
    roomCode: '778899',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now,
  });

  assert.equal(listing.gameMode, GAME_MODES.ONE_KILL);
  assert.equal(listing.roomCodeWarningConfirmed, true);
  assert.equal(listing.roomCode, null);

  const secret = (await db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(listing.gameId).get()).data();
  assert.equal(secret.roomCode, '778899');
  assert.equal(secret.gameMode, GAME_MODES.ONE_KILL);

  // Cross-mode join blocked
  await assert.rejects(
    () =>
      joinPublicGameListing(db, {
        gameId: listing.gameId,
        joinerId: 'joinerB',
        expectedGameMode: GAME_MODES.CLASSIC,
        roomCodeWarningConfirmed: true,
        now: now + 50,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'GAME_MODE_MISMATCH'
  );

  // Joiners only receive the creator's room code and should not require confirming the room-code warning
  const joined = await joinPublicGameListing(db, {
    gameId: listing.gameId,
    joinerId: 'joinerB',
    expectedGameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: false,
    now: now + 100,
  });
  assert.equal(joined.gameMode, GAME_MODES.ONE_KILL);
  const match = (await db.collection('matches').doc(joined.matchId).get()).data();
  assert.equal(match.gameMode, GAME_MODES.ONE_KILL);
  assert.equal(match.roomCode, '778899');
  assert.equal(match.roomCodeWarningConfirmedByCreator, true);
  assert.equal(match.roomCodeWarningConfirmedByJoiner, false);
});

test('05-07. Wrong-mode report validation, DISPUTED+frozen state, notifications, and blocking auto-settle', async () => {
  const { db, now } = await setupWorld();
  const classicListing = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 100,
    roomCode: '111222',
    gameMode: GAME_MODES.CLASSIC,
    now,
  });
  const classicJoin = await joinPublicGameListing(db, {
    gameId: classicListing.gameId,
    joinerId: 'joinerC',
    now: now + 10,
  });

  // Creator / room-code submitter cannot report wrong game mode on their own match
  await assert.rejects(
    () =>
      submitWrongModeReport(db, {
        matchId: classicJoin.matchId,
        reporterId: 'creatorA',
        screenshotUrl: 'https://cdn.example/creator-self-report.png',
        now: now + 15,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'CREATOR_CANNOT_REPORT'
  );

  // Can submit wrong-mode report on Classic match (e.g. opponent pasted 1 Kill code inside Classic match)
  const classicWrongReport = await submitWrongModeReport(db, {
    matchId: classicJoin.matchId,
    reporterId: 'joinerC',
    screenshotUrl: 'https://cdn.example/classic-wrong-mode.png',
    description: 'Opponent gave a 1 Kill room code in Ludo Classic',
    now: now + 20,
  });
  assert.equal(classicWrongReport.report.gameMode, GAME_MODES.CLASSIC);
  assert.equal(classicWrongReport.report.reason, 'WRONG_GAME_MODE_ONE_KILL_CODE_IN_CLASSIC');
  assert.equal(classicWrongReport.matchStatus, MATCH_STATUSES.DISPUTED);

  // Reject wrong-mode report if gameMode on match is unverified/ambiguous
  await db.collection('matches').doc('M_UNVERIFIED_MODE').set({
    matchId: 'M_UNVERIFIED_MODE',
    playerA: 'creatorA',
    playerB: 'joinerC',
    roomCode: '111222',
    status: MATCH_STATUSES.ROOM_CODE_SUBMITTED,
  });
  await assert.rejects(
    () =>
      submitWrongModeReport(db, {
        matchId: 'M_UNVERIFIED_MODE',
        reporterId: 'joinerC',
        screenshotUrl: 'https://cdn.example/proof.png',
        now: now + 25,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'AMBIGUOUS_GAME_MODE'
  );

  // Create & join 1 Kill match with joinerB vs userD
  await db.collection('users').doc('creator1k').set({
    uid: 'creator1k',
    displayName: '1K Creator',
    role: 'USER',
    balance: 1000,
    lockedBalance: 0,
  });
  const oneKillListing = await createPublicGameListing(db, {
    userId: 'creator1k',
    entryFee: 300,
    roomCode: '998877',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now,
  });
  const okJoin = await joinPublicGameListing(db, {
    gameId: oneKillListing.gameId,
    joinerId: 'joinerB',
    expectedGameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 100,
  });

  // Open 7-min evidence timer first
  await startResultSubmissionTimer(db, { matchId: okJoin.matchId, callerId: 'joinerB', now: now + 200 });

  // Report without screenshot MUST fail
  await assert.rejects(
    () =>
      submitWrongModeReport(db, {
        matchId: okJoin.matchId,
        reporterId: 'joinerB',
        screenshotUrl: '',
        now: now + 250,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'SCREENSHOT_REQUIRED'
  );

  // Valid wrong-mode report
  const reportRes = await submitWrongModeReport(db, {
    matchId: okJoin.matchId,
    reporterId: 'joinerB',
    screenshotUrl: 'https://cdn.example/classic-mode-proof.png',
    fileHash: 'hash_wrong_mode_1',
    description: 'Opponent opened Ludo Classic instead of 1 Kill',
    now: now + 300,
  });

  assert.equal(reportRes.matchStatus, MATCH_STATUSES.DISPUTED);
  assert.equal(reportRes.frozen, true);
  assert.equal(reportRes.report.gameMode, GAME_MODES.ONE_KILL);
  assert.equal(reportRes.report.reportedUserId, 'creator1k');

  // Duplicate report blocked
  await assert.rejects(
    () =>
      submitWrongModeReport(db, {
        matchId: okJoin.matchId,
        reporterId: 'joinerB',
        screenshotUrl: 'https://cdn.example/dup.png',
        now: now + 350,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'DUPLICATE_REPORT'
  );

  // Auto-finalize blocked even after deadline passes
  const autoRes = await finalizeEvidenceSubmission(db, {
    matchId: okJoin.matchId,
    now: now + 300 + EVIDENCE_WINDOW_MS + 5000,
  });
  assert.equal(autoRes.frozen, true);
  const matchAfterAuto = (await db.collection('matches').doc(okJoin.matchId).get()).data();
  assert.equal(matchAfterAuto.status, MATCH_STATUSES.DISPUTED);
  assert.notEqual(matchAfterAuto.settled, true);

  // Notifications exist for admin + both users
  const notifs = db.getAllDocs('notifications');
  assert.ok(notifs.some((n: any) => n.recipientRole === 'ADMIN' && n.type === 'ONE_KILL_REPORT_SUBMITTED'));
  assert.ok(notifs.some((n: any) => n.userId === 'creator1k' && n.type === 'ONE_KILL_REPORT_SUBMITTED'));
  assert.ok(notifs.some((n: any) => n.userId === 'joinerB' && n.type === 'ONE_KILL_REPORT_SUBMITTED'));
});

test('08-09, 14, 16. Admin VERIFIED resolution awards innocent player, forfeits guilty stake, charges single ₹100 penalty, blocks non-admin and duplicate resolution', async () => {
  const { db, now } = await setupWorld();
  const listing = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 200,
    roomCode: '445566',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now,
  });
  const joinRes = await joinPublicGameListing(db, {
    gameId: listing.gameId,
    joinerId: 'joinerB',
    expectedGameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 50,
  });
  const reportRes = await submitWrongModeReport(db, {
    matchId: joinRes.matchId,
    reporterId: 'joinerB',
    screenshotUrl: 'https://cdn.example/classic-proof.png',
    now: now + 100,
  });

  const reportId = reportRes.report.reportId;

  // Non-admin cannot resolve
  await assert.rejects(
    () =>
      resolveOneKillDisputeReport(db, {
        reportId,
        adminId: 'joinerB',
        decision: REPORT_STATUSES.VERIFIED,
        now: now + 200,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'UNAUTHORIZED'
  );

  // creatorA before resolution: 800 balance, 200 locked; joinerB: 800 balance, 200 locked
  const resolved = await resolveOneKillDisputeReport(db, {
    reportId,
    adminId: 'admin1',
    decision: REPORT_STATUSES.VERIFIED,
    payoutPolicy: 'AWARD_WINNER_PRIZE',
    adminNotes: 'Confirmed Classic code pasted by Creator A',
    now: now + 300,
  });

  assert.equal(resolved.matchStatus, MATCH_STATUSES.ADMIN_RESOLVED);
  assert.equal(resolved.penaltyApplied, ONE_KILL_PENALTY_AMOUNT);

  const creatorAfter = (await db.collection('users').doc('creatorA').get()).data();
  const joinerAfter = (await db.collection('users').doc('joinerB').get()).data();
  // creatorA forfeited 200 stake + ₹100 penalty from 800 available => 700 balance, 0 locked
  assert.equal(creatorAfter.balance, 700);
  assert.equal(creatorAfter.lockedBalance, 0);
  // joinerB won prize 360 (pool 400 - 10% = 360) added to 800 available => 1160 balance, 0 locked
  assert.equal(joinerAfter.balance, 1160);
  assert.equal(joinerAfter.lockedBalance, 0);

  const settledMatch = (await db.collection('matches').doc(joinRes.matchId).get()).data();
  assert.equal(settledMatch.status, MATCH_STATUSES.ADMIN_RESOLVED);
  assert.equal(settledMatch.settled, true);
  assert.equal(settledMatch.oneKillPenaltyApplied, true);
  assert.equal(settledMatch.oneKillPenaltyAmount, 100);
  assert.equal(settledMatch.gameMode, GAME_MODES.ONE_KILL);

  const txDocs = db.getAllDocs('coinTransactions');
  const penaltyTx = txDocs.find((t: any) => t.type === 'PENALTY_ONE_KILL_WRONG_MODE');
  assert.ok(penaltyTx);
  assert.equal(penaltyTx.amount, -100);
  assert.equal(penaltyTx.gameMode, GAME_MODES.ONE_KILL);
  assert.equal(penaltyTx.userId, 'creatorA');

  // Re-running admin resolve MUST fail cleanly (no duplicate penalty or payout)
  await assert.rejects(
    () =>
      resolveOneKillDisputeReport(db, {
        reportId,
        adminId: 'admin1',
        decision: REPORT_STATUSES.VERIFIED,
        now: now + 400,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'REPORT_ALREADY_RESOLVED'
  );
  assert.equal((await db.collection('users').doc('creatorA').get()).data().balance, 700);
});

test('10-11. REFUND_INNOCENT_ONLY policy & negative balance when responsible balance < 100', async () => {
  const { db, now } = await setupWorld();
  // creatorA starts with 140 coins; creates 100 game => 40 available balance left, 100 locked
  await db.collection('users').doc('creatorA').update({ balance: 140 });

  const listing = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 100,
    roomCode: '332211',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now,
  });
  const joinRes = await joinPublicGameListing(db, {
    gameId: listing.gameId,
    joinerId: 'joinerB',
    expectedGameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 20,
  });
  const reportRes = await submitWrongModeReport(db, {
    matchId: joinRes.matchId,
    reporterId: 'joinerB',
    screenshotUrl: 'https://cdn.example/proof-low-bal.png',
    now: now + 40,
  });

  const resolved = await resolveOneKillDisputeReport(db, {
    reportId: reportRes.report.reportId,
    adminId: 'admin1',
    decision: REPORT_STATUSES.VERIFIED,
    payoutPolicy: 'REFUND_INNOCENT_ONLY',
    now: now + 60,
  });

  assert.equal(resolved.payoutAmount, 100);
  assert.equal(resolved.penaltyApplied, 100);
  assert.equal(resolved.penaltyShortfall, 0);
  assert.equal(resolved.penaltyBalanceBefore, 40);
  assert.equal(resolved.penaltyBalanceAfter, -60);
  assert.equal(resolved.penaltyDebtAfter, 60);

  const creatorAfter = (await db.collection('users').doc('creatorA').get()).data();
  const joinerAfter = (await db.collection('users').doc('joinerB').get()).data();
  assert.equal(creatorAfter.balance, -60); // Allowed negative on verified penalty!
  assert.equal(creatorAfter.lockedBalance, 0);
  assert.equal(joinerAfter.balance, 1000); // Exact 100 stake refunded
  assert.equal(joinerAfter.lockedBalance, 0);
});

test('12. Admin REJECTED decision applies zero penalty and unfreezes match verification flow', async () => {
  const { db, now } = await setupWorld();
  const listing = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 150,
    roomCode: '888999',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now,
  });
  const joinRes = await joinPublicGameListing(db, {
    gameId: listing.gameId,
    joinerId: 'joinerB',
    expectedGameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 50,
  });
  const reportRes = await submitWrongModeReport(db, {
    matchId: joinRes.matchId,
    reporterId: 'joinerB',
    screenshotUrl: 'https://cdn.example/false-report.png',
    now: now + 100,
  });

  const rej = await resolveOneKillDisputeReport(db, {
    reportId: reportRes.report.reportId,
    adminId: 'admin1',
    decision: REPORT_STATUSES.REJECTED,
    adminNotes: 'Verified valid 1 Kill code',
    now: now + 150,
  });

  assert.equal(rej.decision, REPORT_STATUSES.REJECTED);
  assert.equal(rej.penaltyApplied, 0);
  assert.equal(rej.matchStatus, MATCH_STATUSES.ROOM_CODE_SUBMITTED);

  const creatorAfter = (await db.collection('users').doc('creatorA').get()).data();
  const joinerAfter = (await db.collection('users').doc('joinerB').get()).data();
  assert.equal(creatorAfter.balance, 850);
  assert.equal(creatorAfter.lockedBalance, 150);
  assert.equal(joinerAfter.balance, 850);
  assert.equal(joinerAfter.lockedBalance, 150);
  assert.equal(
    db.getAllDocs('coinTransactions').filter((t: any) => t.type === 'PENALTY_ONE_KILL_WRONG_MODE').length,
    0
  );
});

test('13. Admin INSUFFICIENT_EVIDENCE keeps match frozen and allows clearer proof re-submission', async () => {
  const { db, now } = await setupWorld();
  const listing = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 250,
    roomCode: '112233',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now,
  });
  const joinRes = await joinPublicGameListing(db, {
    gameId: listing.gameId,
    joinerId: 'joinerB',
    expectedGameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 50,
  });
  const reportRes = await submitWrongModeReport(db, {
    matchId: joinRes.matchId,
    reporterId: 'joinerB',
    screenshotUrl: 'https://cdn.example/blurry.png',
    now: now + 100,
  });

  const insuf = await resolveOneKillDisputeReport(db, {
    reportId: reportRes.report.reportId,
    adminId: 'admin1',
    decision: REPORT_STATUSES.INSUFFICIENT_EVIDENCE,
    requestAdditionalEvidence: true,
    adminNotes: 'Upload full screen showing mode label',
    now: now + 150,
  });
  assert.equal(insuf.matchStatus, MATCH_STATUSES.DISPUTED);
  assert.equal(insuf.additionalEvidenceRequested, true);

  // Reporter can upload clearer proof on reopened report
  const reopened = await submitWrongModeReport(db, {
    matchId: joinRes.matchId,
    reporterId: 'joinerB',
    screenshotUrl: 'https://cdn.example/clear-fullscreen.png',
    now: now + 200,
  });
  assert.equal(reopened.report.status, REPORT_STATUSES.PENDING_ADMIN_REVIEW);
  assert.equal(reopened.report.evidenceHistory.length, 1);
  assert.equal(reopened.report.evidenceHistory[0].screenshotUrl, 'https://cdn.example/blurry.png');
});

test('17. Concurrent simultaneous joins on multiple 1 Kill listings allow only ONE match and cancel others', async () => {
  const { db, now } = await setupWorld();
  const g1 = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 100,
    roomCode: '123456',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now,
  });
  const g2 = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 200,
    roomCode: '654321',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 1,
  });

  const results = await Promise.allSettled([
    joinPublicGameListing(db, {
      gameId: g1.gameId,
      joinerId: 'joinerB',
      expectedGameMode: GAME_MODES.ONE_KILL,
      roomCodeWarningConfirmed: true,
      now: now + 100,
    }),
    joinPublicGameListing(db, {
      gameId: g2.gameId,
      joinerId: 'joinerC',
      expectedGameMode: GAME_MODES.ONE_KILL,
      roomCodeWarningConfirmed: true,
      now: now + 100,
    }),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(db.getAllDocs('matches').length, 1);
});

test('18. Hindi 1 Kill room-code warning copy and mandatory checkbox label match specification', () => {
  assert.deepEqual(ONE_KILL_HINDI_ROOM_CODE_WARNING_COPY.paragraphs, [
    'आप 1 Kill Ludo मैच में प्रवेश कर रहे हैं।',
    'कृपया केवल ऑफिशियल 1 Kill / 1 Goti Ludo मोड में बनाया गया रूम कोड ही डालें।',
    'Ludo Classic का रूम कोड बिल्कुल न डालें।',
    'यदि आप 1 Kill की जगह Ludo Classic का रूम कोड डालते हैं, तो आपका विरोधी इस मैच की शिकायत कर सकता है। यदि एडमिन जाँच के बाद यह पुष्टि करता है कि आपने गलत गेम मोड का रूम कोड जमा किया है, तो आप पर ₹100 का जुर्माना लगाया जा सकता है।',
    'ऐसी स्थिति में आपकी मैच की राशि वापस नहीं की जा सकती और नियमों के अनुसार सही रूम कोड तथा सबूत देने वाले खिलाड़ी को राशि दी जा सकती है।',
    'रूम कोड जमा करने से पहले गेम मोड की अच्छी तरह जाँच कर लें।',
  ]);
  assert.equal(
    ONE_KILL_HINDI_ROOM_CODE_WARNING_COPY.checkboxLabel,
    'मैंने चेतावनी पढ़ ली है और गेम मोड की पुष्टि करता/करती हूँ।'
  );
});

test('19. Hindi Ludo Classic room-code warning copy, checkbox label, and creator warning confirmation work cleanly', async () => {
  assert.equal(CLASSIC_HINDI_ROOM_CODE_WARNING_COPY.title, 'IMPORTANT — LUDO CLASSIC ROOM CODE');
  assert.deepEqual(CLASSIC_HINDI_ROOM_CODE_WARNING_COPY.paragraphs, [
    'आप Ludo Classic मैच में प्रवेश कर रहे हैं।',
    'कृपया केवल ऑफिशियल Ludo Classic मोड में बनाया गया रूम कोड ही डालें।',
    '1 Kill / 1 Goti Ludo का रूम कोड बिल्कुल न डालें।',
    'यदि आप Ludo Classic की जगह 1 Kill / 1 Goti का रूम कोड डालते हैं, तो आपका विरोधी इस मैच की शिकायत कर सकता है। यदि एडमिन जाँच के बाद यह पुष्टि करता है कि आपने गलत गेम मोड का रूम कोड जमा किया है, तो आप पर ₹100 का जुर्माना लगाया जा सकता है।',
    'ऐसी स्थिति में आपकी मैच की राशि वापस नहीं की जा सकती और नियमों के अनुसार सही रूम कोड तथा सबूत देने वाले खिलाड़ी को राशि दे दी जाएगी।',
    'रूम कोड जमा करने से पहले गेम मोड की अच्छी तरह जाँच कर लें।',
  ]);
  assert.equal(
    CLASSIC_HINDI_ROOM_CODE_WARNING_COPY.checkboxLabel,
    'मैंने चेतावनी पढ़ ली है और गेम मोड की पुष्टि करता/करती हूँ।'
  );

  const { db, now } = await setupWorld();
  await assert.rejects(
    () =>
      createPublicGameListing(db, {
        userId: 'creatorA',
        entryFee: 100,
        roomCode: '123456',
        gameMode: GAME_MODES.CLASSIC,
        roomCodeWarningConfirmed: false,
        now,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'ROOM_CODE_WARNING_REQUIRED'
  );

  const classicListing = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 100,
    roomCode: '123456',
    gameMode: GAME_MODES.CLASSIC,
    roomCodeWarningConfirmed: true,
    now,
  });
  assert.equal(classicListing.roomCodeWarningConfirmed, true);

  const joinedClassic = await joinPublicGameListing(db, {
    gameId: classicListing.gameId,
    joinerId: 'joinerB',
    expectedGameMode: GAME_MODES.CLASSIC,
    roomCodeWarningConfirmed: false,
    now: now + 20,
  });
  const match = (await db.collection('matches').doc(joinedClassic.matchId).get()).data();
  assert.equal(match.roomCodeWarningConfirmedByCreator, true);
  assert.equal(match.roomCodeWarningConfirmedByJoiner, false);
});

test('20. Orphaned wrong-mode report on already REJECTED/finalized match can be cleanly dismissed without altering match settlement', async () => {
  const { db, now } = await setupWorld();
  const listing = await createPublicGameListing(db, {
    userId: 'creatorA',
    entryFee: 100,
    roomCode: '654321',
    gameMode: GAME_MODES.CLASSIC,
    roomCodeWarningConfirmed: true,
    now,
  });
  const joinRes = await joinPublicGameListing(db, {
    gameId: listing.gameId,
    joinerId: 'joinerB',
    expectedGameMode: GAME_MODES.CLASSIC,
    now: now + 20,
  });
  const reportRes = await submitWrongModeReport(db, {
    matchId: joinRes.matchId,
    reporterId: 'joinerB',
    screenshotUrl: 'https://cdn.example/rejected-match-proof.png',
    now: now + 40,
  });

  // Simulate legacy match finalized as REJECTED while report remained PENDING_ADMIN_REVIEW
  await db.collection('matches').doc(joinRes.matchId).update({
    status: MATCH_STATUSES.REJECTED,
    settled: true,
  });

  await assert.rejects(
    () =>
      resolveOneKillDisputeReport(db, {
        reportId: reportRes.report.reportId,
        adminId: 'admin1',
        decision: REPORT_STATUSES.VERIFIED,
        now: now + 60,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'MATCH_ALREADY_FINALIZED'
  );

  await assert.rejects(
    () =>
      resolveOneKillDisputeReport(db, {
        reportId: reportRes.report.reportId,
        adminId: 'admin1',
        decision: REPORT_STATUSES.REJECTED,
        now: now + 70,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'MATCH_ALREADY_FINALIZED'
  );

  const dismissed = await resolveOneKillDisputeReport(db, {
    reportId: reportRes.report.reportId,
    adminId: 'admin1',
    decision: REPORT_STATUSES.REJECTED,
    dismissIfMatchFinalized: true,
    adminNotes: 'Dismissed orphaned report after match rejected.',
    now: now + 80,
  });
  assert.equal(dismissed.success, true);
  assert.equal(dismissed.decision, REPORT_STATUSES.REJECTED);
  assert.equal(dismissed.dismissedFinalizedMatch, true);

  const updatedReport = (
    await db.collection(MATCH_REPORTS_COLLECTION).doc(reportRes.report.reportId).get()
  ).data();
  assert.equal(updatedReport.status, REPORT_STATUSES.REJECTED);
  assert.equal(updatedReport.dismissedDueToFinalizedMatch, true);

  const matchAfter = (await db.collection('matches').doc(joinRes.matchId).get()).data();
  assert.equal(matchAfter.status, MATCH_STATUSES.REJECTED);
});
