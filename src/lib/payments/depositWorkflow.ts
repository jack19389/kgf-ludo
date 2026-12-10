import crypto from 'crypto';
import {
  buildCreateDepositClientPayload,
  computeFractionalSlotAmount,
  DEPOSIT_DRAFTS_COLLECTION,
  isValidScreenshotUrl,
  isValidUtr,
  MAX_DEPOSIT_AMOUNT,
  MIN_DEPOSIT_AMOUNT,
  normalizeUtr,
  QR_DEPOSIT_MAX_AMOUNT,
  resolveDepositMethod,
  shouldCreateAdminPaymentOnInitiate,
} from './depositRules';

const EXPIRY_MS = 15 * 60 * 1000; // 15 mins

export class DepositWorkflowError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'DepositWorkflowError';
    this.statusCode = statusCode;
  }
}

export interface CreateDepositParams {
  userId: string;
  amount: number;
  orderId?: string;
  now?: number;
  generateQrDataUrl?: (upiString: string) => Promise<string>;
}

export async function createDepositOrder(db: any, params: CreateDepositParams) {
  const { userId, amount } = params;

  if (!Number.isInteger(amount) || amount < MIN_DEPOSIT_AMOUNT || amount > MAX_DEPOSIT_AMOUNT) {
    throw new DepositWorkflowError(
      `Amount must be a whole number between ${MIN_DEPOSIT_AMOUNT} and ${MAX_DEPOSIT_AMOUNT}`,
      400
    );
  }

  // Check Maintenance Mode
  const platformSettingsDoc = await db.collection('settings').doc('platform').get();
  if (platformSettingsDoc.exists) {
    const data = platformSettingsDoc.data();
    if (data?.maintenanceMode || data?.emergencyFreezes?.platform) {
      throw new DepositWorkflowError(
        'Platform is under maintenance. Cannot process payments right now.',
        503
      );
    }
    if (data?.emergencyFreezes?.payments) {
      throw new DepositWorkflowError(
        'Payment gateway is currently frozen. Cannot process deposits.',
        503
      );
    }
  }

  const orderId = params.orderId || `ORD_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const now = params.now ?? Date.now();
  const expiresAt = now + EXPIRY_MS;

  const result = await db.runTransaction(async (transaction: any) => {
    // 1. Fetch user data & admin payment settings BEFORE any writes
    const userRef = db.collection('users').doc(userId);
    const settingsRef = db.collection('settings').doc('paymentConfig');
    const [userDoc, settingsDoc] = await Promise.all([
      transaction.get(userRef),
      transaction.get(settingsRef),
    ]);

    const userData = userDoc.exists ? userDoc.data() : {};
    const userName = userData?.displayName || 'Unknown User';
    const userPhone = userData?.phoneNumber || userData?.phone || '';

    const settings = settingsDoc.exists ? settingsDoc.data()! : {};
    const upiId = (settings.upiId || process.env.NEXT_PUBLIC_RECEIVING_UPI || '').trim();
    if (!upiId) {
      throw new DepositWorkflowError(
        'Admin UPI payment configuration is currently unavailable. Please contact support.',
        503
      );
    }

    const payeeName = settings.payeeName || 'KGF LUDO';
    const currentUrlTemplate =
      settings.qrApiUrl ||
      `upi://pay?pa=${upiId}&pn=${encodeURIComponent(payeeName)}&am={amount}&tr={orderId}&cu=INR`;
    const currentVersion = settings.version || 1;
    const depositMethod = resolveDepositMethod(amount);

    let finalAmount = amount;
    let upiString: string | null = null;
    let qrImageUrl: string | null = null;

    if (depositMethod === 'QR_ONLY') {
      // Case A (₹1 - ₹2,000 inclusive): QR Code only, unique fractional slot
      const activeAmountsRef = db.collection('activePaymentAmounts');
      let foundSlot = false;

      for (let i = 1; i <= 199; i++) {
        const testAmount = computeFractionalSlotAmount(amount, i);
        if (testAmount === null) break;
        const amountKey = testAmount.toFixed(2);

        const slotRef = activeAmountsRef.doc(amountKey);
        const slotDoc = await transaction.get(slotRef);

        if (!slotDoc.exists || slotDoc.data()!.expiresAt < now) {
          finalAmount = testAmount;
          foundSlot = true;

          transaction.set(slotRef, {
            orderId,
            expiresAt,
          });
          break;
        }
      }

      if (!foundSlot) {
        throw new DepositWorkflowError(
          'System is busy processing many requests for this amount. Please try a different amount or wait a minute.',
          429
        );
      }

      upiString = `upi://pay?pa=${upiId}&pn=${encodeURIComponent(payeeName)}&am=${finalAmount.toFixed(2)}&tr=${orderId}&tn=Wallet_Deposit&cu=INR`;

      try {
        if (params.generateQrDataUrl) {
          qrImageUrl = await params.generateQrDataUrl(upiString);
        } else {
          qrImageUrl = currentUrlTemplate
            .replace('{amount}', finalAmount.toFixed(2))
            .replace('{orderId}', orderId)
            .replace('{userId}', userId);
        }
      } catch (qrErr) {
        console.error('Error generating dynamic QR image with QRCode:', qrErr);
        qrImageUrl = currentUrlTemplate
          .replace('{amount}', finalAmount.toFixed(2))
          .replace('{orderId}', orderId)
          .replace('{userId}', userId);
      }
    }

    if (shouldCreateAdminPaymentOnInitiate(depositMethod)) {
      // <= ₹2,000: QR generated => immediately enters admin queue as AWAITING_ADMIN
      const paymentRef = db.collection('paymentRequests').doc(orderId);
      transaction.set(paymentRef, {
        orderId,
        userId,
        userName,
        userPhone,
        depositMethod,
        requestedCoins: amount,
        paymentAmount: finalAmount,
        currency: 'INR',
        qrUrlTemplate: currentUrlTemplate,
        qrUrl: qrImageUrl,
        qrImageUrl,
        upiString,
        upiId,
        payeeName,
        adminQrImageUrl: settings.qrImageUrl || '',
        qrConfigVersion: currentVersion,
        status: 'AWAITING_ADMIN',
        paymentStatus: 'QR_GENERATED_AWAITING_ADMIN',
        qrStatus: 'GENERATED',
        utr: null,
        utrNormalized: null,
        screenshotUrl: null,
        rejectionReason: null,
        createdAt: now,
        submittedAt: now,
        userSubmittedAt: now,
        expiresAt,
        paidAt: null,
        verifiedAt: null,
        verifiedBy: null,
        rejectedAt: null,
        rejectedBy: null,
        creditedCoins: 0,
        undoAvailable: false,
      });
    } else {
      // > ₹2,000: Keep ONLY a private draft until the user uploads proof + UTR and taps "Submit Deposit Request".
      // Nothing is written to paymentRequests, so admin never sees unsubmitted > ₹2,000 drafts.
      const draftRef = db.collection(DEPOSIT_DRAFTS_COLLECTION).doc(orderId);
      transaction.set(draftRef, {
        orderId,
        userId,
        userName,
        userPhone,
        depositMethod,
        requestedCoins: amount,
        paymentAmount: finalAmount,
        currency: 'INR',
        upiId,
        payeeName,
        qrConfigVersion: currentVersion,
        status: 'DRAFT',
        createdAt: now,
        expiresAt,
      });
    }

    return {
      depositMethod,
      orderId,
      paymentAmount: finalAmount,
      requestedCoins: amount,
      qrImageUrl,
      upiId,
      payeeName,
      qrConfigVersion: currentVersion,
    };
  });

  return buildCreateDepositClientPayload({
    depositMethod: result.depositMethod,
    orderId: result.orderId,
    paymentAmount: result.paymentAmount,
    requestedCoins: result.requestedCoins,
    expiresAt,
    qrImageUrl: result.qrImageUrl,
    upiId: result.upiId,
    payeeName: result.payeeName,
    qrConfigVersion: result.qrConfigVersion,
  });
}

