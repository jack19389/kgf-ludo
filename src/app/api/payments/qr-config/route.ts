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
        upiId: 'admin@upi',
        payeeName: 'KGF LUDO',
        qrImageUrl: '',
        qrApiUrl: 'upi://pay?pa=admin@upi&pn=KGF%20LUDO&am={amount}&tr={orderId}&cu=INR', 
        version: 1, 
        history: [] 
      });
    }

    const data = doc.data()!;
    return NextResponse.json({
      active: data.active ?? true,
      upiId: data.upiId || 'admin@upi',
      payeeName: data.payeeName || 'KGF LUDO',
      qrImageUrl: data.qrImageUrl || '',
      rawQrData: data.rawQrData || '',
      qrApiUrl: data.qrApiUrl || `upi://pay?pa=${data.upiId || 'admin@upi'}&pn=${encodeURIComponent(data.payeeName || 'KGF LUDO')}&am={amount}&tr={orderId}&cu=INR`,
      version: data.version || 1,
      updatedAt: data.updatedAt || null,
      updatedBy: data.updatedBy || null,
      history: data.history || []
    });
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

    const body = await req.json();
    const { qrImageUrl, upiId, payeeName, rawQrData, qrApiUrl: customQrApiUrl } = body;

    const cleanUpiId = (upiId || '').trim();
    const cleanPayee = (payeeName || 'KGF LUDO').trim();
    const cleanQrImageUrl = (qrImageUrl || '').trim();

    if (!cleanUpiId && !customQrApiUrl) {
      return NextResponse.json({ error: 'UPI ID is required' }, { status: 400 });
    }

    const qrApiUrl = customQrApiUrl || `upi://pay?pa=${cleanUpiId}&pn=${encodeURIComponent(cleanPayee)}&am={amount}&tr={orderId}&cu=INR`;

    const settingsRef = adminDb.collection('settings').doc('paymentConfig');
    
    await adminDb.runTransaction(async (transaction) => {
      const doc = await transaction.get(settingsRef);
      const now = Date.now();
      
      if (!doc.exists) {
        transaction.set(settingsRef, {
          active: true,
          upiId: cleanUpiId,
          payeeName: cleanPayee,
          qrImageUrl: cleanQrImageUrl,
          rawQrData: rawQrData || '',
          qrApiUrl,
          version: 1,
          updatedAt: now,
          updatedBy: adminId,
          history: []
        });
      } else {
        const data = doc.data()!;
        
        // If unchanged, do nothing
        if (
          data.upiId === cleanUpiId && 
          data.payeeName === cleanPayee && 
          data.qrImageUrl === cleanQrImageUrl &&
          data.qrApiUrl === qrApiUrl
        ) {
          return;
        }

        const currentVersion = data.version || 1;
        
        const historyEntry = {
          version: currentVersion,
          upiId: data.upiId || '',
          payeeName: data.payeeName || '',
          qrImageUrl: data.qrImageUrl || '',
          qrApiUrl: data.qrApiUrl || '',
          endedAt: now,
          updatedBy: data.updatedBy || 'system'
        };

        const newHistory = Array.isArray(data.history) ? [historyEntry, ...data.history] : [historyEntry];

        transaction.update(settingsRef, {
          upiId: cleanUpiId,
          payeeName: cleanPayee,
          qrImageUrl: cleanQrImageUrl,
          rawQrData: rawQrData || '',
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
