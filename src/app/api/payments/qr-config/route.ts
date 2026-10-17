import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';

export async function GET(req: NextRequest) {
  try {
    const adminId = await verifyRequestUser(req);
    const adminUser = await adminDb.collection('users').doc(adminId).get();
    if (adminUser.data()?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const settingsRef = adminDb.collection('settings').doc('paymentConfig');
    const doc = await settingsRef.get();
    
    if (!doc.exists) {
      return NextResponse.json({ 
        active: true, 
        qrApiUrl: 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=upi://pay?pa=admin@upi&pn=LudoAdmin&am={amount}&tr={orderId}', 
        version: 1, 
        history: [] 
      });
    }

    return NextResponse.json(doc.data());
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminId = await verifyRequestUser(req);
    const adminUser = await adminDb.collection('users').doc(adminId).get();
    if (adminUser.data()?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { qrApiUrl } = await req.json();
    if (!qrApiUrl || !qrApiUrl.includes('{amount}')) {
      return NextResponse.json({ error: 'URL must contain {amount} placeholder' }, { status: 400 });
    }

    const settingsRef = adminDb.collection('settings').doc('paymentConfig');
    
    await adminDb.runTransaction(async (transaction) => {
      const doc = await transaction.get(settingsRef);
      const now = Date.now();
      
      if (!doc.exists) {
        transaction.set(settingsRef, {
          active: true,
          qrApiUrl,
          version: 1,
          updatedAt: now,
          updatedBy: adminId,
          history: []
        });
      } else {
        const data = doc.data()!;
        
        // If it's the exact same URL, do nothing
        if (data.qrApiUrl === qrApiUrl) return;

        const currentVersion = data.version || 1;
        const currentUrl = data.qrApiUrl;
        
        const historyEntry = {
          version: currentVersion,
          url: currentUrl,
          endedAt: now,
          updatedBy: data.updatedBy || 'system'
        };

        const newHistory = Array.isArray(data.history) ? [historyEntry, ...data.history] : [historyEntry];

        transaction.update(settingsRef, {
          qrApiUrl,
          version: currentVersion + 1,
          updatedAt: now,
          updatedBy: adminId,
          history: newHistory
        });
      }
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
