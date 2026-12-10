import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MATCHMAKING_LOCK_STATUSES,
  MATCH_STATUSES,
  PUBLIC_GAME_SECRETS_COLLECTION,
  PUBLIC_LISTING_STATUSES,
  ROOM_CODE_SUBMISSION_WINDOW_MS,
} from '@/lib/matches/constants';
import {
  cancelPublicGameListing,
  createPublicGameListing,
  expirePublicGameListing,
  expireRoomCodeTimeoutMatch,
  getCreatorListingRoomCode,
  joinPublicGameListing,
  MatchmakingError,
  processPendingCleanupJob,
} from '@/lib/matches/matchmaking';
import { declareMatchWinnerOrResolveDispute } from '@/lib/matches/verification';

/**
 * Firestore simulator implementing subcollections, where/in/<= queries, delete(),
 * and true optimistic concurrency control (OCC) with version-checked retries so
 * simultaneous join / contention tests exercise real transaction conflict paths.
 */
class OccInMemoryFirestore {
  private collections: Map<string, Map<string, Record<string, any>>> = new Map();
  private docVersions: Map<string, number> = new Map();
  private colVersions: Map<string, number> = new Map();
  private autoIdCounter = 0;
  public injectConflictCount = 0;
  public totalTxAttempts = 0;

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
    if (val === undefined) {
      throw new Error('Undefined value in Firestore write');
    }
    return JSON.parse(JSON.stringify(val));
  }

  private getVersion(docPath: string): number {
    return this.docVersions.get(docPath) || 0;
  }

  private getColVersion(colPath: string): number {
    return this.colVersions.get(colPath) || 0;
  }

  private makeQuerySnapshot(colPath: string, filters: Array<{ field: string; op: string; value: any }>, maxLimit?: number) {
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
      docs: rows.map((row) => ({
        ...row,
        exists: true,
      })),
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
        col.set(docId, { ...this.deepClone(prev), ...this.deepClone(updates) });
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
    const buildQuery = (filters: Array<{ field: string; op: string; value: any }> = [], maxLimit?: number): any => ({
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
      this.totalTxAttempts += 1;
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
          // Single document read
          if (!readDocVersions.has(target.path)) {
            readDocVersions.set(target.path, this.getVersion(target.path));
          }
          // Yield a microtask so concurrent Promise.all callers genuinely interleave reads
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
              col.set(ref.id, { ...prev, ...cloned });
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

      // Force explicit contention retry if requested (Test F)
      if (this.injectConflictCount > 0) {
        this.injectConflictCount -= 1;
        continue;
      }

      // Atomic OCC verification before applying pendingOps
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

      if (conflicted) {
        continue;
      }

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

async function seedUsers() {
  const db = new OccInMemoryFirestore();
  const now = 1_750_000_000_000;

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
    displayName: 'Creator Alpha',
    role: 'USER',
    balance: 2000,
    lockedBalance: 0,
  });

  await db.collection('users').doc('userB').set({
    uid: 'userB',
    displayName: 'Joiner Bravo',
    role: 'USER',
    balance: 2000,
    lockedBalance: 0,
  });

  await db.collection('users').doc('userC').set({
    uid: 'userC',
    displayName: 'Joiner Charlie',
    role: 'USER',
    balance: 2000,
    lockedBalance: 0,
  });

  await db.collection('users').doc('userD').set({
    uid: 'userD',
    displayName: 'Unrelated Delta',
    role: 'USER',
    balance: 1500,
    lockedBalance: 0,
  });

  return { db, now };
}

test('Test A — Multiple public listings from one creator with manual room code & no permanent match history', async () => {
  const { db, now } = await seedUsers();

  const g1 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 100, roomCode: '11223344', now });
  const g2 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 500, roomCode: '22334455', now: now + 10 });
  const g3 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 1000, roomCode: '33445566', now: now + 20 });

  assert.equal(g1.status, PUBLIC_LISTING_STATUSES.OPEN);
  assert.equal(g2.status, PUBLIC_LISTING_STATUSES.OPEN);
  assert.equal(g3.status, PUBLIC_LISTING_STATUSES.OPEN);
  // Room code is NEVER exposed on publicGames
  assert.equal(g1.roomCode, null);
  assert.equal(g2.roomCode, null);
  assert.equal(g3.roomCode, null);

  const openListings = db.getAllDocs('publicGames').filter((g) => g.status === 'OPEN');
  assert.equal(openListings.length, 3);

  // Zero permanent matches created on listing publish
  assert.equal(db.getAllDocs('matches').length, 0);

  // Wallet reserved safely (2000 -> 400 available, 1600 locked)
  const userA = (await db.collection('users').doc('userA').get()).data();
  assert.equal(userA.balance, 400);
  assert.equal(userA.lockedBalance, 1600);

  // Creator can access room code before matchmaking; non-creators cannot
  const secretForCreator = await getCreatorListingRoomCode(db as any, { gameId: g1.gameId, userId: 'userA' });
  assert.equal(secretForCreator.roomCode, '11223344');
  await assert.rejects(
    () => getCreatorListingRoomCode(db as any, { gameId: g1.gameId, userId: 'userB' }),
    (err: any) => err instanceof MatchmakingError && err.statusCode === 403
  );
});

