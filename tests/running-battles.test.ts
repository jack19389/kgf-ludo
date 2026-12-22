import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiveMatchProjection,
  buildRunningBattleSummaries,
  isEligibleLiveProjection,
  isEligibleRunningBattle,
  LIVE_MATCHES_COLLECTION,
  MAX_RUNNING_BATTLES,
  mergeAndCapRunningBattles,
  resolveRunningBattleBadgeStatus,
  syncLiveMatchInTransaction,
} from '@/lib/matches/runningBattles';
import { GAME_MODES, MATCH_STATUSES } from '@/lib/matches/constants';

test('resolveRunningBattleBadgeStatus maps statuses to LIVE, PENDING, and CONFLICT cleanly', () => {
  assert.equal(resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.PLAYING }), 'LIVE');
  assert.equal(resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.ROOM_CODE_SUBMITTED }), 'LIVE');

  assert.equal(resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.WAITING_FOR_ROOM_CODE }), 'PENDING');
  assert.equal(resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.MATCH_READY }), 'PENDING');
  assert.equal(resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.RESULT_PENDING }), 'PENDING');
  assert.equal(resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN }), 'PENDING');

  assert.equal(resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.DISPUTED }), 'CONFLICT');
  assert.equal(resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.ADMIN_REVIEW }), 'CONFLICT');
  assert.equal(resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.NO_EVIDENCE }), 'CONFLICT');
  assert.equal(
    resolveRunningBattleBadgeStatus({ status: MATCH_STATUSES.PLAYING, frozen: true }),
    'CONFLICT'
  );
});

test('isEligibleRunningBattle isolates game modes and rejects settled/cancelled/ambiguous/single-player matches', () => {
  assert.equal(
    isEligibleRunningBattle(
      {
        id: 'm1',
        playerA: 'u1',
        playerB: 'u2',
        status: MATCH_STATUSES.PLAYING,
        gameMode: GAME_MODES.CLASSIC,
      },
      GAME_MODES.CLASSIC
    ),
    true
  );

  // Strict game mode separation
  assert.equal(
    isEligibleRunningBattle(
      {
        id: 'm2',
        playerA: 'u1',
        playerB: 'u2',
        status: MATCH_STATUSES.PLAYING,
        gameMode: GAME_MODES.ONE_KILL,
      },
      GAME_MODES.CLASSIC
    ),
    false
  );

  // Ambiguous / needs review excluded
  assert.equal(
    isEligibleRunningBattle(
      {
        id: 'm3',
        playerA: 'u1',
        playerB: 'u2',
        status: MATCH_STATUSES.PLAYING,
        gameModeNeedsAdminReview: true,
      },
      GAME_MODES.CLASSIC
    ),
    false
  );

  // Finalized, settled, cancelled, temporary, or single-player excluded
  for (const bad of [
    { playerA: 'u1', playerB: 'u2', status: MATCH_STATUSES.SETTLED, gameMode: GAME_MODES.CLASSIC },
    { playerA: 'u1', playerB: 'u2', status: MATCH_STATUSES.CANCELLED, gameMode: GAME_MODES.CLASSIC },
    { playerA: 'u1', playerB: 'u2', status: MATCH_STATUSES.PLAYING, settled: true, gameMode: GAME_MODES.CLASSIC },
    { playerA: 'u1', playerB: 'u2', status: MATCH_STATUSES.PLAYING, temporaryMatchmakingOnly: true, gameMode: GAME_MODES.CLASSIC },
    { playerA: 'u1', playerB: null, status: MATCH_STATUSES.WAITING_FOR_PLAYER, gameMode: GAME_MODES.CLASSIC },
  ]) {
    assert.equal(isEligibleRunningBattle(bad, GAME_MODES.CLASSIC), false);
  }
});

test('buildRunningBattleSummaries caps output to maximum 10 real matches, sorts newest first, and strips secrets', () => {
  const manyMatches = Array.from({ length: 15 }, (_, idx) => ({
    id: `M_${idx + 1}`,
    matchId: `M_${idx + 1}`,
    playerA: `uA_${idx + 1}`,
    playerB: `uB_${idx + 1}`,
    playerAName: `Alpha ${idx + 1}`,
    playerBName: `Beta ${idx + 1}`,
    entryAmount: 500,
    roomCode: '12345678',
    status: idx % 3 === 0 ? MATCH_STATUSES.DISPUTED : idx % 2 === 0 ? MATCH_STATUSES.PLAYING : MATCH_STATUSES.WAITING_FOR_ROOM_CODE,
    gameMode: GAME_MODES.CLASSIC,
    createdAt: 1_760_000_000_000 + idx * 1000,
  }));

  const summaries = buildRunningBattleSummaries(manyMatches, {
    gameMode: GAME_MODES.CLASSIC,
    userProfiles: {
      uA_15: {
        displayName: 'Aktari',
        photoURL: 'https://res.cloudinary.com/demo/image/upload/a.png',
      },
      uB_15: {
        displayName: 'TEJPAL YADAV',
        photoURL: 'javascript:alert(1)',
      },
    },
  });

  assert.equal(MAX_RUNNING_BATTLES, 10);
  assert.equal(summaries.length, 10);
  assert.equal(summaries[0].id, 'M_15');
  assert.equal(summaries[0].playerAName, 'Aktari');
  assert.equal(summaries[0].playerBName, 'TEJPAL YADAV');
  assert.equal(summaries[0].playerAAvatar, 'https://res.cloudinary.com/demo/image/upload/a.png');
  assert.equal(summaries[0].playerBAvatar, null);
  assert.equal(summaries[0].winnerPrize, 900); // default 10% platform fee on ₹500 + ₹500
  assert.equal('roomCode' in (summaries[0] as any), false);
});

