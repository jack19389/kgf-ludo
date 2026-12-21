import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  LIVE_MATCHES_COLLECTION,
  MAX_LIVE_MATCHES_DISPLAY,
  buildLiveMatchPublicRecord,
  formatLiveMatchStartTime,
  getLiveMatchStatusLabel,
  isEligibleLiveMatch,
  normalizeLiveMatchesList,
  sanitizePublicPlayerName,
  syncActiveLiveMatches,
  syncLiveMatchInTx,
} from '@/lib/matches/liveMatches';
import {
  createPublicGameListing,
  expireRoomCodeTimeoutMatch,
  joinPublicGameListing,
} from '@/lib/matches/matchmaking';
import { GAME_MODES, MATCH_STATUSES } from '@/lib/matches/constants';
import {
  declareMatchWinnerOrResolveDispute,
  startResultSubmissionTimer,
} from '@/lib/matches/verification';
import {
  resolveOneKillDisputeReport,
  submitWrongModeReport,
} from '@/lib/matches/oneKillReports';

class InMemoryLiveFirestore {
  private collections = new Map<string, Map<string, Record<string, any>>>();

  private ensureCol(name: string) {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  private matchesFilter(data: Record<string, any>, field: string, op: string, value: any) {
    const val = data[field];
    if (op === '==') return val === value;
    if (op === 'in' && Array.isArray(value)) return value.includes(val);
    return false;
  }

  private makeQuery(name: string, filters: Array<{ field: string; op: string; value: any }>, max?: number) {
    return {
      where: (field: string, op: string, value: any) =>
        this.makeQuery(name, [...filters, { field, op, value }], max),
      limit: (n: number) => this.makeQuery(name, filters, n),
      get: async () => {
        const col = this.ensureCol(name);
        let entries = Array.from(col.entries()).filter(([, data]) =>
          filters.every((f) => this.matchesFilter(data, f.field, f.op, f.value))
        );
        if (typeof max === 'number') {
          entries = entries.slice(0, max);
        }
        const docs = entries.map(([id, data]) => ({
          id,
          ref: this.collection(name).doc(id),
          exists: true,
          data: () => ({ ...data }),
        }));
        return {
          docs,
          forEach: (cb: (d: any) => void) => docs.forEach(cb),
        };
      },
    };
  }

  collection(name: string) {
    const col = this.ensureCol(name);
    let seq = col.size + 1;
    const baseQ = this.makeQuery(name, []);
    return {
      where: baseQ.where,
      limit: baseQ.limit,
      get: baseQ.get,
      doc: (id?: string) => {
        const docId = id || `AUTO_${name}_${seq++}_${Math.random().toString(36).slice(2, 6)}`;
        const makeRef = () => ({
          collectionName: name,
          id: docId,
          collection: (sub: string) => this.collection(`${name}/${docId}/${sub}`),
          get: async () => {
            const data = col.get(docId);
            return {
              id: docId,
              ref: makeRef(),
              exists: data !== undefined,
              data: () => (data ? { ...data } : undefined),
            };
          },
          set: async (data: Record<string, any>) => {
            col.set(docId, { ...data });
          },
          delete: async () => {
            col.delete(docId);
          },
        });
        return makeRef();
      },
    };
  }

  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const ops: Array<() => void> = [];
    const tx = {
      get: async (target: any) => target.get(),
      set: (ref: any, data: Record<string, any>, options?: { merge?: boolean }) => {
        ops.push(() => {
          const col = this.ensureCol(ref.collectionName);
          if (options?.merge && col.has(ref.id)) {
            col.set(ref.id, { ...col.get(ref.id), ...data });
          } else {
            col.set(ref.id, { ...data });
          }
        });
      },
      update: (ref: any, updates: Record<string, any>) => {
        ops.push(() => {
          const col = this.ensureCol(ref.collectionName);
          const prev = col.get(ref.id);
          if (!prev) throw new Error(`Missing doc ${ref.collectionName}/${ref.id}`);
          col.set(ref.id, { ...prev, ...updates });
        });
      },
      delete: (ref: any) => {
        ops.push(() => {
          this.ensureCol(ref.collectionName).delete(ref.id);
        });
      },
    };
    const res = await fn(tx);
    for (const op of ops) op();
    return res;
  }

  getAllDocs(name: string): Record<string, any>[] {
    return Array.from(this.ensureCol(name).entries()).map(([id, data]) => ({ id, ...data }));
  }
}

