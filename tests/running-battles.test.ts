import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRunningBattleSummaries,
  isEligibleRunningBattle,
  MAX_RUNNING_BATTLES,
  resolveRunningBattleBadgeStatus,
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
