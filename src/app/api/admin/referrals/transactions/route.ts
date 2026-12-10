import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyAdminSession, UnauthorizedError } from '@/lib/auth/server';

export async function GET(req: NextRequest) {
  try {
    await verifyAdminSession(req);

    const { searchParams } = new URL(req.url);
    const limitCount = parseInt(searchParams.get('limit') || '100');

    const txSnap = await adminDb.collection('referralTransactions')
      .orderBy('createdAt', 'desc')
      .limit(Math.min(limitCount, 500))
      .get();

    const transactions: any[] = [];
    txSnap.forEach((doc) => {
      transactions.push({ id: doc.id, ...doc.data() });
    });

    return NextResponse.json({
      success: true,
      transactions
    });
  } catch (error: any) {
    console.error('[Admin Referral Transactions Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode || 403 });
    }
    return NextResponse.json({ error: error.message || 'Server error' }, { status: 500 });
  }
}

