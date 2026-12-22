import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyRequestUser } from '@/lib/auth/server';
import { GAME_MODES, isValidGameMode } from '@/lib/matches/constants';
import {
  buildRunningBattleSummaries,
  isEligibleRunningBattle,
  LIVE_MATCHES_COLLECTION,
  MAX_RUNNING_BATTLES,
  mergeAndCapRunningBattles,
  PlayerAvatarProfile,
} from '@/lib/matches/runningBattles';

export const dynamic = 'force-dynamic';

async function fetchModeMatchesWithFallback(gameMode: string) {
  try {
    return await adminDb
      .collection('matches')
      .where('gameMode', '==', gameMode)
      .orderBy('createdAt', 'desc')
      .limit(40)
      .get();
  } catch (err: any) {
    const isMissingIndex =
      err?.code === 9 ||
      String(err?.details || err?.message || '').toLowerCase().includes('requires an index');
    if (!isMissingIndex) throw err;
    // Fallback to automatic single-field createdAt index when composite index is not yet deployed
    return await adminDb
      .collection('matches')
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get();
  }
}

export async function GET(req: NextRequest) {
  try {
    await verifyRequestUser(req);

    const { searchParams } = new URL(req.url);
    const rawMode = searchParams.get('gameMode');
    const gameMode = isValidGameMode(rawMode) ? rawMode : GAME_MODES.CLASSIC;

    const [matchesSnap, liveSnap, settingsDoc] = await Promise.all([
      fetchModeMatchesWithFallback(gameMode),
      adminDb
        .collection(LIVE_MATCHES_COLLECTION)
        .where('gameMode', '==', gameMode)
        .limit(40)
        .get(),
      adminDb.collection('settings').doc('platform').get(),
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
          .slice(0, 20)
          .flatMap((m) => [m.playerA, m.playerB])
          .filter((uid): uid is string => typeof uid === 'string' && uid.length > 0)
      )
    );

    const userProfiles: Record<string, PlayerAvatarProfile> = {};
    if (playerIds.length > 0) {
      const userRefs = playerIds.map((uid) => adminDb.collection('users').doc(uid));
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

    const platformData = settingsDoc.exists ? settingsDoc.data() : undefined;
    const feeConfig = platformData?.feeConfig;

    const primarySummaries = buildRunningBattleSummaries(eligibleFromMatches, {
      gameMode,
      userProfiles,
      feeConfig,
      limit: MAX_RUNNING_BATTLES,
    });

    const battles = mergeAndCapRunningBattles(primarySummaries, liveProjections, {
      gameMode,
      excludeIds: ineligibleIds,
      feeConfig,
      limit: MAX_RUNNING_BATTLES,
    });

    return NextResponse.json(
      {
        success: true,
        gameMode,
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
