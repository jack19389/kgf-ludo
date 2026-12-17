export const MIN_DEPOSIT_AMOUNT = 100;
export const MAX_DEPOSIT_AMOUNT = 100000;
export const QR_DEPOSIT_MAX_AMOUNT = 2000;
export const DEPOSIT_EXPIRY_MINUTES = 15;
export const DEPOSIT_EXPIRY_MS = DEPOSIT_EXPIRY_MINUTES * 60 * 1000;
export const DEPOSIT_DRAFTS_COLLECTION = 'depositDrafts';

export type DepositMethod = 'QR_ONLY' | 'UPI_ID_MANUAL';

/**
 * Determines the required deposit flow strictly from the requested amount:
 * - ₹100 to ₹2,000 (inclusive): QR Code only (do not show admin UPI ID)
 * - Above ₹2,000: Admin UPI ID only + Screenshot Upload + UTR + Manual Admin Verification
 */
export function resolveDepositMethod(amount: number): DepositMethod {
  return Number(amount) > QR_DEPOSIT_MAX_AMOUNT ? 'UPI_ID_MANUAL' : 'QR_ONLY';
}

/**
 * Only QR-only deposits (`<= ₹2,000`) create an admin-visible `paymentRequests` document
 * immediately when initiated. Deposits above ₹2,000 stay in a private draft until the user
 * uploads screenshot + UTR and explicitly taps "Submit Deposit Request".
 */
export function shouldCreateAdminPaymentOnInitiate(depositMethod: DepositMethod): boolean {
  return depositMethod === 'QR_ONLY';
}

/**
 * QR-only deposits (`<= ₹2,000`) go directly into `AWAITING_ADMIN` as soon as the QR is generated,
 * removing the need for the user to tap a separate "I HAVE PAID" confirmation button.
 * Large deposits above ₹2,000 stay as unsubmitted `PENDING` drafts until screenshot + UTR are submitted.
 */
export function resolveInitialDepositStatus(depositMethod: DepositMethod): 'AWAITING_ADMIN' | 'PENDING' {
  return depositMethod === 'QR_ONLY' ? 'AWAITING_ADMIN' : 'PENDING';
}

/**
 * Normalizes a UTR / transaction reference number by trimming and stripping spaces.
 */
export function normalizeUtr(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, '');
}

/**
 * Sanitizes controlled UTR input so only numeric digits up to 12 characters are accepted.
 */
export function sanitizeUtrDigitsInput(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '').slice(0, 12);
}

/**
 * Validates that a normalized UTR strictly consists of 12 numeric digits (0-9).
 */
export function isValidUtr(utr: string): boolean {
  return /^\d{12}$/.test(utr);
}

/**
 * Validates an uploaded screenshot URL (must be an https URL).
 */
export function isValidScreenshotUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Computes safe fractional slot amount for QR-only deposits (`<= 2000`), ensuring
 * the resulting payment amount stays strictly positive even for ₹1 deposits.
 */
export function computeFractionalSlotAmount(baseAmount: number, deductionPaise: number): number | null {
  if (!Number.isFinite(baseAmount) || !Number.isInteger(deductionPaise) || deductionPaise < 1) {
    return null;
  }
  const testAmount = Number((baseAmount - deductionPaise / 100).toFixed(2));
  if (testAmount < 0.01) {
    return null;
  }
  return testAmount;
}

/**
 * Returns true if a pending/awaiting deposit request has reached or passed its 15-minute deadline.
 */
export function isDepositRequestExpired(
  record: { status?: string | null; expiresAt?: number | null } | null | undefined,
  now: number = Date.now()
): boolean {
  if (!record) return false;
  if (record.status !== 'AWAITING_ADMIN' && record.status !== 'PENDING' && record.status !== 'DRAFT') {
    return false;
  }
  const expiresAt = Number(record.expiresAt || 0);
  return Number.isFinite(expiresAt) && expiresAt > 0 && now >= expiresAt;
}

/**
 * Sanitizes `/api/payments/create` JSON response so Case A (`QR_ONLY`) never leaks
 * the admin UPI ID to the frontend, and Case B (`UPI_ID_MANUAL`) never emits a QR code.
 */
export function buildCreateDepositClientPayload(params: {
  depositMethod: DepositMethod;
  orderId: string;
  paymentAmount: number;
  requestedCoins: number;
  expiresAt: number;
  qrImageUrl?: string | null;
  upiId?: string | null;
  payeeName?: string | null;
  qrConfigVersion: number;
}) {
  if (params.depositMethod === 'QR_ONLY') {
    return {
      success: true,
      depositMethod: 'QR_ONLY' as const,
      orderId: params.orderId,
      paymentAmount: params.paymentAmount,
      requestedCoins: params.requestedCoins,
      expiresAt: params.expiresAt,
      qrImageUrl: params.qrImageUrl || '',
      qrConfigVersion: params.qrConfigVersion,
    };
  }

  return {
    success: true,
    depositMethod: 'UPI_ID_MANUAL' as const,
    orderId: params.orderId,
    paymentAmount: params.paymentAmount,
    requestedCoins: params.requestedCoins,
    expiresAt: params.expiresAt,
    upiId: params.upiId || '',
    payeeName: params.payeeName || 'KGF LUDO',
    qrConfigVersion: params.qrConfigVersion,
  };
}
