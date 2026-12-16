import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PLATFORM_FEE_EARNINGS_COLLECTION,
  buildMonthlyPlatformFeeReport,
  buildPlatformFeeEarningRecord,
  computePlatformFeeSummary,
  filterAndSortPlatformFeeRecords,
  formatInrCurrency,
  generateMonthlyReportCsv,
  generatePlatformFeeHistoryCsv,
  getIstDateKey,
  getPlatformFeeDocId,
  hydratePlatformFeeRecord,
  reconcilePlatformFeeRecords,
} from '@/lib/admin/platformFees';
import {
  declareMatchWinnerOrResolveDispute,
  MatchVerificationError,
} from '@/lib/matches/verification';
import { MATCH_STATUSES } from '@/lib/matches/constants';

class FeeTestFirestore {
  collections: Map<string, Map<string, Record<string, any>>> = new Map();
  private txChain: Promise<any> = Promise.resolve();
  private autoIdCounter = 0;

  private ensureCol(name: string) {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  private nextId(prefix = 'doc') {
    this.autoIdCounter += 1;
    return `${prefix}_${this.autoIdCounter}`;
  }

  private clone<T>(val: T): T {
    return JSON.parse(JSON.stringify(val));
  }

  private applyDotUpdate(target: Record<string, any>, updates: Record<string, any>) {
    const out = this.clone(target);
    for (const [k, v] of Object.entries(updates)) {
      if (k.includes('.')) {
        const parts = k.split('.');
        let cursor: any = out;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!cursor[parts[i]] || typeof cursor[parts[i]] !== 'object') {
            cursor[parts[i]] = {};
          }
          cursor = cursor[parts[i]];
        }
        cursor[parts[parts.length - 1]] = this.clone(v);
      } else {
        out[k] = this.clone(v);
      }
    }
    return out;
  }

  collection(name: string): any {
    const col = this.ensureCol(name);
    const makeDocRef = (id?: string) => {
      const docId = id || this.nextId(name.slice(0, 4));
      return {
        id: docId,
        path: `${name}/${docId}`,
        collectionName: name,
        get: async () => {
          const data = col.get(docId);
          return {
            exists: Boolean(data),
            id: docId,
            data: () => (data ? this.clone(data) : undefined),
          };
        },
        set: async (data: Record<string, any>, opts?: { merge?: boolean }) => {
          const prev = col.get(docId) || {};
          const next = opts?.merge ? { ...prev, ...this.clone(data) } : this.clone(data);
          col.set(docId, next);
        },
        update: async (updates: Record<string, any>) => {
          const prev = col.get(docId);
          if (!prev) throw new Error(`Missing document ${name}/${docId}`);
          col.set(docId, this.applyDotUpdate(prev, updates));
        },
      };
    };

    return {
      doc: (id?: string) => makeDocRef(id),
      _colMap: col,
    };
  }

  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const run = this.txChain.then(async () => {
      let wrote = false;
      const pendingOps: Array<() => void> = [];

      const tx = {
        get: async (ref: any) => {
          if (wrote) {
            throw new Error('FIRESTORE_ORDER_VIOLATION: transaction.get called after writes!');
          }
          return await ref.get();
        },
        set: (ref: any, data: Record<string, any>, opts?: { merge?: boolean }) => {
          wrote = true;
          pendingOps.push(() => {
            const col = this.ensureCol(ref.collectionName);
            const prev = col.get(ref.id) || {};
            const cloned = this.clone(data);
            const next = opts?.merge ? { ...prev, ...cloned } : cloned;
            col.set(ref.id, next);
          });
        },
        update: (ref: any, updates: Record<string, any>) => {
          wrote = true;
          pendingOps.push(() => {
            const col = this.ensureCol(ref.collectionName);
            const prev = col.get(ref.id);
            if (!prev) throw new Error(`Missing document ${ref.path}`);
            col.set(ref.id, this.applyDotUpdate(prev, updates));
          });
        },
      };

      const res = await fn(tx);
      for (const op of pendingOps) op();
      return res;
    });

    this.txChain = run.catch(() => {});
    return run;
  }
}

