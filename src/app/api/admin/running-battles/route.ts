import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyAdminSession } from '@/lib/auth/server';
import { GAME_MODES, GameMode, isValidGameMode } from '@/lib/matches/constants';
import {
  RUNNING_BATTLES_ADMIN_META_DOC_ID,
  RUNNING_BATTLES_HISTORY_COLLECTION,
  RUNNING_BATTLES_SETTINGS_COLLECTION,
  RUNNING_BATTLES_SETTINGS_DOC_ID,
  RunningBattlesAdminMeta,
  RunningBattlesModeConfig,
  RunningBattlesPublicSettings,
  sanitizeRunningBattlesPublicSettings,
  validateRunningBattlesModeConfigInput,
} from '@/lib/matches/runningBattles';

export const dynamic = 'force-dynamic';

type ControlAction =
  | 'SAVE'
  | 'RESTART_ROTATION'
  | 'RESET_FIRST_SET'
  | 'REFRESH_SIMULATED';
type ControlScope = 'MODE' | 'GLOBAL';

export async function GET(req: NextRequest) {
  try {
    await verifyAdminSession(req);

    const [publicDoc, metaDoc, historySnap] = await Promise.all([
      adminDb
        .collection(RUNNING_BATTLES_SETTINGS_COLLECTION)
        .doc(RUNNING_BATTLES_SETTINGS_DOC_ID)
        .get(),
      adminDb
        .collection(RUNNING_BATTLES_SETTINGS_COLLECTION)
        .doc(RUNNING_BATTLES_ADMIN_META_DOC_ID)
        .get(),
      adminDb
        .collection(RUNNING_BATTLES_HISTORY_COLLECTION)
        .orderBy('createdAt', 'desc')
        .limit(25)
        .get(),
    ]);

    const settings = sanitizeRunningBattlesPublicSettings(
      publicDoc.exists ? publicDoc.data() : null
    );
    const adminMeta = metaDoc.exists ? metaDoc.data() : null;
    const history = historySnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Record<string, any>),
    }));

    return NextResponse.json({
      success: true,
      settings,
      adminMeta,
      history,
    });
  } catch (error: any) {
    console.error('[Admin Running Battles] GET error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode || 403 }
      );
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: 'Failed to load Running Battles settings' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { uid: adminUid } = await verifyAdminSession(req);
    const body = await req.json();
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
    }

    const scope: ControlScope = body.scope === 'GLOBAL' ? 'GLOBAL' : 'MODE';
    const rawAction = typeof body.action === 'string' ? body.action : 'SAVE';
    if (
      rawAction !== 'SAVE' &&
      rawAction !== 'RESTART_ROTATION' &&
      rawAction !== 'RESET_FIRST_SET' &&
      rawAction !== 'REFRESH_SIMULATED'
    ) {
      return NextResponse.json({ error: 'Invalid control action.' }, { status: 400 });
    }
    const action: ControlAction = rawAction;

    const targetModes: GameMode[] =
      scope === 'GLOBAL'
        ? [GAME_MODES.CLASSIC, GAME_MODES.ONE_KILL]
        : [
            isValidGameMode(body.gameMode)
              ? body.gameMode
              : (() => {
                  throw new Error('INVALID_GAME_MODE');
                })(),
          ];

    const adminUserDoc = await adminDb.collection('users').doc(adminUid).get();
    const adminData = adminUserDoc.exists ? adminUserDoc.data()! : {};
    const adminName = String(
      adminData.displayName || adminData.email || 'Admin'
    ).trim();
    const adminEmail = String(adminData.email || '').trim();

    const result = await adminDb.runTransaction(async (transaction) => {
      const publicRef = adminDb
        .collection(RUNNING_BATTLES_SETTINGS_COLLECTION)
        .doc(RUNNING_BATTLES_SETTINGS_DOC_ID);
      const metaRef = adminDb
        .collection(RUNNING_BATTLES_SETTINGS_COLLECTION)
        .doc(RUNNING_BATTLES_ADMIN_META_DOC_ID);

      const [publicDoc, metaDoc] = await Promise.all([
        transaction.get(publicRef),
        transaction.get(metaRef),
      ]);

      const now = Date.now();
      const prevSettings: RunningBattlesPublicSettings = sanitizeRunningBattlesPublicSettings(
        publicDoc.exists ? publicDoc.data() : null
      );
      const prevMeta: Partial<RunningBattlesAdminMeta> = metaDoc.exists
        ? (metaDoc.data() as Partial<RunningBattlesAdminMeta>)
        : {};

      const nextModes: Record<GameMode, RunningBattlesModeConfig> = {
        CLASSIC: { ...prevSettings.modes.CLASSIC },
        ONE_KILL: { ...prevSettings.modes.ONE_KILL },
      };

      const nextMetaModes: RunningBattlesAdminMeta['modes'] = {
        CLASSIC: prevMeta.modes?.CLASSIC || {
          updatedAt: prevSettings.modes.CLASSIC.updatedAt,
          updatedBy: '',
          updatedByName: 'System Default',
          updatedByEmail: '',
        },
        ONE_KILL: prevMeta.modes?.ONE_KILL || {
          updatedAt: prevSettings.modes.ONE_KILL.updatedAt,
          updatedBy: '',
          updatedByName: 'System Default',
          updatedByEmail: '',
        },
      };

      for (const mode of targetModes) {
        const baseModeCfg = prevSettings.modes[mode];
        let nextModeCfg: RunningBattlesModeConfig = { ...baseModeCfg };

        if (action === 'SAVE' || (body.config && typeof body.config === 'object')) {
          const validation = validateRunningBattlesModeConfigInput(
            body.config,
            baseModeCfg
          );
          if (!validation.valid) {
            throw new Error(`VALIDATION_FAILED:${validation.error}`);
          }
          nextModeCfg = validation.config;
        }

        if (action === 'RESTART_ROTATION') {
          nextModeCfg.rotationEpoch = (baseModeCfg.rotationEpoch || 1) + 1;
        } else if (action === 'RESET_FIRST_SET') {
          nextModeCfg.rotationEpoch = (baseModeCfg.rotationEpoch || 1) + 1;
          nextModeCfg.resetCounter = (baseModeCfg.resetCounter || 1) + 1;
        } else if (action === 'REFRESH_SIMULATED') {
          nextModeCfg.simulatedRefreshCounter =
            (baseModeCfg.simulatedRefreshCounter || 1) + 1;
          nextModeCfg.rotationEpoch = (baseModeCfg.rotationEpoch || 1) + 1;
        }

        nextModeCfg.updatedAt = now;
        nextModes[mode] = nextModeCfg;
        nextMetaModes[mode] = {
          updatedAt: now,
          updatedBy: adminUid,
          updatedByName: adminName,
          updatedByEmail: adminEmail,
        };
      }

      const publicWritePayload = {
        modes: nextModes,
        updatedAt: now,
        serverUpdatedAt: FieldValue.serverTimestamp(),
      };

      const metaWritePayload = {
        modes: nextMetaModes,
        updatedAt: now,
        updatedBy: adminUid,
        updatedByName: adminName,
        updatedByEmail: adminEmail,
        serverUpdatedAt: FieldValue.serverTimestamp(),
      };

      const historyRef = adminDb.collection(RUNNING_BATTLES_HISTORY_COLLECTION).doc();
      const historyPayload = {
        id: historyRef.id,
        action,
        scope,
        targetModes,
        previousModes: {
          ...(targetModes.includes(GAME_MODES.CLASSIC)
            ? { CLASSIC: prevSettings.modes.CLASSIC }
            : {}),
          ...(targetModes.includes(GAME_MODES.ONE_KILL)
            ? { ONE_KILL: prevSettings.modes.ONE_KILL }
            : {}),
        },
        nextModes: {
          ...(targetModes.includes(GAME_MODES.CLASSIC)
            ? { CLASSIC: nextModes.CLASSIC }
            : {}),
          ...(targetModes.includes(GAME_MODES.ONE_KILL)
            ? { ONE_KILL: nextModes.ONE_KILL }
            : {}),
        },
        adminId: adminUid,
        adminName,
        adminEmail,
        createdAt: now,
        serverTimestamp: FieldValue.serverTimestamp(),
      };

      const auditRef = adminDb.collection('auditLogs').doc();
      const auditPayload = {
        id: auditRef.id,
        action: `RUNNING_BATTLES_${action}`,
        target: scope === 'GLOBAL' ? 'ALL_MODES' : targetModes.join(','),
        adminUserId: adminUid,
        adminName,
        details: `${adminName} performed ${action} on Running Battles (${targetModes.join(', ')})`,
        timestamp: now,
      };

      transaction.set(publicRef, publicWritePayload);
      transaction.set(metaRef, metaWritePayload);
      transaction.set(historyRef, historyPayload);
      transaction.set(auditRef, auditPayload);

      return {
        settings: {
          modes: nextModes,
          updatedAt: now,
        },
        adminMeta: {
          modes: nextMetaModes,
          updatedAt: now,
          updatedBy: adminUid,
          updatedByName: adminName,
          updatedByEmail: adminEmail,
        },
        historyEntry: {
          ...historyPayload,
          serverTimestamp: now,
        },
      };
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('[Admin Running Battles] POST error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode || 403 }
      );
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error.message === 'INVALID_GAME_MODE') {
      return NextResponse.json(
        { error: 'Valid gameMode (CLASSIC or ONE_KILL) is required.' },
        { status: 400 }
      );
    }
    if (typeof error.message === 'string' && error.message.startsWith('VALIDATION_FAILED:')) {
      return NextResponse.json(
        { error: error.message.replace('VALIDATION_FAILED:', '') },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: error.message || 'Failed to update Running Battles configuration' },
      { status: 500 }
    );
  }
}