test('mergeAndCapRunningBattles enforces independent 10-match caps per mode and removes finalized exclusions', () => {
  const classicPool = Array.from({ length: 14 }, (_, i) => ({
    id: `CL_${i + 1}`,
    matchId: `CL_${i + 1}`,
    playerA: `uA_${i}`,
    playerB: `uB_${i}`,
    playerAName: `Classic A${i + 1}`,
    playerBName: `Classic B${i + 1}`,
    entryAmount: 200,
    winnerPrize: 360,
    status: MATCH_STATUSES.PLAYING,
    gameMode: GAME_MODES.CLASSIC,
    createdAt: 1_760_000_000_000 + i * 1000,
    updatedAt: 1_760_000_100_000 + i * 2000,
  }));

  const oneKillPool = Array.from({ length: 13 }, (_, i) => ({
    id: `OK_${i + 1}`,
    matchId: `OK_${i + 1}`,
    playerA: `kA_${i}`,
    playerB: `kB_${i}`,
    playerAName: `Kill A${i + 1}`,
    playerBName: `Kill B${i + 1}`,
    entryAmount: 500,
    winnerPrize: 900,
    status: MATCH_STATUSES.WAITING_FOR_ROOM_CODE,
    gameMode: GAME_MODES.ONE_KILL,
    createdAt: 1_760_000_000_000 + i * 1000,
    updatedAt: 1_760_000_200_000 + i * 2000,
  }));

  const combined = [...classicPool, ...oneKillPool];

  const classicMerged = mergeAndCapRunningBattles(combined, [], {
    gameMode: GAME_MODES.CLASSIC,
    excludeIds: new Set(['CL_14']),
    limit: MAX_RUNNING_BATTLES,
  });

  const oneKillMerged = mergeAndCapRunningBattles(combined, [], {
    gameMode: GAME_MODES.ONE_KILL,
    limit: MAX_RUNNING_BATTLES,
  });

  assert.equal(classicMerged.length, 10);
  assert.equal(oneKillMerged.length, 10);
  assert.equal(classicMerged.every((m) => m.gameMode === GAME_MODES.CLASSIC), true);
  assert.equal(oneKillMerged.every((m) => m.gameMode === GAME_MODES.ONE_KILL), true);
  // CL_14 was excluded because it finalized/cancelled; newest remaining is CL_13
  assert.equal(classicMerged[0].id, 'CL_13');
  assert.equal(oneKillMerged[0].id, 'OK_13');
});

test('buildLiveMatchProjection & syncLiveMatchInTransaction strip PII and remove finalized live docs', () => {
  const projection = buildLiveMatchProjection('M_TEST_1', {
    matchId: 'M_TEST_1',
    gameMode: GAME_MODES.ONE_KILL,
    playerA: 'uid_secret_A',
    playerB: 'uid_secret_B',
    playerAName: 'Player One',
    playerBName: 'Player Two',
    playerAAvatar: 'https://res.cloudinary.com/demo/image/upload/p1.png',
    playerBAvatar: 'http://insecure.example.com/p2.png',
    roomCode: '99887766',
    entryAmount: 100,
    winnerPrize: 180,
    status: MATCH_STATUSES.PLAYING,
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_050_000,
  });

  assert.ok(projection);
  assert.equal(projection.id, 'M_TEST_1');
  assert.equal(projection.badgeStatus, 'LIVE');
  assert.equal(projection.playerAAvatar, 'https://res.cloudinary.com/demo/image/upload/p1.png');
  assert.equal(projection.playerBAvatar, null);
  assert.equal('roomCode' in (projection as any), false);
  assert.equal('playerA' in (projection as any), false);
  assert.equal('playerB' in (projection as any), false);
  assert.equal(isEligibleLiveProjection(projection, GAME_MODES.ONE_KILL), true);
  assert.equal(isEligibleLiveProjection(projection, GAME_MODES.CLASSIC), false);

  const written = new Map<string, any>();
  const mockDb = {
    collection: (name: string) => ({
      doc: (id: string) => ({ path: `${name}/${id}` }),
    }),
  };
  const mockTx = {
    set: (ref: { path: string }, data: any) => {
      written.set(ref.path, data);
    },
    delete: (ref: { path: string }) => {
      written.delete(ref.path);
    },
  };

  syncLiveMatchInTransaction(mockDb, mockTx, 'M_TEST_1', {
    matchId: 'M_TEST_1',
    gameMode: GAME_MODES.CLASSIC,
    playerA: 'u1',
    playerB: 'u2',
    playerAName: 'A',
    playerBName: 'B',
    entryAmount: 100,
    status: MATCH_STATUSES.PLAYING,
    createdAt: 1_760_000_000_000,
  });
  assert.equal(written.has(`${LIVE_MATCHES_COLLECTION}/M_TEST_1`), true);

  syncLiveMatchInTransaction(mockDb, mockTx, 'M_TEST_1', {
    matchId: 'M_TEST_1',
    gameMode: GAME_MODES.CLASSIC,
    playerA: 'u1',
    playerB: 'u2',
    status: MATCH_STATUSES.SETTLED,
    settled: true,
  });
  assert.equal(written.has(`${LIVE_MATCHES_COLLECTION}/M_TEST_1`), false);
});
