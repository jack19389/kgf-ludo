import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyRequestUser } from '@/lib/auth/server';
import { GAME_MODES, isValidGameMode } from '@/lib/matches/constants';
import {
  buildRunningBattleSummaries,
  isEligibleRunningBattle,
  LIVE_MATCHES_COLLECTION,
  mergeAndCapRunningBattles,
  PlayerAvatarProfile,
  RUNNING_BATTLES_POOL_MAX,
  RUNNING_BATTLES_SETTINGS_COLLECTION,
  RUNNING_BATTLES_SETTINGS_DOC_ID,
  sanitizeRunningBattlesPublicSettings,
} from '@/lib/matches/runningBattles';

export const dynamic = 'force-dynamic';

function isMissingIndexError(err: any): boolean {
  return (
    err?.code === 9 ||
    String(err?.details || err?.message || '')
      .toLowerCase()
      .includes('requires an index')
  );
}

async function fetchModeMatchesWithFallback(gameMode: string, fetchLimit: number) {
  const safeLimit = Math.max(10, Math.min(fetchLimit, RUNNING_BATTLES_POOL_MAX * 2));
  try {
    return await adminDb
      .collection('matches')
      .where('gameMode', '==', gameMode)
      .orderBy('createdAt', 'desc')
      .limit(safeLimit)
      .get();
  } catch (err: any) {
    if (!isMissingIndexError(err)) throw err;
    return await adminDb
      .collection('matches')
      .orderBy('createdAt', 'desc')
      .limit(safeLimit)
      .get();
  }
}

async function fetchLiveProjectionsWithFallback(gameMode: string, fetchLimit: number) {
  const safeLimit = Math.max(10, Math.min(fetchLimit, RUNNING_BATTLES_POOL_MAX));
  try {
    return await adminDb
      .collection(LIVE_MATCHES_COLLECTION)
      .where('gameMode', '==', gameMode)
      .orderBy('updatedAt', 'desc')
      .limit(safeLimit)
      .get();
  } catch (err: any) {
    if (!isMissingIndexError(err)) throw err;
    return await adminDb
      .collection(LIVE_MATCHES_COLLECTION)
      .where('gameMode', '==', gameMode)
      .limit(safeLimit)
      .get();
  }
}

export async function GET(req: NextRequest) {
  try {
    await verifyRequestUser(req);

    const { searchParams } = new URL(req.url);
    const rawMode = searchParams.get('gameMode');
    const gameMode = isValidGameMode(rawMode) ? rawMode : GAME_MODES.CLASSIC;

    const [runningSettingsDoc, platformDoc] = await Promise.all([
      adminDb
        .collection(RUNNING_BATTLES_SETTINGS_COLLECTION)
        .doc(RUNNING_BATTLES_SETTINGS_DOC_ID)
        .get(),
      adminDb.collection('settings').doc('platform').get(),
    ]);

    const publicSettings = sanitizeRunningBattlesPublicSettings(
      runningSettingsDoc.exists ? runningSettingsDoc.data() : null
    );
    const modeConfig = publicSettings.modes[gameMode];

    const requestedPoolParam = searchParams.get('poolLimit');
    const parsedRequestedPool = requestedPoolParam ? Number(requestedPoolParam) : NaN;
    const effectivePoolLimit =
      Number.isInteger(parsedRequestedPool) && parsedRequestedPool >= 1
        ? Math.min(parsedRequestedPool, modeConfig.maxPoolSize)
        : modeConfig.maxPoolSize;

    const [matchesSnap, liveSnap] = await Promise.all([
      fetchModeMatchesWithFallback(gameMode, Math.max(40, effectivePoolLimit)),
      fetchLiveProjectionsWithFallback(gameMode, effectivePoolLimit),
    ]);

    const rawMatches: Array<Record<string, any>> = [];
    const ineligibleIds = new Set<string>();
    matchesSnap.forEach((docSnap) => {
      const data = { id: docSnap.id, ...docSnap.data() };
      rawMatches.push(data);
      if (!isEligibleRunningBattle(data, gameMode)) {
        ineligibleIds.add(docSnap.id);
      }
    });

    const liveProjections: Array<Record<string, any>> = [];
    liveSnap.forEach((docSnap) => {
      if (!ineligibleIds.has(docSnap.id)) {
        liveProjections.push({ id: docSnap.id, ...docSnap.data() });
      }
    });

    const eligibleFromMatches = rawMatches.filter((m) =>
      isEligibleRunningBattle(m, gameMode)
    );

    const playerIds = Array.from(
      new Set(
        eligibleFromMatches
          .slice(0, effectivePoolLimit)
          .flatMap((m) => [m.playerA, m.playerB])
          .filter((uid): uid is string => typeof uid === 'string' && uid.length > 0)
      )
    );

    const userProfiles: Record<string, PlayerAvatarProfile> = {};
    for (let i = 0; i < playerIds.length; i += 100) {
      const chunk = playerIds.slice(i, i + 100);
      const userRefs = chunk.map((uid) => adminDb.collection('users').doc(uid));
      const userDocs = await adminDb.getAll(...userRefs);
      userDocs.forEach((docSnap) => {
        if (!docSnap.exists) return;
        const data = docSnap.data()!;
        userProfiles[docSnap.id] = {
          displayName: data.displayName || null,
          photoURL: data.photoURL || null,
          avatarUrl: data.avatarUrl || null,
        };
      });
    }

    const platformData = platformDoc.exists ? platformDoc.data() : undefined;
    const feeConfig = platformData?.feeConfig;

    const primarySummaries = buildRunningBattleSummaries(eligibleFromMatches, {
      gameMode,
      userProfiles,
      feeConfig,
      limit: effectivePoolLimit,
    });

    const battles = mergeAndCapRunningBattles(primarySummaries, liveProjections, {
      gameMode,
      excludeIds: ineligibleIds,
      feeConfig,
      limit: effectivePoolLimit,
    });

    return NextResponse.json(
      {
        success: true,
        gameMode,
        config: modeConfig,
        feeConfig: feeConfig || null,
        totalEligible: battles.length,
        battles,
      },
      {
        headers: {
          'Cache-Control': 'private, no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (error: any) {
    console.error('[Battles] Running battles fetch error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: 'Failed to load running battles' },
      { status: 500 }
    );
  }
}