test('01. isEligibleLiveMatch excludes pending, cancelled, settled, disputed, missing-code, and demo/test matches', () => {
  const validMatch = {
    matchId: 'M_REAL1001',
    playerA: 'uid_alpha',
    playerAName: 'AlphaKing',
    playerB: 'uid_beta',
    playerBName: 'BetaQueen',
    entryAmount: 200,
    gameMode: GAME_MODES.CLASSIC,
    status: MATCH_STATUSES.PLAYING,
    roomCode: '12345678',
    settled: false,
    frozen: false,
  };
  assert.equal(isEligibleLiveMatch(validMatch), true);
  assert.equal(isEligibleLiveMatch({ ...validMatch, status: MATCH_STATUSES.ROOM_CODE_SUBMITTED }), true);

  // Disallowed statuses and edge cases
  for (const status of [
    MATCH_STATUSES.WAITING_FOR_PLAYER,
    MATCH_STATUSES.MATCH_READY,
    MATCH_STATUSES.WAITING_FOR_ROOM_CODE,
    MATCH_STATUSES.RESULT_PENDING,
    MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
    MATCH_STATUSES.DISPUTED,
    MATCH_STATUSES.COMPLETED,
    MATCH_STATUSES.SETTLED,
    MATCH_STATUSES.CANCELLED,
    MATCH_STATUSES.ADMIN_RESOLVED,
  ]) {
    assert.equal(
      isEligibleLiveMatch({ ...validMatch, status }),
      false,
      `Expected status ${status} to be excluded`
    );
  }

  assert.equal(isEligibleLiveMatch({ ...validMatch, playerB: null }), false);
  assert.equal(isEligibleLiveMatch({ ...validMatch, playerB: 'MOCK_AI_BOT' }), false);
  assert.equal(isEligibleLiveMatch({ ...validMatch, roomCode: '' }), false);
  assert.equal(isEligibleLiveMatch({ ...validMatch, frozen: true }), false);
  assert.equal(isEligibleLiveMatch({ ...validMatch, settled: true }), false);
  assert.equal(isEligibleLiveMatch({ ...validMatch, isDemo: true }), false);
  assert.equal(isEligibleLiveMatch({ ...validMatch, isTest: true }), false);
  assert.equal(isEligibleLiveMatch({ ...validMatch, matchId: 'DEMO_123' }), false);
  assert.equal(isEligibleLiveMatch({ ...validMatch, temporaryMatchmakingOnly: true }), false);
});

test('02. buildLiveMatchPublicRecord strips room codes & PII and masks phone/email fallback names', () => {
  assert.equal(sanitizePublicPlayerName('9876543210'), 'Player 3210');
  assert.equal(sanitizePublicPlayerName('player@example.com'), 'pl***');
  assert.equal(sanitizePublicPlayerName('RohanGamer'), 'RohanGamer');

  const projected = buildLiveMatchPublicRecord(
    {
      matchId: 'M_PRIVACY01',
      playerA: 'secretUidA',
      playerAName: '9876543210',
      playerB: 'secretUidB',
      playerBName: 'winner@gmail.com',
      entryAmount: 500,
      gameMode: GAME_MODES.ONE_KILL,
      status: MATCH_STATUSES.ROOM_CODE_SUBMITTED,
      roomCode: '99887766',
      proofUrlA: 'https://res.cloudinary.com/secret.png',
      roomCodeSubmittedAt: 1_760_800_000_000,
    },
    undefined,
    1_760_800_005_000
  );

  assert.ok(projected);
  assert.equal(projected.matchId, 'M_PRIVACY01');
  assert.equal(projected.playerAName, 'Player 3210');
  assert.equal(projected.playerBName, 'wi***');
  assert.equal(projected.entryAmount, 500);
  assert.equal(projected.gameMode, GAME_MODES.ONE_KILL);
  assert.equal('roomCode' in projected, false);
  assert.equal('playerA' in projected, false);
  assert.equal('playerB' in projected, false);
  assert.equal('proofUrlA' in projected, false);
});

test('03. normalizeLiveMatchesList rotates newest 10 active matches and deduplicates matchIds', () => {
  const base = 1_760_800_000_000;
  const generated = [];
  for (let i = 1; i <= 12; i++) {
    generated.push({
      matchId: `M_LIVE_${i.toString().padStart(2, '0')}`,
      playerAName: `Alpha${i}`,
      playerBName: `Beta${i}`,
      entryAmount: 100 * i,
      gameMode: i % 2 === 0 ? GAME_MODES.ONE_KILL : GAME_MODES.CLASSIC,
      status: MATCH_STATUSES.PLAYING,
      startedAt: base + i * 1000,
      updatedAt: base + i * 1000,
    });
  }
  // Inject a duplicate of match 12 and a disallowed disputed doc
  generated.push({
    ...generated[11],
    entryAmount: 9999,
    updatedAt: base + 99999,
  });
  generated.push({
    matchId: 'M_DISPUTED_SKIP',
    playerAName: 'X',
    playerBName: 'Y',
    entryAmount: 100,
    gameMode: GAME_MODES.CLASSIC,
    status: MATCH_STATUSES.DISPUTED,
    startedAt: base + 50000,
  });

  const normalized = normalizeLiveMatchesList(generated, MAX_LIVE_MATCHES_DISPLAY);
  assert.equal(normalized.length, 10);
  // Newest match (#12) first, oldest #1 & #2 rotated out -> last item is #03
  assert.equal(normalized[0].matchId, 'M_LIVE_12');
  assert.equal(normalized[0].entryAmount, 9999);
  assert.equal(normalized[9].matchId, 'M_LIVE_03');
  assert.equal(getLiveMatchStatusLabel(MATCH_STATUSES.PLAYING), 'Live Playing');
  assert.equal(getLiveMatchStatusLabel(MATCH_STATUSES.ROOM_CODE_SUBMITTED), 'In Progress');
  assert.ok(formatLiveMatchStartTime(base, base + 90_000).includes('1m ago'));
});

