import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiveMatchProjection,
  buildRunningBattleSummaries,
  createDefaultRunningBattlesModeConfig,
  DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS,
  getRunningBattleSetWindow,
  isEligibleLiveProjection,
  isEligibleRunningBattle,
  LIVE_MATCHES_COLLECTION,
  MAX_RUNNING_BATTLES,
  mergeAndCapRunningBattles,
  resolveRunningBattleBadgeStatus,
  RUNNING_BATTLES_CARDS_DEFAULT,
  RUNNING_BATTLES_INTERVAL_DEFAULT,
  RUNNING_BATTLES_POOL_DEFAULT,
  RUNNING_BATTLES_SIM_DEFAULT,
  sanitizeRunningBattlesPublicSettings,
  shuffleRunningBattlePool,
  syncLiveMatchInTransaction,
  validateRunningBattlesModeConfigInput,
} from '@/lib/matches/runningBattles';
import {
  generateSimulatedRunningBattles,
  SIMULATED_ENTRY_AMOUNTS,
} from '@/lib/matches/simulatedBattles';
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

test('Running Battles defaults, independent mode validation, and public settings sanitization', () => {
  assert.equal(RUNNING_BATTLES_POOL_DEFAULT, 100);
  assert.equal(RUNNING_BATTLES_CARDS_DEFAULT, 10);
  assert.equal(RUNNING_BATTLES_INTERVAL_DEFAULT, 5);
  assert.equal(RUNNING_BATTLES_SIM_DEFAULT, 30);

  const def = createDefaultRunningBattlesModeConfig();
  assert.equal(def.autoRotateEnabled, true);
  assert.equal(def.shuffleEnabled, true);
  assert.equal(def.maxPoolSize, 100);
  assert.equal(def.cardsPerSet, 10);
  assert.equal(def.rotationIntervalSeconds, 5);
  assert.equal(def.simulatedFallbackEnabled, true);
  assert.equal(def.maxSimulatedCards, 30);

  // Rejects invalid bounds & cardsPerSet > maxPoolSize
  assert.equal(validateRunningBattlesModeConfigInput({ maxPoolSize: 5 }).valid, false);
  assert.equal(validateRunningBattlesModeConfigInput({ maxPoolSize: 250 }).valid, false);
  assert.equal(validateRunningBattlesModeConfigInput({ cardsPerSet: 0 }).valid, false);
  assert.equal(validateRunningBattlesModeConfigInput({ cardsPerSet: 30 }).valid, false);
  assert.equal(
    validateRunningBattlesModeConfigInput({ maxPoolSize: 10, cardsPerSet: 15 }).valid,
    false
  );
  assert.equal(validateRunningBattlesModeConfigInput({ rotationIntervalSeconds: 2 }).valid, false);
  assert.equal(validateRunningBattlesModeConfigInput({ rotationIntervalSeconds: 301 }).valid, false);
  assert.equal(validateRunningBattlesModeConfigInput({ maxSimulatedCards: 0 }).valid, false);
  assert.equal(validateRunningBattlesModeConfigInput({ maxSimulatedCards: 61 }).valid, false);

  // Custom interval + valid independent mode configuration succeeds
  const custom = validateRunningBattlesModeConfigInput({
    autoRotateEnabled: false,
    shuffleEnabled: false,
    maxPoolSize: 150,
    cardsPerSet: 8,
    rotationIntervalSeconds: 45,
    simulatedFallbackEnabled: false,
    maxSimulatedCards: 18,
  });
  assert.equal(custom.valid, true);
  if (custom.valid) {
    assert.equal(custom.config.autoRotateEnabled, false);
    assert.equal(custom.config.shuffleEnabled, false);
    assert.equal(custom.config.maxPoolSize, 150);
    assert.equal(custom.config.cardsPerSet, 8);
    assert.equal(custom.config.rotationIntervalSeconds, 45);
    assert.equal(custom.config.simulatedFallbackEnabled, false);
    assert.equal(custom.config.maxSimulatedCards, 18);
  }

  // Sanitizer keeps Classic and One Kill independent and strips bad values
  const sanitized = sanitizeRunningBattlesPublicSettings({
    modes: {
      CLASSIC: { maxPoolSize: 120, cardsPerSet: 10, rotationIntervalSeconds: 20, autoRotateEnabled: true, shuffleEnabled: false, simulatedFallbackEnabled: true, maxSimulatedCards: 25 },
      ONE_KILL: { maxPoolSize: 50, cardsPerSet: 5, rotationIntervalSeconds: 10, autoRotateEnabled: false, shuffleEnabled: true, simulatedFallbackEnabled: false, maxSimulatedCards: 12 },
    },
  });
  assert.equal(sanitized.modes.CLASSIC.maxPoolSize, 120);
  assert.equal(sanitized.modes.CLASSIC.rotationIntervalSeconds, 20);
  assert.equal(sanitized.modes.CLASSIC.shuffleEnabled, false);
  assert.equal(sanitized.modes.CLASSIC.simulatedFallbackEnabled, true);
  assert.equal(sanitized.modes.CLASSIC.maxSimulatedCards, 25);
  assert.equal(sanitized.modes.ONE_KILL.maxPoolSize, 50);
  assert.equal(sanitized.modes.ONE_KILL.cardsPerSet, 5);
  assert.equal(sanitized.modes.ONE_KILL.autoRotateEnabled, false);
  assert.equal(sanitized.modes.ONE_KILL.simulatedFallbackEnabled, false);
  assert.equal(sanitized.modes.ONE_KILL.maxSimulatedCards, 12);
  assert.equal(DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS.modes.CLASSIC.maxPoolSize, 100);
});

