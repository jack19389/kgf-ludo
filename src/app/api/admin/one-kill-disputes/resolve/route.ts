import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import {
  AdminOneKillReportDecision,
  OneKillReportError,
  OneKillVerifiedPayoutPolicy,
  resolveOneKillDisputeReport,
} from '@/lib/matches/oneKillReports';

export async function POST(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const {
      reportId,
      decision,
      adminNotes,
      responsibleUserId,
      requestAdditionalEvidence,
      dismissIfMatchFinalized,
    } = await req.json();

    if (!reportId || typeof reportId !== 'string') {
      return NextResponse.json({ error: 'Missing reportId' }, { status: 400 });
    }
    if (!decision || typeof decision !== 'string') {
      return NextResponse.json({ error: 'Missing decision' }, { status: 400 });
    }

    const result = await resolveOneKillDisputeReport(adminDb, {
      reportId,
      adminId: callerId,
      decision: decision as AdminOneKillReportDecision,
      adminNotes: typeof adminNotes === 'string' ? adminNotes : '',
      responsibleUserId: typeof responsibleUserId === 'string' ? responsibleUserId : undefined,
      payoutPolicy: 'REFUND_INNOCENT_ONLY' as OneKillVerifiedPayoutPolicy,
      requestAdditionalEvidence: requestAdditionalEvidence !== false,
      dismissIfMatchFinalized: Boolean(dismissIfMatchFinalized),
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[Admin One Kill Dispute Resolve Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof OneKillReportError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
