import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { UnauthorizedError, verifyAdminSession, verifyRequestUser } from '@/lib/auth/server';
import { expireStaleDepositOrders } from '@/lib/payments/depositWorkflow';

export async function POST(req: NextRequest) {
  try {
    let scope: string = 'user';
    try {
      const body = await req.json();
      if (body && typeof body.scope === 'string') {
        scope = body.scope;
      }
    } catch {
      // Empty JSON body is fine
    }

    if (scope === 'all') {
      await verifyAdminSession(req);
      const result = await expireStaleDepositOrders(adminDb);
      return NextResponse.json({ success: true, ...result });
    }

    const userId = await verifyRequestUser(req);
    const result = await expireStaleDepositOrders(adminDb, { userId });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Payment expire error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode || 401 }
      );
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: error.message || 'Failed to expire stale payments' },
      { status: 500 }
    );
  }
}