async function seedBasicPlatformAndUsers(db: FeeTestFirestore, options?: { withReferral?: boolean }) {
  await db.collection('settings').doc('platform').set({
    feeConfig: {
      feeMode: 'tiered',
      defaultFeePercent: 10,
      highStakesFeePercent: 6,
      highStakesThreshold: 500,
    },
  });
  await db.collection('settings').doc('referrals').set({
    enabled: true,
    commissionPercentage: 2,
    minWithdrawal: 100,
  });

  await db.collection('users').doc('admin_1').set({
    uid: 'admin_1',
    displayName: 'Super Admin',
    role: 'SUPER_ADMIN',
    balance: 0,
    lockedBalance: 0,
    status: 'ACTIVE',
  });
  await db.collection('users').doc('player_a').set({
    uid: 'player_a',
    displayName: 'Winner A',
    role: 'USER',
    balance: 0,
    lockedBalance: 100,
    status: 'ACTIVE',
  });
  await db.collection('users').doc('player_b').set({
    uid: 'player_b',
    displayName: 'Opponent B',
    role: 'USER',
    balance: 0,
    lockedBalance: 100,
    status: 'ACTIVE',
  });

  if (options?.withReferral) {
    await db.collection('users').doc('referrer_1').set({
      uid: 'referrer_1',
      displayName: 'Referrer User',
      role: 'USER',
      balance: 0,
      lockedBalance: 0,
      status: 'ACTIVE',
    });
    await db.collection('referrals').doc('player_a').set({
      referrerId: 'referrer_1',
      referredUserId: 'player_a',
      status: 'ACTIVE',
    });
  }
}

test('01. Settled match with referral deducts 2% extra winning commission from platform fee (₹100 -> ₹18.40)', async () => {
  const db = new FeeTestFirestore();
  await seedBasicPlatformAndUsers(db, { withReferral: true });

  await db.collection('matches').doc('M_REF_100').set({
    matchId: 'M_REF_100',
    gameMode: 'CLASSIC',
    playerA: 'player_a',
    playerAName: 'Winner A',
    playerB: 'player_b',
    playerBName: 'Opponent B',
    entryAmount: 100,
    poolAmount: 200,
    feePercent: 10,
    platformFee: 20,
    winnerPrize: 180,
    status: MATCH_STATUSES.DISPUTED,
    settled: false,
    createdAt: Date.now() - 60_000,
  });

  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_REF_100',
    adminId: 'admin_1',
    action: 'WINNER',
    winnerId: 'player_a',
    reason: 'Verified victory screenshot',
  });

  const feeDoc = await db
    .collection(PLATFORM_FEE_EARNINGS_COLLECTION)
    .doc(getPlatformFeeDocId('M_REF_100'))
    .get();
  assert.equal(feeDoc.exists, true);
  const feeData = feeDoc.data()!;
  assert.equal(feeData.transactionId, 'FEE_M_REF_100');
  assert.equal(feeData.matchId, 'M_REF_100');
  assert.equal(feeData.gameMode, 'CLASSIC');
  assert.equal(feeData.entryAmount, 100);
  assert.equal(feeData.originalPlatformFee, 20);
  assert.equal(feeData.referralCommissionDeducted, 1.6);
  assert.equal(feeData.finalPlatformFee, 18.4);
  assert.equal(feeData.winnerId, 'player_a');
  assert.equal(feeData.status, 'SETTLED');
  assert.equal(feeData.immutable, true);
  assert.equal(formatInrCurrency(feeData.finalPlatformFee), '₹18.40');
});

