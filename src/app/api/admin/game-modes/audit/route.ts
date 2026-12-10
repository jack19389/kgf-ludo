import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyAdminSession, UnauthorizedError } from '@/lib/auth/server';
import { isValidGameMode } from '@/lib/matches/constants';
import {
  assignAllAmbiguousLegacyRecords,
  assignManualGameModeReview,
  runGameModeAuditAndMigration,
} from '@/lib/matches/modeMigration';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'MODERATOR', 'REVIEWER'];

async function requireAdminUid(uid: string): Promise<void> {
  const userSnap = await adminDb.collection('users').doc(uid).get();
  const role = userSnap.exists ? userSnap.data()?.role : undefined;
  if (!role || !ADMIN_ROLES.includes(role)) {
    throw new UnauthorizedError('Administrator access required for game mode migration.');
  }
}

export async function GET(req: NextRequest) {
  try {
    const { uid: callerId } = await verifyAdminSession(req, { allowedRoles: ADMIN_ROLES });

    const report = await runGameModeAuditAndMigration(adminDb, {
      adminId: callerId,
      dryRun: true,
    });

    return NextResponse.json({ success: true, ...report });
  } catch (error: any) {
    console.error('[Admin Game Mode Audit GET Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode || 403 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json({ error: error.message || 'Failed to audit game modes' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { uid: callerId } = await verifyAdminSession(req, { allowedRoles: ADMIN_ROLES });

    const body = await req.json();
    const action = body?.action;

    if (action === 'AUTO_MIGRATE') {
      const report = await runGameModeAuditAndMigration(adminDb, {
        adminId: callerId,
        dryRun: false,
      });
      return NextResponse.json({ success: true, action, ...report });
    }

    if (action === 'ASSIGN_MANUAL_MODE') {
      const recordType = body?.recordType === 'publicGame' ? 'publicGame' : 'match';
      const recordId = String(body?.recordId || '').trim();
      const gameMode = body?.gameMode;
      const reason = typeof body?.reason === 'string' ? body.reason : undefined;

      if (!recordId || !isValidGameMode(gameMode)) {
        return NextResponse.json(
          { error: 'Valid recordId and gameMode (CLASSIC or ONE_KILL) are required.' },
          { status: 400 }
        );
      }

      const result = await assignManualGameModeReview(adminDb, {
        recordType,
        recordId,
        gameMode,
        adminId: callerId,
        reason,
      });
      return NextResponse.json(result);
    }

    if (action === 'BULK_ASSIGN_AMBIGUOUS') {
      const gameMode = body?.gameMode;
      const scope =
        body?.scope === 'MATCHES' || body?.scope === 'PUBLIC_GAMES' ? body.scope : 'ALL';
      const reason = typeof body?.reason === 'string' ? body.reason : undefined;

      if (!isValidGameMode(gameMode)) {
        return NextResponse.json(
          { error: 'Valid gameMode (CLASSIC or ONE_KILL) is required.' },
          { status: 400 }
        );
      }

      const result = await assignAllAmbiguousLegacyRecords(adminDb, {
        gameMode,
        adminId: callerId,
        scope,
        reason,
      });
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: 'Invalid audit action specified.' }, { status: 400 });
  } catch (error: any) {
    console.error('[Admin Game Mode Audit POST Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode || 403 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json({ error: error.message || 'Failed to update game mode audit' }, { status: 400 });
  }
}
