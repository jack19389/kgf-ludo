import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export async function GET(req: NextRequest) {
  try {
    const callerId = await verifyRequestUser(req);
    const callerDoc = await adminDb.collection('users').doc(callerId).get();
    if (!callerDoc.exists || !ADMIN_ROLES.includes(callerDoc.data()?.role)) {
      throw new UnauthorizedError('Unauthorized');
    }

    const { searchParams } = new URL(req.url);
    const query = searchParams.get('q')?.trim()?.toLowerCase() || '';

    const referralsSnap = await adminDb.collection('referrals')
      .orderBy('createdAt', 'desc')
      .limit(300)
      .get();

    // Map referrals and attach referrer details
    const list: any[] = [];
    const referrerIds = new Set<string>();

    referralsSnap.forEach((doc) => {
      const data = doc.data();
      list.push({ id: doc.id, ...data });
      if (data.referrerId) referrerIds.add(data.referrerId);
    });

    // Batch fetch referrers
    const referrersMap = new Map<string, any>();
    if (referrerIds.size > 0) {
      const uIds = Array.from(referrerIds);
      // chunk by 30
      for (let i = 0; i < uIds.length; i += 30) {
        const chunk = uIds.slice(i, i + 30);
        const usersSnap = await adminDb.collection('users')
          .where('__name__', 'in', chunk)
          .get();
        usersSnap.forEach((ud) => {
          referrersMap.set(ud.id, ud.data());
        });
      }
    }

    const enriched = list.map((item) => {
      const refUserData = referrersMap.get(item.referrerId);
      return {
        ...item,
        referrerName: refUserData?.displayName || refUserData?.phoneNumber || 'Referrer',
        referrerPhone: refUserData?.phoneNumber || '',
      };
    });

    // Apply search filter if provided
    const filtered = query
      ? enriched.filter((item) => 
          (item.referredName && item.referredName.toLowerCase().includes(query)) ||
          (item.referredPhone && item.referredPhone.toLowerCase().includes(query)) ||
          (item.referrerCode && item.referrerCode.toLowerCase().includes(query)) ||
          (item.referrerName && item.referrerName.toLowerCase().includes(query)) ||
          (item.referrerPhone && item.referrerPhone.toLowerCase().includes(query))
        )
      : enriched;

    return NextResponse.json({
      success: true,
      users: filtered
    });
  } catch (error: any) {
    console.error('[Admin Referrals Users Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Failed to fetch referral users' }, { status: 500 });
  }
}