test('02. Settled match without referral records full platform fee & prevents duplicate settlement', async () => {
  const db = new FeeTestFirestore();
  await seedBasicPlatformAndUsers(db, { withReferral: false });

  await db.collection('users').doc('player_a').update({ lockedBalance: 1000 });
  await db.collection('users').doc('player_b').update({ lockedBalance: 1000 });

  await db.collection('matches').doc('M_NO_REF_1K').set({
    matchId: 'M_NO_REF_1K',
    gameMode: 'ONE_KILL',
    playerA: 'player_a',
    playerAName: 'Winner A',
    playerB: 'player_b',
    playerBName: 'Opponent B',
    entryAmount: 1000,
    poolAmount: 2000,
    feePercent: 6,
    platformFee: 120,
    winnerPrize: 1880,
    status: MATCH_STATUSES.DISPUTED,
    settled: false,
    createdAt: Date.now() - 60_000,
  });

  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_NO_REF_1K',
    adminId: 'admin_1',
    action: 'WINNER',
    winnerId: 'player_a',
    reason: 'Verified 1 Kill win',
  });

  const feeDoc = await db
    .collection(PLATFORM_FEE_EARNINGS_COLLECTION)
    .doc('FEE_M_NO_REF_1K')
    .get();
  assert.equal(feeDoc.exists, true);
  const data = feeDoc.data()!;
  assert.equal(data.gameMode, 'ONE_KILL');
  assert.equal(data.originalPlatformFee, 120);
  assert.equal(data.referralCommissionDeducted, 0);
  assert.equal(data.finalPlatformFee, 120);

  // Duplicate settlement must reject cleanly and never double-record
  await assert.rejects(
    () =>
      declareMatchWinnerOrResolveDispute(db as any, {
        matchId: 'M_NO_REF_1K',
        adminId: 'admin_1',
        action: 'WINNER',
        winnerId: 'player_a',
        reason: 'Duplicate click',
      }),
    (err: any) => err instanceof MatchVerificationError && err.code === 'ALREADY_FINALIZED'
  );

  const feeColSize = db.collection(PLATFORM_FEE_EARNINGS_COLLECTION)._colMap.size;
  assert.equal(feeColSize, 1);
  const playerADoc = await db.collection('users').doc('player_a').get();
  assert.equal(playerADoc.data()!.balance, 1880);
});

test('03. Disputed, cancelled, draw, and rejected matches never create platform fee earnings', async () => {
  const db = new FeeTestFirestore();
  await seedBasicPlatformAndUsers(db, { withReferral: false });

  await db.collection('matches').doc('M_DRAW').set({
    matchId: 'M_DRAW',
    gameMode: 'CLASSIC',
    playerA: 'player_a',
    playerB: 'player_b',
    entryAmount: 100,
    poolAmount: 200,
    status: MATCH_STATUSES.DISPUTED,
    settled: false,
    createdAt: Date.now(),
  });

  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_DRAW',
    adminId: 'admin_1',
    action: 'DRAW',
    reason: 'Both disconnected',
  });

  assert.equal(db.collection(PLATFORM_FEE_EARNINGS_COLLECTION)._colMap.size, 0);

  const reconciled = reconcilePlatformFeeRecords({
    ledgerDocs: [],
    settlementDocs: [],
    matchDocs: [
      {
        id: 'M_DISPUTED',
        playerA: 'u1',
        playerB: 'u2',
        entryAmount: 500,
        status: 'DISPUTED',
        settled: false,
      },
      {
        id: 'M_CANCELLED',
        playerA: 'u1',
        playerB: 'u2',
        entryAmount: 500,
        status: 'CANCELLED',
        settled: true,
      },
      {
        id: 'M_REJECTED',
        playerA: 'u1',
        playerB: 'u2',
        entryAmount: 500,
        status: 'REJECTED',
        settled: true,
      },
      {
        id: 'M_PENDING',
        playerA: 'u1',
        playerB: 'u2',
        entryAmount: 500,
        status: 'PLAYING',
        settled: false,
      },
    ],
  });
  assert.equal(reconciled.length, 0);
});

