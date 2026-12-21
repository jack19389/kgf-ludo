import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyRequestUser } from '@/lib/auth/server';
import { syncActiveLiveMatches } from '@/lib/matches/liveMatches';

export async function POST(req: NextRequest) {
  try {
    await verifyRequestUser(req);
    const result = await syncActiveLiveMatches(adminDb);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('[Live Matches Sync Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: error.message || 'Failed to sync live matches' },
      { status: 500 }
    );
  }
}
