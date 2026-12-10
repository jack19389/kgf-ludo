import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GAME_MODES,
  ONE_KILL_PENALTY_AMOUNT,
  REPORT_STATUSES,
} from '@/lib/matches/constants';
import {
  cancelPublicGameListing,
  createPublicGameListing,
  joinPublicGameListing,
  MatchmakingError,
} from '@/lib/matches/matchmaking';
import {
  OneKillReportError,
  resolveOneKillDisputeReport,
  submitWrongModeReport,
} from '@/lib/matches/oneKillReports';
import {
  applyAdminPenaltyToUser,
  applyWalletCredit,
  applyWalletPenalty,
  canAffordMatchEntry,
  getWalletAvailableBalance,
  getWalletDebtAmount,
  isWalletBalanceNegative,
  WalletOperationError,
} from '@/lib/wallet/balance';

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

class WalletInMemoryFirestore {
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
      collection: (sub: string) => this.makeCollectionRef(`${fullPath}/${sub}`),
      get: async () => {
        const col = this.ensureCol(colPath);
        const val = col.get(docId);
        return {
          id: docId,
          ref: this.makeDocRef(colPath, docId),
          exists: val !== undefined,
          data: () => (val === undefined ? undefined : this.deepClone(val)),
        };
      },
      set: async (data: Record<string, any>, opts?: { merge?: boolean }) => {
        const col = this.ensureCol(colPath);
        const prev = col.get(docId) || {};
        col.set(docId, opts?.merge ? { ...prev, ...this.deepClone(data) } : this.deepClone(data));
        this.docVersions.set(fullPath, this.getVersion(fullPath) + 1);
        this.colVersions.set(colPath, this.getColVersion(colPath) + 1);
      },
      update: async (updates: Record<string, any>) => {
        const col = this.ensureCol(colPath);
        const prev = col.get(docId);
        if (!prev) throw new Error(`Missing doc ${fullPath}`);
        col.set(docId, applyUpdates(prev, this.deepClone(updates)));
        this.docVersions.set(fullPath, this.getVersion(fullPath) + 1);
        this.colVersions.set(colPath, this.getColVersion(colPath) + 1);
      },
    };
  }

  private makeCollectionRef(
    colPath: string,
    filters: Array<{ field: string; op: string; value: any }> = [],
    maxLimit?: number
  ): any {
    return {
      _isQuery: true,
      colPath,
      doc: (id?: string) => this.makeDocRef(colPath, id),
      where: (field: string, op: string, value: any) =>
        this.makeCollectionRef(colPath, [...filters, { field, op, value }], maxLimit),
      limit: (n: number) => this.makeCollectionRef(colPath, filters, n),
      get: async () => this.makeQuerySnapshot(colPath, filters, maxLimit),
    };
  }

  collection(colPath: string) {
    return this.makeCollectionRef(colPath);
  }

  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const maxAttempts = 12;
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

async function setupWalletWorld() {
  const db = new WalletInMemoryFirestore() as any;
  const now = 1_765_000_000_000;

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

  await db.collection('settings').doc('referrals').set({ enabled: false });

  await db.collection('users').doc('admin1').set({
    uid: 'admin1',
    role: 'ADMIN',
    displayName: 'Chief Admin',
    balance: 0,
    lockedBalance: 0,
  });

  await db.collection('users').doc('playerZero').set({
    uid: 'playerZero',
    role: 'USER',
    displayName: 'Zero Balance User',
    balance: 0,
    lockedBalance: 0,
  });

  await db.collection('users').doc('playerFifty').set({
    uid: 'playerFifty',
    role: 'USER',
    displayName: 'Fifty Coins User',
    balance: 50,
    lockedBalance: 0,
  });

  await db.collection('users').doc('playerTwoHundred').set({
    uid: 'playerTwoHundred',
    role: 'USER',
    displayName: 'Two Hundred Coins User',
    balance: 200,
    lockedBalance: 0,
  });

  await db.collection('users').doc('opponent1').set({
    uid: 'opponent1',
    role: 'USER',
    displayName: 'Opponent One',
    balance: 1000,
    lockedBalance: 0,
  });

  return { db, now };
}

