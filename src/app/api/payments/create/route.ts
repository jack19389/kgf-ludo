import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import crypto from 'crypto';

const MIN_AMOUNT = 10;
const MAX_AMOUNT = 100000;
const EXPIRY_MS = 15 * 60 * 1000; // 15 mins

export async function POST(req: NextRequest) {
  try {
    const userId = await verifyRequestUser(req);
    const { amount } = await req.json();

    if (!Number.isInteger(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
      return NextResponse.json(
        { error: `Amount must be a whole number between ${MIN_AMOUNT} and ${MAX_AMOUNT}` },
        { status: 400 }
      );
    }

    // Check Maintenance Mode
    const settingsRef = adminDb.collection('settings').doc('platform');
    const settingsDoc = await settingsRef.get();
    if (settingsDoc.exists) {
      const data = settingsDoc.data();
      if (data?.maintenanceMode || data?.emergencyFreezes?.platform) {
        throw new Error('Platform is under maintenance. Cannot process payments right now.');
      }
      if (data?.emergencyFreezes?.payments) {
        throw new Error('Payment gateway is currently frozen. Cannot process deposits.');
      }
    }

    const orderId = `ORD_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const now = Date.now();
    const expiresAt = now + EXPIRY_MS;

    const result = await adminDb.runTransaction(async (transaction) => {
      // 1. Fetch user data to store in payment request for admin visibility
      const userRef = adminDb.collection('users').doc(userId);
      const userDoc = await transaction.get(userRef);
      const userData = userDoc.exists ? userDoc.data() : {};
      
      const userName = userData?.displayName || 'Unknown User';
      const userPhone = userData?.phone || '';

      // 2. Fetch admin dynamic QR settings (MUST be before writes!)
      const settingsRef = adminDb.collection('settings').doc('paymentConfig');
      const settingsDoc = await transaction.get(settingsRef);
      const settings = settingsDoc.exists ? settingsDoc.data()! : {};
      
      const currentUrlTemplate = settings.qrApiUrl || `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=upi://pay?pa=admin@upi&pn=LudoAdmin&am={amount}&tr={orderId}`;
      const currentVersion = settings.version || 1;

      // 3. Find a unique fractional amount
      const activeAmountsRef = adminDb.collection('activePaymentAmounts');
      
      let finalAmount = amount;
      let foundSlot = false;
      let chosenAmountKey = "";

      // Try deductions from 0.01 to 1.99
      for (let i = 1; i <= 199; i++) {
        const deduction = i / 100;
        const testAmount = amount - deduction;
        const amountKey = testAmount.toFixed(2);

        const slotRef = activeAmountsRef.doc(amountKey);
        const slotDoc = await transaction.get(slotRef);

        if (!slotDoc.exists || slotDoc.data()!.expiresAt < now) {
          finalAmount = testAmount;
          chosenAmountKey = amountKey;
          foundSlot = true;
          
          transaction.set(slotRef, {
            orderId,
            expiresAt
          });
          break;
        }
      }

      if (!foundSlot) {
        throw new Error('System is busy processing many requests for this amount. Please try a different amount or wait a minute.');
      }

      let qrImageUrl = currentUrlTemplate
        .replace('{amount}', finalAmount.toString())
        .replace('{orderId}', orderId)
        .replace('{userId}', userId);

      // 4. Create the payment request
      const paymentRef = adminDb.collection('paymentRequests').doc(orderId);
      
      const upiId = process.env.NEXT_PUBLIC_RECEIVING_UPI || 'admin@upi';

      transaction.set(paymentRef, {
        orderId,
        userId,
        userName,
        userPhone,
        requestedCoins: amount,
        paymentAmount: finalAmount,
        currency: "INR",
        qrUrlTemplate: currentUrlTemplate,
        qrUrl: qrImageUrl,
        qrConfigVersion: currentVersion,
        upiId,
        status: 'PENDING',
        paymentStatus: 'NOT_PAID',
        qrStatus: 'GENERATED',
        qrImageUrl, // keeping this for backwards compatibility just in case
        createdAt: now,
        expiresAt,
        paidAt: null,
        verifiedAt: null,
        verifiedBy: null,
        rejectedAt: null,
        rejectedBy: null,
        creditedCoins: 0,
        undoAvailable: false,
      });

      return { orderId, paymentAmount: finalAmount, qrImageUrl, qrConfigVersion: currentVersion };
    });

    return NextResponse.json({
      success: true,
      orderId: result.orderId,
      paymentAmount: result.paymentAmount,
      expiresAt,
      qrImageUrl: result.qrImageUrl,
      qrConfigVersion: result.qrConfigVersion
    });

  } catch (error: any) {
    console.error('Payment create error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error.message.includes('System is busy')) {
      return NextResponse.json({ error: error.message }, { status: 429 });
    }
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