test('Test B — Successful match creates 1 confirmed match, marks Game 1 MATCHED, auto-cancels & refunds other listings for BOTH users, and sends notifications', async () => {
  const { db, now } = await seedUsers();

  const a1 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 100, roomCode: '11112222', now });
  const a2 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 500, roomCode: '22223333', now: now + 10 });
  const a3 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 1000, roomCode: '33334444', now: now + 20 });

  const b1 = await createPublicGameListing(db as any, { userId: 'userB', entryFee: 200, roomCode: '44445555', now: now + 30 });
  const b2 = await createPublicGameListing(db as any, { userId: 'userB', entryFee: 300, roomCode: '55556666', now: now + 40 });

  const joined = await joinPublicGameListing(db as any, { gameId: a1.gameId, joinerId: 'userB', now: now + 100 });
  assert.equal(joined.idempotent, false);
  assert.equal(joined.status, MATCH_STATUSES.ROOM_CODE_SUBMITTED);
  assert.equal(joined.roomCodeReady, true);
  assert.equal(joined.cancelledCreatorListings, 2);
  assert.equal(joined.cancelledJoinerListings, 2);

  // Exactly 1 permanent match created
  const matches = db.getAllDocs('matches');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].playerA, 'userA');
  assert.equal(matches[0].playerB, 'userB');
  assert.equal(matches[0].roomCode, '11112222');

  // Target listing is MATCHED, all others CANCELLED with secrets cleaned up
  assert.equal((await db.collection('publicGames').doc(a1.gameId).get()).data().status, 'MATCHED');
  for (const id of [a2.gameId, a3.gameId, b1.gameId, b2.gameId]) {
    const doc = (await db.collection('publicGames').doc(id).get()).data();
    assert.equal(doc.status, 'CANCELLED');
    assert.equal(doc.cancelledReason, 'ENTERED_OTHER_MATCH');
    assert.equal(doc.coinsLocked, false);
    assert.equal((await db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(id).get()).exists, false);
  }

  // User A: 2000 initial - 100 confirmed match = 1900 balance, 100 lockedBalance
  const uA = (await db.collection('users').doc('userA').get()).data();
  assert.equal(uA.balance, 1900);
  assert.equal(uA.lockedBalance, 100);

  // User B: 2000 initial - 100 confirmed match (with b1=200 & b2=300 refunded) = 1900 balance, 100 lockedBalance
  const uB = (await db.collection('users').doc('userB').get()).data();
  assert.equal(uB.balance, 1900);
  assert.equal(uB.lockedBalance, 100);

  // Matchmaking locks set on both participants
  const lockA = (await db.collection('users').doc('userA').collection('matchmaking').doc('current').get()).data();
  const lockB = (await db.collection('users').doc('userB').collection('matchmaking').doc('current').get()).data();
  assert.equal(lockA.lockStatus, MATCHMAKING_LOCK_STATUSES.MATCHED);
  assert.equal(lockA.activeMatchId, joined.matchId);
  assert.equal(lockB.lockStatus, MATCHMAKING_LOCK_STATUSES.MATCHED);
  assert.equal(lockB.activeMatchId, joined.matchId);

  // Notifications written
  const notes = db.getAllDocs('notifications');
  assert.ok(notes.some((n) => n.userId === 'userA' && n.message === 'You have successfully matched with another player.'));
  assert.ok(notes.some((n) => n.userId === 'userB' && n.message === 'You have successfully matched with another player.'));
  assert.ok(notes.some((n) => n.userId === 'userA' && n.message === 'Your other public listings have been cancelled because you entered a match.'));
  assert.ok(notes.some((n) => n.userId === 'userB' && n.message === 'Your other public listings have been cancelled because you entered a match.'));
});