test('Case 1: Balance 0 + verified penalty 100 results in -100 balance & 100 debt', async () => {
  const { db, now } = await setupWalletWorld();

  const res = await applyAdminPenaltyToUser(db, {
    adminUserId: 'admin1',
    targetUserId: 'playerZero',
    amount: 100,
    reason: 'Verified Classic room code submitted in 1 Kill match',
    referenceId: 'M_TEST_CASE_1',
    now,
  });

  assert.equal(res.balanceBefore, 0);
  assert.equal(res.balanceAfter, -100);
  assert.equal(res.debtBefore, 0);
  assert.equal(res.debtAfter, 100);
  assert.equal(res.adminId, 'admin1');
  assert.equal(res.timestamp, now);

  const user = (await db.collection('users').doc('playerZero').get()).data();
  assert.equal(user.balance, -100);
  assert.equal(getWalletAvailableBalance(user.balance), 0);
  assert.equal(getWalletDebtAmount(user.balance), 100);
  assert.equal(isWalletBalanceNegative(user.balance), true);

  // Also test non-admin rejection & missing reason/reference
  await assert.rejects(
    () =>
      applyAdminPenaltyToUser(db, {
        adminUserId: 'opponent1',
        targetUserId: 'playerZero',
        amount: 50,
        reason: 'Unauthorized attempt',
        referenceId: 'M_UNAUTH',
      }),
    (err: any) => err instanceof WalletOperationError && err.code === 'UNAUTHORIZED'
  );
  await assert.rejects(
    () =>
      applyAdminPenaltyToUser(db, {
        adminUserId: 'admin1',
        targetUserId: 'playerZero',
        amount: 50,
        reason: '   ',
        referenceId: 'M_MISSING_REASON',
      }),
    (err: any) => err instanceof WalletOperationError && err.code === 'MISSING_REASON'
  );
  await assert.rejects(
    () =>
      applyAdminPenaltyToUser(db, {
        adminUserId: 'admin1',
        targetUserId: 'playerZero',
        amount: 50,
        reason: 'Missing ref',
        referenceId: '',
      }),
    (err: any) => err instanceof WalletOperationError && err.code === 'MISSING_REFERENCE'
  );
});