test('04. Real matchmaking -> active play -> evidence/dispute/settlement automatically creates & deletes liveMatches', async () => {
  const db = new InMemoryLiveFirestore();
  const now = 1_760_850_000_000;

  await db.collection('settings').doc('platform').set({
    matchPricing: [{ entry: 100 }],
  });
  await db.collection('users').doc('userA').set({
    uid: 'userA',
    displayName: 'KingPlayerA',
    balance: 1000,
    lockedBalance: 0,
  });
  await db.collection('users').doc('userB').set({
    uid: 'userB',
    displayName: 'QueenPlayerB',
    balance: 1000,
    lockedBalance: 0,
  });
  await db.collection('users').doc('admin1').set({
    uid: 'admin1',
    displayName: 'SuperAdmin',
    role: 'SUPER_ADMIN',
  });

  // Step 1: Create OPEN listing (no opponent yet) -> liveMatches stays EMPTY
  const created = await createPublicGameListing(db as any, {
    userId: 'userA',
    entryFee: 100,
    roomCode: '44556677',
    gameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now,
  });
  assert.equal(db.getAllDocs(LIVE_MATCHES_COLLECTION).length, 0);

  // Step 2: Opponent B joins -> roomCode is valid -> ROOM_CODE_SUBMITTED -> appears in liveMatches!
  const joined = await joinPublicGameListing(db as any, {
    gameId: created.gameId,
    joinerId: 'userB',
    expectedGameMode: GAME_MODES.ONE_KILL,
    roomCodeWarningConfirmed: true,
    now: now + 5000,
  });
  const liveDocsAfterJoin = db.getAllDocs(LIVE_MATCHES_COLLECTION);
  assert.equal(liveDocsAfterJoin.length, 1);
  assert.equal(liveDocsAfterJoin[0].matchId, joined.matchId);
  assert.equal(liveDocsAfterJoin[0].playerAName, 'KingPlayerA');
  assert.equal(liveDocsAfterJoin[0].playerBName, 'QueenPlayerB');
  assert.equal(liveDocsAfterJoin[0].gameMode, GAME_MODES.ONE_KILL);
  assert.equal('roomCode' in liveDocsAfterJoin[0], false);

  // Step 3: Wrong mode report freezes match as DISPUTED -> removed from liveMatches immediately!
  const report = await submitWrongModeReport(db as any, {
    matchId: joined.matchId,
    reporterId: 'userB',
    description: 'Opponent shared Classic room code in 1 Kill match.',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/v1/report.png',
    now: now + 15_000,
  });
  assert.equal(db.getAllDocs(LIVE_MATCHES_COLLECTION).length, 0);

  // Step 4: Admin rejects report -> match unfreezes back to ROOM_CODE_SUBMITTED -> restored to liveMatches!
  await resolveOneKillDisputeReport(db as any, {
    reportId: report.report.reportId,
    adminId: 'admin1',
    decision: 'REJECTED',
    adminNotes: 'Code matches 1 Kill mode cleanly.',
    now: now + 20_000,
  });
  assert.equal(db.getAllDocs(LIVE_MATCHES_COLLECTION).length, 1);

  // Step 5: Match moves to completion / evidence submission -> removed from liveMatches!
  await startResultSubmissionTimer(db as any, {
    matchId: joined.matchId,
    callerId: 'userA',
    expectedGameMode: GAME_MODES.ONE_KILL,
    now: now + 60_000,
  });
  assert.equal(db.getAllDocs(LIVE_MATCHES_COLLECTION).length, 0);

  // Step 6: Settling a match also keeps liveMatches clear
  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: joined.matchId,
    adminId: 'admin1',
    action: 'PLAYER_A_WIN',
    reason: 'Winner verified cleanly.',
    now: now + 120_000,
  });
  assert.equal(db.getAllDocs(LIVE_MATCHES_COLLECTION).length, 0);
});

