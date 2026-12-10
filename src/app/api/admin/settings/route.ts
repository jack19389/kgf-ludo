import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { DEFAULT_FEE_CONFIG } from '@/lib/utils/fee';
import { AUTO_SETTLE_MODES } from '@/lib/matches/constants';

export async function GET(req: NextRequest) {
  try {
    const docSnap = await adminDb.collection('settings').doc('platform').get();
    if (!docSnap.exists) {
      return NextResponse.json({
        success: true,
        settings: {
          feeConfig: DEFAULT_FEE_CONFIG,
          resultVerification: {
            autoSettleMode: AUTO_SETTLE_MODES.ADMIN_REVIEW,
          },
          matchPricing: [
            { id: "tier-1", entryFee: 100, pool: 180, platformFee: 20 },
            { id: "tier-2", entryFee: 500, pool: 900, platformFee: 100 },
            { id: "tier-3", entryFee: 1500, pool: 2700, platformFee: 300 },
          ],
          maintenanceMode: false
        }
      });
    }

    const data = docSnap.data() || {};
    return NextResponse.json({
      success: true,
      settings: {
        ...data,
        resultVerification: {
          autoSettleMode:
            data.resultVerification?.autoSettleMode || AUTO_SETTLE_MODES.ADMIN_REVIEW,
        },
      },
    });
  } catch (error: any) {
    console.error('Error fetching admin settings:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch settings' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    
    // Verify caller has ADMIN or SUPER_ADMIN role
    const userDoc = await adminDb.collection('users').doc(userId).get();
    if (!userDoc.exists || !['ADMIN', 'SUPER_ADMIN'].includes(userDoc.data()?.role)) {
      throw new UnauthorizedError('Administrative privileges required to modify platform settings.');
    }

    const body = await req.json();
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid settings payload' }, { status: 400 });
    }

    const platformRef = adminDb.collection('settings').doc('platform');
    const updatePayload = {
      ...body,
      updatedAt: Date.now(),
      updatedBy: userId
    };

    await platformRef.set(updatePayload, { merge: true });

    return NextResponse.json({
      success: true,
      message: 'Platform settings updated successfully',
      settings: updatePayload
    });
  } catch (error: any) {
    console.error('Error saving admin settings:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Failed to update settings' }, { status: 500 });
  }
}