test('Test C — Simultaneous joins by User B (Game 1) & User C (Game 2) on same creator: strictly one wins, other rejects cleanly', async () => {
  const { db, now } = await seedUsers();

  const a1 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 100, roomCode: '11112222', now });
  const a2 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 500, roomCode: '22223333', now: now + 10 });
  const a3 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 1000, roomCode: '33334444', now: now + 20 });

  const [resB, resC] = await Promise.allSettled([
    joinPublicGameListing(db as any, { gameId: a1.gameId, joinerId: 'userB', now: now + 100 }),
    joinPublicGameListing(db as any, { gameId: a2.gameId, joinerId: 'userC', now: now + 100 }),
  ]);

  const fulfilled = [resB, resC].filter((r) => r.status === 'fulfilled');
  const rejected = [resB, resC].filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].reason.message, /creator has already matched with another player/i);

  // Strictly 1 match created for User A; other open listings cancelled
  const matches = db.getAllDocs('matches');
  assert.equal(matches.length, 1);
  assert.equal((await db.collection('publicGames').doc(a3.gameId).get()).data().status, 'CANCELLED');

  // Winner stays matched; loser joiner retains untouched 2000 balance & 0 lockedBalance + receives rejection notice
  const loserId = resB.status === 'rejected' ? 'userB' : 'userC';
  const loserUser = (await db.collection('users').doc(loserId).get()).data();
  assert.equal(loserUser.balance, 2000);
  assert.equal(loserUser.lockedBalance, 0);
  const notes = db.getAllDocs('notifications');
  assert.ok(notes.some((n) => n.userId === loserId && n.type === 'JOIN_REJECTED'));
});

test('Test D — Same user attempts to join two listings from different creators simultaneously: only one succeeds', async () => {
  const { db, now } = await seedUsers();

  const gA = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 200, roomCode: '123456', now });
  const gD = await createPublicGameListing(db as any, { userId: 'userD', entryFee: 200, roomCode: '654321', now: now + 10 });

  const [r1, r2] = await Promise.allSettled([
    joinPublicGameListing(db as any, { gameId: gA.gameId, joinerId: 'userB', now: now + 50 }),
    joinPublicGameListing(db as any, { gameId: gD.gameId, joinerId: 'userB', now: now + 50 }),
  ]);

  const successes = [r1, r2].filter((r) => r.status === 'fulfilled');
  const failures = [r1, r2].filter((r) => r.status === 'rejected');
  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);
  assert.equal(db.getAllDocs('matches').length, 1);

  const uB = (await db.collection('users').doc('userB').get()).data();
  assert.equal(uB.balance, 1800);
  assert.equal(uB.lockedBalance, 200);
});

test('Test E — Repeated button click on same listing by same user is idempotent with single match & single wallet deduction', async () => {
  const { db, now } = await seedUsers();

  const gA = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 300, roomCode: '777888', now });

  const [first, second] = await Promise.all([
    joinPublicGameListing(db as any, { gameId: gA.gameId, joinerId: 'userB', now: now + 20 }),
    joinPublicGameListing(db as any, { gameId: gA.gameId, joinerId: 'userB', now: now + 21 }),
  ]);

  assert.equal(first.matchId, second.matchId);
  assert.ok(first.idempotent || second.idempotent);
  assert.ok(!(first.idempotent && second.idempotent));
  assert.equal(db.getAllDocs('matches').length, 1);

  const uB = (await db.collection('users').doc('userB').get()).data();
  assert.equal(uB.balance, 1700);
  assert.equal(uB.lockedBalance, 300);
});