export interface SubmitDepositProofParams {
  userId: string;
  orderId: string;
  utr?: unknown;
  screenshotUrl?: unknown;
  now?: number;
}

export async function submitDepositProof(db: any, params: SubmitDepositProofParams) {
  const { userId, orderId, screenshotUrl } = params;
  if (!orderId || typeof orderId !== 'string') {
    throw new DepositWorkflowError('Order ID is required', 400);
  }

  const now = params.now ?? Date.now();
  const normalizedUtr = normalizeUtr(params.utr);

  await db.runTransaction(async (transaction: any) => {
    const draftRef = db.collection(DEPOSIT_DRAFTS_COLLECTION).doc(orderId);
    const paymentRef = db.collection('paymentRequests').doc(orderId);
    const utrRef = normalizedUtr ? db.collection('usedPaymentUtrs').doc(normalizedUtr) : null;

    const [draftDoc, paymentDoc, utrDoc] = await Promise.all([
      transaction.get(draftRef),
      transaction.get(paymentRef),
      utrRef ? transaction.get(utrRef) : Promise.resolve(null),
    ]);

    if (draftDoc.exists) {
      const draftData = draftDoc.data()!;

      if (draftData.userId !== userId) {
        throw new DepositWorkflowError('Unauthorized', 401);
      }
      if (paymentDoc.exists || draftData.status !== 'DRAFT') {
        throw new DepositWorkflowError('This deposit request has already been submitted.', 400);
      }
      if (draftData.expiresAt && now > Number(draftData.expiresAt)) {
        throw new DepositWorkflowError('Payment request expired. Please create a new deposit request.', 400);
      }

      if (!isValidScreenshotUrl(screenshotUrl)) {
        throw new DepositWorkflowError('Please upload a valid payment screenshot before submitting.', 400);
      }
      if (!normalizedUtr || !isValidUtr(normalizedUtr)) {
        throw new DepositWorkflowError('UTR must be strictly 12 numeric digits (0-9).', 400);
      }
      if (utrDoc && utrDoc.exists) {
        throw new DepositWorkflowError('This UTR / Transaction Reference Number has already been submitted.', 400);
      }

      transaction.set(utrRef!, {
        utr: normalizedUtr,
        orderId,
        userId,
        requestedCoins: Number(draftData.requestedCoins || 0),
        status: 'AWAITING_ADMIN',
        createdAt: now,
      });

      transaction.set(paymentRef, {
        orderId,
        userId,
        userName: draftData.userName || 'Unknown User',
        userPhone: draftData.userPhone || '',
        depositMethod: draftData.depositMethod || 'UPI_ID_MANUAL',
        requestedCoins: Number(draftData.requestedCoins || 0),
        paymentAmount: Number(draftData.paymentAmount || draftData.requestedCoins || 0),
        currency: draftData.currency || 'INR',
        qrUrlTemplate: null,
        qrUrl: null,
        qrImageUrl: null,
        upiString: null,
        upiId: draftData.upiId || '',
        payeeName: draftData.payeeName || 'KGF LUDO',
        adminQrImageUrl: '',
        qrConfigVersion: draftData.qrConfigVersion || 1,
        status: 'AWAITING_ADMIN',
        paymentStatus: 'USER_CLAIMED_PAID',
        qrStatus: 'NOT_APPLICABLE',
        utr: normalizedUtr,
        utrNormalized: normalizedUtr,
        screenshotUrl: String(screenshotUrl).trim(),
        rejectionReason: null,
        createdAt: draftData.createdAt || now,
        submittedAt: now,
        userSubmittedAt: now,
        expiresAt: draftData.expiresAt || now + EXPIRY_MS,
        paidAt: null,
        verifiedAt: null,
        verifiedBy: null,
        rejectedAt: null,
        rejectedBy: null,
        creditedCoins: 0,
        undoAvailable: false,
      });

      transaction.delete(draftRef);
      return;
    }

    if (!paymentDoc.exists) {
      throw new DepositWorkflowError('Payment request not found', 400);
    }

    // Legacy fallback: handle pre-existing PENDING paymentRequests documents
    const data = paymentDoc.data()!;
    if (data.userId !== userId) {
      throw new DepositWorkflowError('Unauthorized', 401);
    }
    if (data.status !== 'PENDING') {
      throw new DepositWorkflowError(`Cannot submit proof. Payment is currently ${data.status}`, 400);
    }
    if (data.expiresAt && now > Number(data.expiresAt)) {
      throw new DepositWorkflowError('Payment request expired. Please create a new deposit request.', 400);
    }

    const isManualLargeDeposit =
      data.depositMethod === 'UPI_ID_MANUAL' ||
      Number(data.requestedCoins || data.paymentAmount || 0) > QR_DEPOSIT_MAX_AMOUNT;

    if (isManualLargeDeposit) {
      if (!isValidScreenshotUrl(screenshotUrl)) {
        throw new DepositWorkflowError('Please upload a valid payment screenshot before submitting.', 400);
      }
      if (!normalizedUtr || !isValidUtr(normalizedUtr)) {
        throw new DepositWorkflowError('UTR must be strictly 12 numeric digits (0-9).', 400);
      }
    }

    if (normalizedUtr) {
      if (utrDoc && utrDoc.exists) {
        throw new DepositWorkflowError('This UTR / Transaction Reference Number has already been submitted.', 400);
      }
      transaction.set(utrRef!, {
        utr: normalizedUtr,
        orderId,
        userId,
        requestedCoins: Number(data.requestedCoins || 0),
        status: 'AWAITING_ADMIN',
        createdAt: now,
      });
    }

    transaction.update(paymentRef, {
      utr: normalizedUtr || null,
      utrNormalized: normalizedUtr || null,
      screenshotUrl: typeof screenshotUrl === 'string' && screenshotUrl.trim() ? screenshotUrl.trim() : null,
      submittedAt: now,
      status: 'AWAITING_ADMIN',
      paymentStatus: 'USER_CLAIMED_PAID',
      userSubmittedAt: now,
    });
  });

  return { success: true };
}