test('Case 2: Balance 50 + penalty 100 = -50, and Balance 200 + penalty 300 = -100 (including 1 Kill match penalty)', async () => {
  const { db, now } = await setupWalletWorld();

  // 50 - 100 = -50 via Admin verified penalty
  const res50 = await applyAdminPenaltyToUser(db, {
    adminUserId: 'admin1',
    targetUserId: 'playerFifty',
    amount: 100,
    reason: 'Rule violation penalty',
    referenceId: 'M_CASE_2A',
    now,
  });
  assert.equal(res50.balanceBefore, 50);
  assert.equal(res50.balanceAfter, -50);
  assert.equal(res50.debtAfter, 50);

  // 200 - 300 = -100
  const res200 = await applyAdminPenaltyToUser(db, {
    adminUserId: 'admin1',
    targetUserId: 'playerTwoHundred',
    amount: 300,
    reason: 'Repeated violation penalty',
    referenceId: 'M_CASE_2B',
    now: now + 10,
  });
  assert.equal(res200.balanceBefore, 200);
  assert.equal(res200.balanceAfter, -100);
  assert.equal(res200.debtAfter, 100);

  // 1 Kill dispute verified penalty when responsible user spent all remaining coins after creating match:
  // User has 100 coins, creates 100 match -> 0 available, 100 locked. Penalty 100 -> -100 balance!
  await db.collection('users').doc('spender').set({
    uid: 'spender',
    role: 'USER',
    displayName: 'All Coins Spent',
    balance: 100,
    lockedBalance: 0,
  });
  const listing = await createPublicGameListing(db, {
    userId: 'spender',
    entryFee: 100,
    roomCode: '654321',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 20,
  });
  assert.equal((await db.collection('users').doc('spender').get()).data().balance, 0);

  const joined = await joinPublicGameListing(db, {
    gameId: listing.gameId,
    joinerId: 'opponent1',
    expectedGameMode: GAME_MODES.ONE_KILL,
    now: now + 30,
  });
  const report = await submitWrongModeReport(db, {
    matchId: joined.matchId,
    reporterId: 'opponent1',
    screenshotUrl: 'https://cdn.example/classic-code.png',
    now: now + 40,
  });
  const resolved = await resolveOneKillDisputeReport(db, {
    reportId: report.report.reportId,
    adminId: 'admin1',
    decision: REPORT_STATUSES.VERIFIED,
    payoutPolicy: 'AWARD_WINNER_PRIZE',
    adminNotes: 'Confirmed wrong mode code submitted after spending coins',
    now: now + 50,
  });

  assert.equal(resolved.penaltyApplied, ONE_KILL_PENALTY_AMOUNT);
  assert.equal(resolved.penaltyBalanceBefore, 0);
  assert.equal(resolved.penaltyBalanceAfter, -100);
  assert.equal(resolved.penaltyDebtAfter, 100);
  assert.equal((await db.collection('users').doc('spender').get()).data().balance, -100);
});

test('Case 3: Penalty recovery applies incoming coins to debt first (-100 + 150 = 50, -100 + 40 = -60)', async () => {
  const { db, now } = await setupWalletWorld();

  // Pure helper unit assertions
  const fullRecovery = applyWalletCredit(-100, 150);
  assert.equal(fullRecovery.balanceBefore, -100);
  assert.equal(fullRecovery.debtBefore, 100);
  assert.equal(fullRecovery.debtRecovered, 100);
  assert.equal(fullRecovery.netCreditedToAvailable, 50);
  assert.equal(fullRecovery.balanceAfter, 50);
  assert.equal(fullRecovery.debtAfter, 0);

  const partialRecovery = applyWalletCredit(-100, 40);
  assert.equal(partialRecovery.balanceAfter, -60);
  assert.equal(partialRecovery.debtRecovered, 40);
  assert.equal(partialRecovery.netCreditedToAvailable, 0);
  assert.equal(partialRecovery.debtAfter, 60);

  const pMath = applyWalletPenalty(50, 100);
  assert.equal(pMath.balanceAfter, -50);
  assert.equal(pMath.debtAfter, 50);

  // Transactional refund recovery when user has an active listing, gets penalized to -100, then cancels listing (+100 refund => 0)
  await db.collection('users').doc('playerTwoHundred').update({ balance: 100 });
  const listing = await createPublicGameListing(db, {
    userId: 'playerTwoHundred',
    entryFee: 100,
    roomCode: '123456',
    gameMode: GAME_MODES.CLASSIC,
    now,
  });
  // Balance is now 0, lockedBalance is 100. Apply 100 penalty -> -100.
  await applyAdminPenaltyToUser(db, {
    adminUserId: 'admin1',
    targetUserId: 'playerTwoHundred',
    amount: 100,
    reason: 'Prior match penalty',
    referenceId: 'M_RECOVERY_TEST',
    now: now + 10,
  });
  assert.equal((await db.collection('users').doc('playerTwoHundred').get()).data().balance, -100);

  // Cancel open listing -> 100 refund recovers the -100 debt cleanly => balance = 0
  await cancelPublicGameListing(db, {
    gameId: listing.gameId,
    userId: 'playerTwoHundred',
    now: now + 20,
  });
  assert.equal((await db.collection('users').doc('playerTwoHundred').get()).data().balance, 0);
  const refundTx = db
    .getAllDocs('coinTransactions')
    .find((t: any) => t.id === `TX_REFUND_${listing.gameId}`);
  assert.equal(refundTx?.debtBefore, 100);
  assert.equal(refundTx?.debtRecovered, 100);
  assert.equal(refundTx?.debtAfter, 0);
  assert.equal(refundTx?.balanceAfter, 0);
});

