import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyAdminSession } from '@/lib/auth/server';
import {
  PLATFORM_FEE_EARNINGS_COLLECTION,
  buildMonthlyPlatformFeeReport,
  computePlatformFeeSummary,
  reconcilePlatformFeeRecords,
} from '@/lib/admin/platformFees';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await verifyAdminSession(req);

    const [ledgerSnap, settlementsSnap, matchesSnap] = await Promise.all([
      adminDb
        .collection(PLATFORM_FEE_EARNINGS_COLLECTION)
        .orderBy('settledAt', 'desc')
        .get(),
      adminDb.collection('settlements').get(),
      adminDb.collection('matches').get(),
    ]);

    const ledgerDocs = ledgerSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const settlementDocs = settlementsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const matchDocs = matchesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

    const records = reconcilePlatformFeeRecords({
      ledgerDocs,
      settlementDocs,
      matchDocs,
    });

    const serverNow = Date.now();
    const summary = computePlatformFeeSummary(records, serverNow);
    const monthly = buildMonthlyPlatformFeeReport(records);

    return NextResponse.json(
      {
        summary,
        records,
        monthly,
        serverNow,
      },
      {
        headers: {
          'Cache-Control': 'private, no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (error: any) {
    console.error('[Admin Platform Fees API Error]:', error);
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
      { error: error.message || 'Failed to load platform fee earnings' },
      { status: 500 }
    );
  }
}
