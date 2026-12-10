import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { parseDeviceMetadata } from '@/lib/admin/sessions';
import { recordAdminLoginHistory } from '@/lib/admin/sessionServer';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase().slice(0, 150) : '';
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 240) : 'Invalid login attempt';
    const attemptedUid = typeof body?.uid === 'string' ? body.uid.trim().slice(0, 128) : null;

    if (!rawEmail) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    let adminName: string | null = null;
    let adminRole: string | null = null;
    let matchedUid: string | null = attemptedUid;

    try {
      const userSnap = await adminDb
        .collection('users')
        .where('email', '==', rawEmail)
        .limit(1)
        .get();
      if (!userSnap.empty) {
        const doc = userSnap.docs[0];
        matchedUid = doc.id;
        adminName = doc.data()?.displayName || null;
        adminRole = doc.data()?.role || null;
      }
    } catch {
      // Non-fatal if user lookup fails
    }

    const deviceMeta = parseDeviceMetadata(
      req.headers,
      body?.clientHint && typeof body.clientHint === 'object' ? body.clientHint : null
    );

    await recordAdminLoginHistory({
      eventType: 'LOGIN_FAILED',
      adminUid: matchedUid,
      adminName,
      adminEmail: rawEmail,
      adminRole,
      deviceId: typeof body?.deviceId === 'string' ? body.deviceId.slice(0, 80) : null,
      deviceMeta,
      details: reason,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[Admin Failed Login Logger Error]:', error);
    return NextResponse.json({ error: 'Failed to log attempt' }, { status: 500 });
  }
}