test('05. syncActiveLiveMatches backfills active matches and purges stale entries without leaking roomCode', async () => {
  const db = new InMemoryLiveFirestore();
  const now = 1_760_900_000_000;

  await db.collection('matches').doc('M_PLAYING_OK').set({
    matchId: 'M_PLAYING_OK',
    playerA: 'u1',
    playerAName: 'Arjun',
    playerB: 'u2',
    playerBName: 'Kabir',
    entryAmount: 250,
    gameMode: GAME_MODES.CLASSIC,
    status: MATCH_STATUSES.PLAYING,
    roomCode: '11223344',
    playingStartedAt: now - 10_000,
  });
  await db.collection(LIVE_MATCHES_COLLECTION).doc('M_STALE_OLD').set({
    matchId: 'M_STALE_OLD',
    playerAName: 'Old1',
    playerBName: 'Old2',
    entryAmount: 100,
    gameMode: GAME_MODES.CLASSIC,
    status: MATCH_STATUSES.PLAYING,
    startedAt: now - 50_000,
  });

  const syncRes = await syncActiveLiveMatches(db as any, now);
  assert.equal(syncRes.syncedCount, 1);
  assert.equal(syncRes.removedCount, 1);

  const liveDocs = db.getAllDocs(LIVE_MATCHES_COLLECTION);
  assert.equal(liveDocs.length, 1);
  assert.equal(liveDocs[0].matchId, 'M_PLAYING_OK');
  assert.equal('roomCode' in liveDocs[0], false);

  // Room-code timeout cancellation also clears liveMatches via syncLiveMatchInTx
  await db.runTransaction(async (tx: any) => {
    syncLiveMatchInTx(tx, db as any, { matchId: 'M_PLAYING_OK', matchData: null, now });
  });
  assert.equal(db.getAllDocs(LIVE_MATCHES_COLLECTION).length, 0);

  // Create without pre-entered room code -> opponent joins (WAITING_FOR_ROOM_CODE) -> timeout expires cleanly
  await db.collection('users').doc('u3').set({ uid: 'u3', displayName: 'Creator3', balance: 500, lockedBalance: 0 });
  await db.collection('users').doc('u4').set({ uid: 'u4', displayName: 'Joiner4', balance: 500, lockedBalance: 0 });
  const waitingListing = await createPublicGameListing(db as any, {
    userId: 'u3',
    entryFee: 100,
    gameMode: GAME_MODES.CLASSIC,
    now,
  });
  const pairedNoCode = await joinPublicGameListing(db as any, {
    gameId: waitingListing.gameId,
    joinerId: 'u4',
    expectedGameMode: GAME_MODES.CLASSIC,
    now: now + 1000,
  });
  assert.equal(db.getAllDocs(LIVE_MATCHES_COLLECTION).length, 0);
  await expireRoomCodeTimeoutMatch(db as any, {
    matchId: pairedNoCode.matchId,
    callerId: 'u3',
    expectedGameMode: GAME_MODES.CLASSIC,
    now: now + 5 * 60 * 1000,
  });
  assert.equal(db.getAllDocs(LIVE_MATCHES_COLLECTION).length, 0);
});

test('06. Security: firestore.rules allows authenticated reads on liveMatches while locking client writes and full matches', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesContent = fs.readFileSync(rulesPath, 'utf8');

  assert.match(rulesContent, /match\s+\/liveMatches\/\{matchId\}/);
  const liveBlockMatch = rulesContent.match(/match\s+\/liveMatches\/\{matchId\}\s*\{([\s\S]*?)\}/);
  assert.ok(liveBlockMatch, 'Missing liveMatches rule block in firestore.rules');
  const liveBlock = liveBlockMatch[1];
  assert.match(liveBlock, /allow\s+get:\s*if\s+isAuthenticated\(\);/);
  assert.match(liveBlock, /allow\s+list:\s*if\s+isAuthenticated\(\);/);
  assert.match(liveBlock, /allow\s+create,\s*update,\s*delete:\s*if\s+false;/);

  // Full matches/{matchId} must remain restricted to participants or admins/reviewers (roomCode privacy preserved)
  const matchesBlockMatch = rulesContent.match(/match\s+\/matches\/\{matchId\}\s*\{([\s\S]*?)\}/);
  assert.ok(matchesBlockMatch, 'Missing matches rule block in firestore.rules');
  const matchesBlock = matchesBlockMatch[1];
  assert.match(matchesBlock, /resource\.data\.playerA\s*==\s*request\.auth\.uid/);
  assert.match(matchesBlock, /resource\.data\.playerB\s*==\s*request\.auth\.uid/);
});
