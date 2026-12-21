import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyRequestUser } from '@/lib/auth/server';
import { GAME_MODES, isValidGameMode } from '@/lib/matches/constants';
import {
  buildRunningBattleSummaries,
  isEligibleRunningBattle,
  MAX_RUNNING_BATTLES,
  PlayerAvatarProfile,
} from '@/lib/matches/runningBattles';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await verifyRequestUser(req);

    const { searchParams } = new URL(req.url);
    const rawMode = searchParams.get('gameMode');
    const gameMode = isValidGameMode(rawMode) ? rawMode : GAME_MODES.CLASSIC;

    const [matchesSnap, settingsDoc] = await Promise.all([
      adminDb
        .collection('matches')
        .orderBy('createdAt', 'desc')
        .limit(120)
        .get(),
      adminDb.collection('settings').doc('platform').get(),
    ]);

    const rawMatches: Array<Record<string, any>> = [];
    matchesSnap.forEach((docSnap) => {
      rawMatches.push({ id: docSnap.id, ...docSnap.data() });
    });

    const eligibleSlice = rawMatches
      .filter((m) => isEligibleRunningBattle(m, gameMode))
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
      .slice(0, MAX_RUNNING_BATTLES);

    const playerIds = Array.from(
      new Set(
        eligibleSlice.flatMap((m) => [m.playerA, m.playerB]).filter(
          (uid): uid is string => typeof uid === 'string' && uid.length > 0
        )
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

    const battles = buildRunningBattleSummaries(eligibleSlice, {
      gameMode,
      userProfiles,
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