export async function cancelDepositOrder(
  db: any,
  params: { userId: string; orderId: string; now?: number }
) {
  const { userId, orderId } = params;
  if (!orderId || typeof orderId !== 'string') {
    throw new DepositWorkflowError('Order ID is required', 400);
  }
  const now = params.now ?? Date.now();

  return await db.runTransaction(async (transaction: any) => {
    const paymentRef = db.collection('paymentRequests').doc(orderId);
    const draftRef = db.collection(DEPOSIT_DRAFTS_COLLECTION).doc(orderId);

    const [paymentDoc, draftDoc] = await Promise.all([
      transaction.get(paymentRef),
      transaction.get(draftRef),
    ]);

    if (!paymentDoc.exists && draftDoc.exists) {
      const draftData = draftDoc.data()!;
      if (draftData.userId !== userId) {
        throw new DepositWorkflowError('Unauthorized: You can only cancel your own requests', 401);
      }
      transaction.delete(draftRef);
      return { success: true, message: 'Request cancelled successfully' };
    }

    if (!paymentDoc.exists) {
      throw new DepositWorkflowError('Payment request not found', 404);
    }

    const paymentData = paymentDoc.data()!;
    if (paymentData.userId !== userId) {
      throw new DepositWorkflowError('Unauthorized: You can only cancel your own requests', 401);
    }
    if (paymentData.status === 'CANCELLED') {
      return { success: true, message: 'Request is already cancelled' };
    }

    const canCancelAwaitingQr =
      paymentData.depositMethod === 'QR_ONLY' && paymentData.status === 'AWAITING_ADMIN';

    if (paymentData.status !== 'PENDING' && !canCancelAwaitingQr) {
      throw new DepositWorkflowError(
        `Cannot cancel a request that is currently ${paymentData.status}`,
        400
      );
    }

    const isQrSlot =
      paymentData.depositMethod !== 'UPI_ID_MANUAL' && typeof paymentData.paymentAmount === 'number';
    const slotRef = isQrSlot
      ? db.collection('activePaymentAmounts').doc(paymentData.paymentAmount.toFixed(2))
      : null;
    const slotDoc = slotRef ? await transaction.get(slotRef) : null;

    transaction.update(paymentRef, {
      status: 'CANCELLED',
      cancelledAt: now,
    });

    if (slotRef && slotDoc?.exists && slotDoc.data()?.orderId === orderId) {
      transaction.delete(slotRef);
    }

    return { success: true, message: 'Request cancelled successfully' };
  });
}