test('Case 4: Negative balance user cannot create or join a paid match', async () => {
  const { db, now } = await setupWalletWorld();

  await applyAdminPenaltyToUser(db, {
    adminUserId: 'admin1',
    targetUserId: 'playerFifty',
    amount: 100,
    reason: 'Penalty leaving -50 balance',
    referenceId: 'M_BLOCK_PLAY',
    now,
  });

  assert.equal(canAffordMatchEntry(-50, 10), false);
  assert.equal(canAffordMatchEntry(-100, 0), false);
  assert.equal(canAffordMatchEntry(50, 50), true);

  await assert.rejects(
    () =>
      createPublicGameListing(db, {
        userId: 'playerFifty',
        entryFee: 50,
        roomCode: '998877',
        gameMode: GAME_MODES.CLASSIC,
        now: now + 10,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'INSUFFICIENT_BALANCE'
  );

  // opponent1 creates a valid game; playerFifty (-50 balance) attempts to join -> MUST reject
  const oppGame = await createPublicGameListing(db, {
    userId: 'opponent1',
    entryFee: 50,
    roomCode: '112233',
    gameMode: GAME_MODES.CLASSIC,
    now: now + 20,
  });

  await assert.rejects(
    () =>
      joinPublicGameListing(db, {
        gameId: oppGame.gameId,
        joinerId: 'playerFifty',
        expectedGameMode: GAME_MODES.CLASSIC,
        now: now + 30,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'INSUFFICIENT_BALANCE'
  );
  assert.equal((await db.collection('users').doc('playerFifty').get()).data().balance, -50);
});

test('Case 5: Reapplying the same penalty does not deduct coins twice across admin & report APIs', async () => {
  const { db, now } = await setupWalletWorld();

  await applyAdminPenaltyToUser(db, {
    adminUserId: 'admin1',
    targetUserId: 'playerZero',
    amount: 100,
    reason: 'First penalty on match',
    referenceId: 'M_DUP_CHECK_1',
    now,
  });

  // Duplicate admin penalty with same match reference rejected
  await assert.rejects(
    () =>
      applyAdminPenaltyToUser(db, {
        adminUserId: 'admin1',
        targetUserId: 'playerZero',
        amount: 100,
        reason: 'Duplicate click',
        referenceId: 'M_DUP_CHECK_1',
        now: now + 5,
      }),
    (err: any) => err instanceof WalletOperationError && err.code === 'DUPLICATE_PENALTY'
  );

  assert.equal((await db.collection('users').doc('playerZero').get()).data().balance, -100);

  // Also check cross-system duplicate protection: 1 Kill match verified report -> manual admin penalty on SAME matchId or reportId MUST be blocked!
  const listing = await createPublicGameListing(db, {
    userId: 'playerTwoHundred',
    entryFee: 100,
    roomCode: '556677',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 20,
  });
  const joined = await joinPublicGameListing(db, {
    gameId: listing.gameId,
    joinerId: 'opponent1',
    expectedGameMode: GAME_MODES.ONE_KILL,
    now: now + 30,
  });
  const report = await submitWrongModeReport(db, {
    matchId: joined.matchId,
    reporterId: 'opponent1',
    screenshotUrl: 'https://cdn.example/proof.png',
    now: now + 40,
  });
  await resolveOneKillDisputeReport(db, {
    reportId: report.report.reportId,
    adminId: 'admin1',
    decision: REPORT_STATUSES.VERIFIED,
    now: now + 50,
  });

  // Balance was 200 -> 100 locked -> 0 available after lock -> -100 after ₹100 penalty
  assert.equal((await db.collection('users').doc('playerTwoHundred').get()).data().balance, 0);

  // Attempting to reapply penalty using matchId OR reportId MUST reject
  await assert.rejects(
    () =>
      applyAdminPenaltyToUser(db, {
        adminUserId: 'admin1',
        targetUserId: 'playerTwoHundred',
        amount: 100,
        reason: 'Duplicate manual attempt using matchId',
        referenceId: joined.matchId,
        now: now + 60,
      }),
    (err: any) => err instanceof WalletOperationError && err.code === 'DUPLICATE_PENALTY'
  );
  await assert.rejects(
    () =>
      applyAdminPenaltyToUser(db, {
        adminUserId: 'admin1',
        targetUserId: 'playerTwoHundred',
        amount: 100,
        reason: 'Duplicate manual attempt using reportId',
        referenceId: report.report.reportId,
        now: now + 70,
      }),
    (err: any) => err instanceof WalletOperationError && err.code === 'DUPLICATE_PENALTY'
  );
  await assert.rejects(
    () =>
      resolveOneKillDisputeReport(db, {
        reportId: report.report.reportId,
        adminId: 'admin1',
        decision: REPORT_STATUSES.VERIFIED,
        now: now + 80,
      }),
    (err: any) => err instanceof OneKillReportError && err.code === 'REPORT_ALREADY_RESOLVED'
  );
});

test('Case 6: Concurrent wallet transactions serialize cleanly without corrupting the balance', async () => {
  const { db, now } = await setupWalletWorld();

  // Part A: Two simultaneous identical penalty calls -> strictly ONE succeeds, ONE fails DUPLICATE_PENALTY
  const [r1, r2] = await Promise.allSettled([
    applyAdminPenaltyToUser(db, {
      adminUserId: 'admin1',
      targetUserId: 'playerZero',
      amount: 100,
      reason: 'Concurrent admin penalty',
      referenceId: 'M_CONCURRENT_DUP',
      now,
    }),
    applyAdminPenaltyToUser(db, {
      adminUserId: 'admin1',
      targetUserId: 'playerZero',
      amount: 100,
      reason: 'Concurrent admin penalty',
      referenceId: 'M_CONCURRENT_DUP',
      now: now + 1,
    }),
  ]);

  const fulfilledCount = [r1, r2].filter((r) => r.status === 'fulfilled').length;
  const rejectedCount = [r1, r2].filter((r) => r.status === 'rejected').length;
  assert.equal(fulfilledCount, 1);
  assert.equal(rejectedCount, 1);
  assert.equal((await db.collection('users').doc('playerZero').get()).data().balance, -100);

  // Part B: Multiple distinct concurrent penalty + credit transactions on the same user preserve exact arithmetic
  await Promise.all([
    applyAdminPenaltyToUser(db, {
      adminUserId: 'admin1',
      targetUserId: 'playerFifty', // starts at 50
      amount: 100,
      reason: 'Penalty 1',
      referenceId: 'M_CONC_1',
      now: now + 10,
    }),
    applyAdminPenaltyToUser(db, {
      adminUserId: 'admin1',
      targetUserId: 'playerFifty',
      amount: 75,
      reason: 'Penalty 2',
      referenceId: 'M_CONC_2',
      now: now + 11,
    }),
    db.runTransaction(async (tx: any) => {
      const ref = db.collection('users').doc('playerFifty');
      const snap = await tx.get(ref);
      const credit = applyWalletCredit(snap.data()!.balance, 150);
      tx.update(ref, { balance: credit.balanceAfter });
    }),
  ]);

  // Expected: 50 - 100 - 75 + 150 = +25 (independent of execution order!)
  assert.equal((await db.collection('users').doc('playerFifty').get()).data().balance, 25);
});