test('04. Daily (IST), Yesterday, Month change, Lifetime totals, Search, Filters, and Reconciliation avoid double-counting', () => {
  // Reference server time: 16 Dec 2026 14:30:00 IST (09:00:00 UTC)
  const nowMs = Date.UTC(2026, 11, 16, 9, 0, 0);

  // Today (16 Dec 2026 01:00 AM IST = 15 Dec 2026 19:30 UTC -> IST boundary check!)
  const todayEarlyIstMs = Date.UTC(2026, 11, 15, 19, 30, 0);
  assert.equal(getIstDateKey(todayEarlyIstMs), '2026-12-16');

  // Today later (16 Dec 2026 11:45 AM IST = 16 Dec 2026 06:15 UTC)
  const todayLaterMs = Date.UTC(2026, 11, 16, 6, 15, 0);

  // Yesterday (15 Dec 2026 05:00 PM IST = 15 Dec 2026 11:30 UTC)
  const yesterdayMs = Date.UTC(2026, 11, 15, 11, 30, 0);

  // Previous month (20 Nov 2026 12:00 PM IST = 20 Nov 2026 06:30 UTC)
  const prevMonthMs = Date.UTC(2026, 10, 20, 6, 30, 0);

  const ledgerDocs = [
    buildPlatformFeeEarningRecord({
      matchId: 'M1001',
      gameMode: 'CLASSIC',
      entryAmount: 100,
      poolAmount: 200,
      feePercent: 10,
      originalPlatformFee: 20,
      referralCommissionPercentage: 0,
      referralCommissionAmount: 0,
      finalPlatformFee: 20,
      winnerPrize: 180,
      winnerExtraWinningAmount: 80,
      winnerId: 'u_w1',
      settledAt: todayEarlyIstMs,
    }),
    buildPlatformFeeEarningRecord({
      matchId: 'M1002',
      gameMode: 'ONE_KILL',
      entryAmount: 100,
      poolAmount: 200,
      feePercent: 10,
      originalPlatformFee: 20,
      referralCommissionPercentage: 2,
      referralCommissionAmount: 1.6,
      finalPlatformFee: 18.4,
      winnerPrize: 180,
      winnerExtraWinningAmount: 80,
      winnerId: 'u_w2',
      settledAt: todayLaterMs,
    }),
    buildPlatformFeeEarningRecord({
      matchId: 'M1003',
      gameMode: 'CLASSIC',
      entryAmount: 1000,
      poolAmount: 2000,
      feePercent: 6,
      originalPlatformFee: 120,
      referralCommissionPercentage: 0,
      referralCommissionAmount: 0,
      finalPlatformFee: 120,
      winnerPrize: 1880,
      winnerExtraWinningAmount: 880,
      winnerId: 'u_w3',
      settledAt: yesterdayMs,
    }),
    buildPlatformFeeEarningRecord({
      matchId: 'M0999',
      gameMode: 'ONE_KILL',
      entryAmount: 250,
      poolAmount: 500,
      feePercent: 10,
      originalPlatformFee: 50,
      referralCommissionPercentage: 2,
      referralCommissionAmount: 4,
      finalPlatformFee: 46,
      winnerPrize: 450,
      winnerExtraWinningAmount: 200,
      winnerId: 'u_w4',
      settledAt: prevMonthMs,
    }),
  ];

  // Reconcile alongside duplicate settlement + match entries for M1001 -> must NOT double count!
  const records = reconcilePlatformFeeRecords({
    ledgerDocs,
    settlementDocs: [
      {
        settlementId: 'STL_M1001',
        matchId: 'M1001',
        mode: 'WINNER',
        winnerId: 'u_w1',
        finalPlatformFee: 20,
        createdAt: todayEarlyIstMs,
      },
    ],
    matchDocs: [
      {
        id: 'M1001',
        playerA: 'u_w1',
        playerB: 'u_l1',
        status: 'WINNER_APPROVED',
        settled: true,
        finalPlatformFee: 20,
      },
    ],
  });

  assert.equal(records.length, 4);

  const summary = computePlatformFeeSummary(records, nowMs);
  assert.equal(summary.todayEarnings, 38.4); // 20 + 18.4
  assert.equal(summary.todayMatchesCount, 2);
  assert.equal(summary.yesterdayEarnings, 120);
  assert.equal(summary.yesterdayMatchesCount, 1);
  assert.equal(summary.thisMonthEarnings, 158.4); // 38.4 + 120
  assert.equal(summary.thisMonthMatchesCount, 3);
  assert.equal(summary.lifetimeEarnings, 204.4); // 158.4 + 46
  assert.equal(summary.lifetimeMatchesCount, 4);

  // Presets & search & mode filters
  assert.equal(
    filterAndSortPlatformFeeRecords(records, { preset: 'TODAY', nowMs }).length,
    2
  );
  assert.equal(
    filterAndSortPlatformFeeRecords(records, { preset: 'YESTERDAY', nowMs }).length,
    1
  );
  assert.equal(
    filterAndSortPlatformFeeRecords(records, { preset: 'THIS_MONTH', nowMs }).length,
    3
  );
  assert.equal(
    filterAndSortPlatformFeeRecords(records, { preset: 'PREVIOUS_MONTH', nowMs }).length,
    1
  );
  assert.equal(
    filterAndSortPlatformFeeRecords(records, { selectedDate: '2026-12-16', nowMs }).length,
    2
  );
  assert.equal(
    filterAndSortPlatformFeeRecords(records, { search: 'FEE_M1002', nowMs })[0].matchId,
    'M1002'
  );
  assert.equal(
    filterAndSortPlatformFeeRecords(records, { gameMode: 'ONE_KILL', nowMs }).length,
    2
  );
  const oldestFirst = filterAndSortPlatformFeeRecords(records, { sort: 'oldest', nowMs });
  assert.equal(oldestFirst[0].matchId, 'M0999');

  // Monthly report
  const monthly = buildMonthlyPlatformFeeReport(records);
  assert.equal(monthly.length, 2);
  assert.equal(monthly[0].monthKey, '2026-12');
  assert.equal(monthly[0].settledMatchesCount, 3);
  assert.equal(monthly[0].totalOriginalPlatformFee, 160);
  assert.equal(monthly[0].totalReferralDeducted, 1.6);
  assert.equal(monthly[0].finalPlatformFeeEarned, 158.4);
  assert.equal(monthly[1].monthKey, '2026-11');
  assert.equal(monthly[1].finalPlatformFeeEarned, 46);
});