test('Test F — Transaction retry under Firestore contention revalidates conditions cleanly with no duplicate match or double refund', async () => {
  const { db, now } = await seedUsers();

  const a1 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 400, roomCode: '888999', now });
  const a2 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 500, roomCode: '999888', now: now + 10 });

  // Inject an artificial ABORTED transaction contention retry right before commit
  db.injectConflictCount = 1;
  const attemptsBefore = db.totalTxAttempts;

  const joined = await joinPublicGameListing(db as any, { gameId: a1.gameId, joinerId: 'userB', now: now + 50 });
  assert.ok(db.totalTxAttempts >= attemptsBefore + 2, 'Transaction must have retried at least once');
  assert.equal(joined.cancelledCreatorListings, 1);
  assert.equal(db.getAllDocs('matches').length, 1);

  // Zero duplicate refunds even after retry
  const refundTxs = db.getAllDocs('coinTransactions').filter((t) => t.id === `TX_REFUND_${a2.gameId}`);
  assert.equal(refundTxs.length, 1);
  const uA = (await db.collection('users').doc('userA').get()).data();
  assert.equal(uA.balance, 1600);
  assert.equal(uA.lockedBalance, 400);
});

test('Test G — Cancelling open listing before opponent joins releases coins, deletes secret & creates no match history', async () => {
  const { db, now } = await seedUsers();

  const g1 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 600, roomCode: '445566', now });
  const cancelRes = await cancelPublicGameListing(db as any, { gameId: g1.gameId, userId: 'userA', now: now + 100 });

  assert.equal(cancelRes.refundedAmount, 600);
  assert.equal(cancelRes.newBalance, 2000);
  assert.equal((await db.collection('publicGames').doc(g1.gameId).get()).data().status, 'CANCELLED');
  assert.equal((await db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(g1.gameId).get()).exists, false);
  assert.equal(db.getAllDocs('matches').length, 0);

  // Expiry also releases reserved coins and emits LISTING_EXPIRED notification cleanly once
  const g2 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 250, roomCode: '556677', now: now + 200 });
  const expRes = await expirePublicGameListing(db as any, { gameId: g2.gameId, callerId: 'userA', now: now + 700_000 });
  assert.equal(expRes.expired, true);
  assert.equal(expRes.refundedAmount, 250);
  assert.equal((await db.collection('users').doc('userA').get()).data().balance, 2000);
  assert.ok(db.getAllDocs('notifications').some((n) => n.userId === 'userA' && n.message === 'Your public game listing has expired.'));
});

test('Test H — Confirmed match stays protected, unrelated users open listings remain OPEN, and settlement unlocks players cleanly', async () => {
  const { db, now } = await seedUsers();
  await db.collection('users').doc('admin_1').set({ uid: 'admin_1', displayName: 'Admin', role: 'SUPER_ADMIN', balance: 0, lockedBalance: 0 });

  const a1 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 100, roomCode: '101010', now });
  const a2 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 200, roomCode: '202020', now: now + 10 });
  const unrelatedD = await createPublicGameListing(db as any, { userId: 'userD', entryFee: 500, roomCode: '303030', now: now + 20 });

  const joined = await joinPublicGameListing(db as any, { gameId: a1.gameId, joinerId: 'userB', now: now + 30 });

  // Confirmed match is preserved & MATCHED, unrelated user D listing remains untouched & OPEN
  assert.equal((await db.collection('publicGames').doc(a1.gameId).get()).data().status, 'MATCHED');
  assert.equal((await db.collection('publicGames').doc(a2.gameId).get()).data().status, 'CANCELLED');
  assert.equal((await db.collection('publicGames').doc(unrelatedD.gameId).get()).data().status, 'OPEN');
  assert.equal((await db.collection('matches').doc(joined.matchId).get()).exists, true);

  // Settlement via admin verification unlocks both participants' matchmaking locks so they can play again
  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: joined.matchId,
    adminId: 'admin_1',
    action: 'WINNER',
    winnerId: 'userA',
    reason: 'Verified winner screenshot',
    now: now + 1000,
  });

  const lockA = (await db.collection('users').doc('userA').collection('matchmaking').doc('current').get()).data();
  const lockB = (await db.collection('users').doc('userB').collection('matchmaking').doc('current').get()).data();
  assert.equal(lockA.lockStatus, MATCHMAKING_LOCK_STATUSES.UNLOCKED);
  assert.equal(lockB.lockStatus, MATCHMAKING_LOCK_STATUSES.UNLOCKED);
  assert.equal((await db.collection('publicGames').doc(unrelatedD.gameId).get()).data().status, 'OPEN');
});