test('Rotation set windowing handles 0, <10, 100-match pools, and shuffle avoids immediate repeats', () => {
  // Empty pool
  const emptyWin = getRunningBattleSetWindow([], 0, 10);
  assert.equal(emptyWin.totalSets, 1);
  assert.equal(emptyWin.visibleBattles.length, 0);

  // Pool of 6 matches (< 10)
  const smallPool = buildRunningBattleSummaries(
    Array.from({ length: 6 }, (_, i) => ({
      id: `S_${i + 1}`,
      playerA: `a_${i}`,
      playerB: `b_${i}`,
      status: MATCH_STATUSES.PLAYING,
      gameMode: GAME_MODES.CLASSIC,
      createdAt: 1000 + i,
    })),
    { gameMode: GAME_MODES.CLASSIC, limit: 100 }
  );
  const smallWin = getRunningBattleSetWindow(smallPool, 0, 10);
  assert.equal(smallWin.totalSets, 1);
  assert.equal(smallWin.visibleBattles.length, 6);

  // Large 100-match pool rotates cleanly in sets of 10
  const hundredPool = buildRunningBattleSummaries(
    Array.from({ length: 100 }, (_, i) => ({
      id: `H_${i + 1}`,
      playerA: `a_${i}`,
      playerB: `b_${i}`,
      status: i === 0 ? 'EXPIRED' : MATCH_STATUSES.PLAYING,
      gameMode: GAME_MODES.ONE_KILL,
      createdAt: 10_000 + i,
    })),
    { gameMode: GAME_MODES.ONE_KILL, limit: 100 }
  );
  // 1 match was EXPIRED -> 99 eligible
  assert.equal(hundredPool.length, 99);
  const set1 = getRunningBattleSetWindow(hundredPool, 0, 10);
  const set10 = getRunningBattleSetWindow(hundredPool, 9, 10);
  assert.equal(set1.totalSets, 10);
  assert.equal(set1.visibleBattles.length, 10);
  assert.equal(set10.visibleBattles.length, 9);

  // Shuffle with deterministic RNG returning 0.99 (identity permutation) still swaps so first set does not immediately repeat
  const pool20 = hundredPool.slice(0, 20);
  const prevIds = pool20.slice(0, 10).map((b) => b.id);
  const reshuffled = shuffleRunningBattlePool(pool20, {
    cardsPerSet: 10,
    prevVisibleIds: prevIds,
    randomFn: () => 0.9999,
  });
  const nextIds = reshuffled.slice(0, 10).map((b) => b.id);
  assert.notDeepEqual(nextIds, prevIds);
});

test('Simulated Running Battles generator produces distinct mode pools, no duplicate players, and exact fee prizes', () => {
  const classicSim = generateSimulatedRunningBattles({
    gameMode: GAME_MODES.CLASSIC,
    count: 30,
    seed: 1,
  });
  const oneKillSim = generateSimulatedRunningBattles({
    gameMode: GAME_MODES.ONE_KILL,
    count: 30,
    seed: 1,
  });

  assert.equal(classicSim.length, 30);
  assert.equal(oneKillSim.length, 30);

  const classicNames = new Set<string>();
  for (const card of classicSim) {
    assert.equal(card.isSimulated, true);
    assert.equal(card.gameMode, GAME_MODES.CLASSIC);
    assert.ok(card.id.startsWith('SIM_CLASSIC_'));
    assert.notEqual(card.playerAName, card.playerBName);
    assert.ok((SIMULATED_ENTRY_AMOUNTS as readonly number[]).includes(card.entryAmount));
    assert.ok(card.playerAAvatar?.startsWith('data:image/svg+xml'));
    assert.ok(card.playerBAvatar?.startsWith('data:image/svg+xml'));
    if (card.entryAmount === 100) assert.equal(card.winnerPrize, 180);
    if (card.entryAmount === 1000) assert.equal(card.winnerPrize, 1880);
    classicNames.add(card.playerAName);
    classicNames.add(card.playerBName);
  }

  for (const card of oneKillSim) {
    assert.equal(card.isSimulated, true);
    assert.equal(card.gameMode, GAME_MODES.ONE_KILL);
    assert.ok(card.id.startsWith('SIM_ONE_KILL_'));
    assert.notEqual(card.playerAName, card.playerBName);
    assert.equal(classicNames.has(card.playerAName), false);
    assert.equal(classicNames.has(card.playerBName), false);
  }

  // Simulated fallback switch preserves 3 rotating sets when pool has 30 items and 10 per set
  const win0 = getRunningBattleSetWindow(classicSim, 0, 10);
  const win1 = getRunningBattleSetWindow(classicSim, 1, 10);
  assert.equal(win0.totalSets, 3);
  assert.equal(win0.visibleBattles.length, 10);
  assert.equal(win1.visibleBattles.length, 10);
  assert.notDeepEqual(
    win0.visibleBattles.map((b) => b.id),
    win1.visibleBattles.map((b) => b.id)
  );
});