test('05. CSV exports include required columns, apply filters cleanly, and neutralize formula prefixes', () => {
  const sample = hydratePlatformFeeRecord(
    buildPlatformFeeEarningRecord({
      matchId: 'M_CSV_1',
      gameMode: 'CLASSIC',
      entryAmount: 100,
      poolAmount: 200,
      feePercent: 10,
      originalPlatformFee: 20,
      referralCommissionPercentage: 2,
      referralCommissionAmount: 1.6,
      finalPlatformFee: 18.4,
      winnerPrize: 180,
      winnerExtraWinningAmount: 80,
      winnerId: 'u_winner',
      winnerName: '=cmd|test',
      settledAt: Date.UTC(2026, 11, 16, 5, 0, 0),
    })
  );

  const historyCsv = generatePlatformFeeHistoryCsv([sample]);
  assert.match(historyCsv, /Transaction ID/);
  assert.match(historyCsv, /Original Platform Fee \(INR\)/);
  assert.match(historyCsv, /Referral Commission Deducted \(INR\)/);
  assert.match(historyCsv, /Final Platform Fee Earned \(INR\)/);
  assert.match(historyCsv, /"FEE_M_CSV_1"/);
  assert.match(historyCsv, /"18\.4"/);
  assert.match(historyCsv, /"'=cmd\|test"/);

  const monthlyCsv = generateMonthlyReportCsv(buildMonthlyPlatformFeeReport([sample]));
  assert.match(monthlyCsv, /Month & Year/);
  assert.match(monthlyCsv, /"2026-12"/);
  assert.match(monthlyCsv, /"18\.4"/);
});

test('06. Security: API route enforces verifyAdminSession and firestore.rules blocks non-admins from platformFeeEarnings', () => {
  const routeSrc = fs.readFileSync(
    path.resolve('src/app/api/admin/platform-fees/route.ts'),
    'utf8'
  );
  assert.match(routeSrc, /verifyAdminSession\(req\)/);
  assert.match(routeSrc, /private, no-store/);

  const rulesSrc = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert.match(
    rulesSrc,
    /match\s+\/platformFeeEarnings\/\{feeId\}\s*\{[\s\S]*allow\s+read:\s*if\s+isAdmin\(\);[\s\S]*allow\s+create,\s*update,\s*delete:\s*if\s+false;/
  );
});