test('Test I — Wallet failure leaves zero locks, zero matches, and never creates negative balances', async () => {
  const { db, now } = await seedUsers();
  await db.collection('users').doc('poorUser').set({
    uid: 'poorUser',
    displayName: 'Low Balance Player',
    role: 'USER',
    balance: 50,
    lockedBalance: 0,
  });

  const g1 = await createPublicGameListing(db as any, { userId: 'userA', entryFee: 500, roomCode: '717171', now });

  await assert.rejects(
    () => joinPublicGameListing(db as any, { gameId: g1.gameId, joinerId: 'poorUser', now: now + 50 }),
    (err: any) => err instanceof MatchmakingError && err.code === 'INSUFFICIENT_BALANCE'
  );

  // Listing stays OPEN, zero matches created, no locks held, balance stays non-negative
  assert.equal((await db.collection('publicGames').doc(g1.gameId).get()).data().status, 'OPEN');
  assert.equal(db.getAllDocs('matches').length, 0);
  const poorUser = (await db.collection('users').doc('poorUser').get()).data();
  assert.equal(poorUser.balance, 50);
  assert.equal(poorUser.lockedBalance, 0);
  assert.equal((await db.collection('users').doc('poorUser').collection('matchmaking').doc('current').get()).exists, false);
  assert.equal((await db.collection('users').doc('userA').collection('matchmaking').doc('current').get()).exists, false);
});

test('Overflow cleanup job processes CLEANUP_PENDING listings idempotently without double refunds', async () => {
  const { db, now } = await seedUsers();
  // Create 42 open listings (> MAX_INLINE_CANCEL_LISTINGS=40) to exercise CLEANUP_PENDING background sweep
  await db.collection('users').doc('userA').update({ balance: 100000 });
  const listings: any[] = [];
  for (let i = 0; i < 42; i++) {
    listings.push(
      await createPublicGameListing(db as any, {
        userId: 'userA',
        entryFee: 100,
        roomCode: String(100000 + i),
        now: now + i,
      })
    );
  }

  const joined = await joinPublicGameListing(db as any, {
    gameId: listings[0].gameId,
    joinerId: 'userB',
    now: now + 1000,
  });
  assert.equal(joined.needsOverflowCleanup, true);

  // Trigger cleanup job again explicitly to prove idempotency
  await processPendingCleanupJob(db as any, joined.matchId, now + 2000);

  const allGames = db.getAllDocs('publicGames');
  assert.equal(allGames.filter((g) => g.status === 'MATCHED').length, 1);
  assert.equal(allGames.filter((g) => g.status === 'CANCELLED').length, 41);
  assert.equal(allGames.filter((g) => g.status === 'OPEN' || g.status === 'CLEANUP_PENDING').length, 0);

  const uA = (await db.collection('users').doc('userA').get()).data();
  assert.equal(uA.balance, 99900);
  assert.equal(uA.lockedBalance, 100);
});

test('Post-join room code flow: listing without upfront room code enters WAITING_FOR_ROOM_CODE when opponent joins', async () => {
  const { db, now } = await seedUsers();

  const openListing = await createPublicGameListing(db as any, {
    userId: 'userA',
    entryFee: 250,
    now,
  });

  assert.equal(openListing.hasRoomCode, false);
  assert.equal(openListing.roomCode, null);
  assert.equal((await db.collection(PUBLIC_GAME_SECRETS_COLLECTION).doc(openListing.gameId).get()).exists, false);

  const joined = await joinPublicGameListing(db as any, {
    gameId: openListing.gameId,
    joinerId: 'userB',
    now: now + 50,
  });

  assert.equal(joined.roomCodeReady, false);
  assert.equal(joined.status, 'WAITING_FOR_ROOM_CODE');
  const matchDoc = (await db.collection('matches').doc(joined.matchId).get()).data();
  assert.equal(matchDoc.status, 'WAITING_FOR_ROOM_CODE');
  assert.equal(matchDoc.roomCode, null);
  assert.equal(matchDoc.roomCodeDeadlineAt, now + 50 + ROOM_CODE_SUBMISSION_WINDOW_MS);

  // Trying to expire BEFORE 4 minutes elapse must reject cleanly
  await assert.rejects(
    () =>
      expireRoomCodeTimeoutMatch(db as any, {
        matchId: joined.matchId,
        callerId: 'userB',
        now: now + 50 + ROOM_CODE_SUBMISSION_WINDOW_MS - 1000,
      }),
    (err: any) => err instanceof MatchmakingError && err.code === 'TIMER_NOT_EXPIRED'
  );

  // At/after 4 minutes without room code, match auto-cancels & refunds BOTH players and releases both locks
  const expired = await expireRoomCodeTimeoutMatch(db as any, {
    matchId: joined.matchId,
    callerId: 'userB',
    now: now + 50 + ROOM_CODE_SUBMISSION_WINDOW_MS + 100,
  });
  assert.equal(expired.success, true);
  assert.equal(expired.status, MATCH_STATUSES.CANCELLED);
  assert.equal(expired.cancelledReason, 'ROOM_CODE_TIMEOUT');
  assert.equal(expired.refundedAmount, 250);

  const matchAfter = (await db.collection('matches').doc(joined.matchId).get()).data();
  assert.equal(matchAfter.status, MATCH_STATUSES.CANCELLED);
  assert.equal(matchAfter.settled, true);
  assert.equal(matchAfter.cancelledReason, 'ROOM_CODE_TIMEOUT');

  const userAAfter = (await db.collection('users').doc('userA').get()).data();
  const userBAfter = (await db.collection('users').doc('userB').get()).data();
  assert.equal(userAAfter.balance, 2000);
  assert.equal(userAAfter.lockedBalance, 0);
  assert.equal(userBAfter.balance, 2000);
  assert.equal(userBAfter.lockedBalance, 0);

  const lockA = (await db.collection('users').doc('userA').collection('matchmaking').doc('current').get()).data();
  const lockB = (await db.collection('users').doc('userB').collection('matchmaking').doc('current').get()).data();
  assert.equal(lockA.lockStatus, MATCHMAKING_LOCK_STATUSES.UNLOCKED);
  assert.equal(lockB.lockStatus, MATCHMAKING_LOCK_STATUSES.UNLOCKED);

  // Re-running expire idempotently never double-refunds
  const repeat = await expireRoomCodeTimeoutMatch(db as any, {
    matchId: joined.matchId,
    callerId: 'userA',
    now: now + 50 + ROOM_CODE_SUBMISSION_WINDOW_MS + 5000,
  });
  assert.equal(repeat.alreadyCancelled, true);
  assert.equal((await db.collection('users').doc('userA').get()).data().balance, 2000);
  assert.equal((await db.collection('users').doc('userB').get()).data().balance, 2000);

  // Race guard: if creator submits room code before expire runs, expire rejects cancellation cleanly
  const openListing2 = await createPublicGameListing(db as any, {
    userId: 'userA',
    entryFee: 100,
    now: now + 500_000,
  });
  const joined2 = await joinPublicGameListing(db as any, {
    gameId: openListing2.gameId,
    joinerId: 'userB',
    now: now + 500_050,
  });
  await db.collection('matches').doc(joined2.matchId).update({
    status: MATCH_STATUSES.ROOM_CODE_SUBMITTED,
    roomCode: '654321',
  });
  const progressedRes = await expireRoomCodeTimeoutMatch(db as any, {
    matchId: joined2.matchId,
    callerId: 'userB',
    now: now + 500_050 + ROOM_CODE_SUBMISSION_WINDOW_MS + 1000,
  });
  assert.equal(progressedRes.success, false);
  assert.equal(progressedRes.alreadySubmittedOrProgressed, true);
});
