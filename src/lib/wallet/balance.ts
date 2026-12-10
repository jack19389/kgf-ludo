import type * as FirebaseFirestore from 'firebase-admin/firestore';

export const ADMIN_PENALTY_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export interface WalletCreditResult {
  balanceBefore: number;
  balanceAfter: number;
  incomingAmount: number;
  debtBefore: number;
  debtAfter: number;
  debtRecovered: number;
  netCreditedToAvailable: number;
}

export interface WalletPenaltyResult {
  balanceBefore: number;
  balanceAfter: number;
  penaltyAmount: number;
  debtBefore: number;
  debtAfter: number;
  debtAdded: number;
}

export class WalletOperationError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = 'WALLET_ERROR') {
    super(message);
    this.name = 'WalletOperationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function getWalletAvailableBalance(balance: unknown): number {
  const num = Number(balance || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, num);
}

export function getWalletDebtAmount(balance: unknown): number {
  const num = Number(balance || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, -num);
}

export function isWalletBalanceNegative(balance: unknown): boolean {
  const num = Number(balance || 0);
  return Number.isFinite(num) && num < 0;
}

export function canAffordMatchEntry(balance: unknown, entryFee: unknown): boolean {
  const bal = Number(balance || 0);
  const fee = Number(entryFee || 0);
  if (!Number.isFinite(bal) || !Number.isFinite(fee)) return false;
  return bal > 0 && fee > 0 && bal >= fee;
}

/**
 * Applies incoming positive coins (deposits, refunds, winnings, bonuses).
 * Recovering any negative penalty debt happens automatically first; remaining
 * coins become available positive balance.
 */
export function applyWalletCredit(
  currentBalance: unknown,
  incomingAmount: unknown
): WalletCreditResult {
  const balanceBefore = Number(currentBalance || 0);
  const credit = Math.max(0, Number(incomingAmount || 0));
  const debtBefore = Math.max(0, -balanceBefore);
  const balanceAfter = Number((balanceBefore + credit).toFixed(2));
  const debtAfter = Math.max(0, -balanceAfter);
  const debtRecovered = Number(Math.min(debtBefore, credit).toFixed(2));
  const netCreditedToAvailable = Number(Math.max(0, credit - debtRecovered).toFixed(2));

  return {
    balanceBefore,
    balanceAfter,
    incomingAmount: credit,
    debtBefore,
    debtAfter,
    debtRecovered,
    netCreditedToAvailable,
  };
}

/**
 * Applies an authorized admin/verified penalty against a user's wallet.
 * Allowed to drop balance below 0 when current balance is zero or insufficient.
 */
export function applyWalletPenalty(
  currentBalance: unknown,
  penaltyAmount: unknown
): WalletPenaltyResult {
  const balanceBefore = Number(currentBalance || 0);
  const deduct = Math.max(0, Number(penaltyAmount || 0));
  const debtBefore = Math.max(0, -balanceBefore);
  const balanceAfter = Number((balanceBefore - deduct).toFixed(2));
  const debtAfter = Math.max(0, -balanceAfter);
  const debtAdded = Number(Math.max(0, debtAfter - debtBefore).toFixed(2));

  return {
    balanceBefore,
    balanceAfter,
    penaltyAmount: deduct,
    debtBefore,
    debtAfter,
    debtAdded,
  };
}

export function normalizePenaltyReferenceKey(referenceId: string): string {
  return String(referenceId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
}

export interface AdminPenaltyParams {
  adminUserId: string;
  targetUserId: string;
  amount: number;
  reason: string;
  referenceId: string;
  now?: number;
}

/**
 * Atomically applies an authorized admin penalty to a user's wallet.
 * - Requires an authorized admin role
 * - Requires non-empty reason and match/report referenceId
 * - Allows user wallet balance to drop below 0 (debt tracking)
 * - Prevents duplicate penalty deductions for the same match or report reference
 * - Writes coinTransactions + auditLogs atomically inside a single Firestore transaction
 */
export async function applyAdminPenaltyToUser(
  db: FirebaseFirestore.Firestore,
  params: AdminPenaltyParams
) {
  const now = params.now ?? Date.now();
  const cleanReason = String(params.reason || '').trim();
  const cleanRef = String(params.referenceId || '').trim();
  const penaltyAmount = Number(params.amount);

  if (!params.targetUserId || !String(params.targetUserId).trim()) {
    throw new WalletOperationError('Missing targetUserId.', 400, 'INVALID_USER');
  }
  if (!cleanRef || cleanRef.length < 3) {
    throw new WalletOperationError(
      'A Match ID or Report Reference is required for every penalty.',
      400,
      'MISSING_REFERENCE'
    );
  }
  if (!cleanReason || cleanReason.length < 3) {
    throw new WalletOperationError(
      'A mandatory reason is required for every penalty.',
      400,
      'MISSING_REASON'
    );
  }
  if (!Number.isFinite(penaltyAmount) || penaltyAmount <= 0) {
    throw new WalletOperationError(
      'Penalty amount must be a positive number.',
      400,
      'INVALID_AMOUNT'
    );
  }

  const targetUserId = String(params.targetUserId).trim();
  const refKey = normalizePenaltyReferenceKey(cleanRef);
  const adminPenaltyTxId = `PENALTY_ADMIN_${refKey}_${targetUserId}`;
  const oneKillPenaltyTxId = `PENALTY_1KILL_${refKey}_${targetUserId}`;

  return await db.runTransaction(async (transaction) => {
    const adminRef = db.collection('users').doc(params.adminUserId);
    const userRef = db.collection('users').doc(targetUserId);
    const adminPenaltyTxRef = db.collection('coinTransactions').doc(adminPenaltyTxId);
    const oneKillPenaltyTxRef = db.collection('coinTransactions').doc(oneKillPenaltyTxId);
    const matchRef = db.collection('matches').doc(cleanRef);
    const reportRef = db.collection('matchReports').doc(cleanRef);

    const [
      adminDoc,
      userDoc,
      adminPenaltyTxDoc,
      oneKillPenaltyTxDoc,
      matchDoc,
      reportDoc,
    ] = await Promise.all([
      transaction.get(adminRef),
      transaction.get(userRef),
      transaction.get(adminPenaltyTxRef),
      transaction.get(oneKillPenaltyTxRef),
      transaction.get(matchRef),
      transaction.get(reportRef),
    ]);

    if (!adminDoc.exists || !ADMIN_PENALTY_ROLES.includes(String(adminDoc.data()?.role || ''))) {
      throw new WalletOperationError(
        'Unauthorized. Admin access required to apply penalties.',
        403,
        'UNAUTHORIZED'
      );
    }
    if (!userDoc.exists) {
      throw new WalletOperationError('Target user not found.', 404, 'USER_NOT_FOUND');
    }

    if (adminPenaltyTxDoc.exists || oneKillPenaltyTxDoc.exists) {
      throw new WalletOperationError(
        `A penalty has already been applied to this user for reference "${cleanRef}".`,
        409,
        'DUPLICATE_PENALTY'
      );
    }

    if (matchDoc.exists) {
      const mData = matchDoc.data()!;
      if (mData.oneKillPenaltyApplied === true && mData.oneKillPenaltyUserId === targetUserId) {
        throw new WalletOperationError(
          `A penalty has already been recorded on Match "${cleanRef}" for this user.`,
          409,
          'DUPLICATE_PENALTY'
        );
      }
    }

    let linkedMatchPenaltyDoc: FirebaseFirestore.DocumentSnapshot | null = null;
    if (reportDoc.exists) {
      const rData = reportDoc.data()!;
      const linkedMatchId = String(rData.matchId || '').trim();
      if (
        (rData.penaltyApplied === true && rData.responsibleUserId === targetUserId) ||
        (rData.penaltyTxId && rData.responsibleUserId === targetUserId)
      ) {
        throw new WalletOperationError(
          `A penalty has already been applied on Report "${cleanRef}" for this user.`,
          409,
          'DUPLICATE_PENALTY'
        );
      }
      if (linkedMatchId) {
        const linkedAdminTxId = `PENALTY_ADMIN_${normalizePenaltyReferenceKey(linkedMatchId)}_${targetUserId}`;
        const linkedOneKillTxId = `PENALTY_1KILL_${normalizePenaltyReferenceKey(linkedMatchId)}_${targetUserId}`;
        const [linkedAdminDoc, linkedOneKillDoc] = await Promise.all([
          transaction.get(db.collection('coinTransactions').doc(linkedAdminTxId)),
          transaction.get(db.collection('coinTransactions').doc(linkedOneKillTxId)),
        ]);
        if (linkedAdminDoc.exists || linkedOneKillDoc.exists) {
          throw new WalletOperationError(
            `A penalty has already been applied for Match "${linkedMatchId}" linked to Report "${cleanRef}".`,
            409,
            'DUPLICATE_PENALTY'
          );
        }
        linkedMatchPenaltyDoc = linkedOneKillDoc;
      }
    }
    void linkedMatchPenaltyDoc;

    const adminData = adminDoc.data()!;
    const adminName = adminData.displayName || adminData.email || 'Admin';
    const userData = userDoc.data()!;

    const calc = applyWalletPenalty(userData.balance, penaltyAmount);

    transaction.update(userRef, {
      balance: calc.balanceAfter,
      totalPenalties: Number(userData.totalPenalties || 0) + calc.penaltyAmount,
      lastPenaltyAt: now,
    });

    const refType = reportDoc.exists ? 'REPORT' : matchDoc.exists ? 'MATCH' : 'REFERENCE';

    transaction.set(adminPenaltyTxRef, {
      id: adminPenaltyTxId,
      userId: targetUserId,
      type: 'ADMIN_PENALTY',
      amount: -calc.penaltyAmount,
      penaltyAmount: calc.penaltyAmount,
      balanceBefore: calc.balanceBefore,
      balanceAfter: calc.balanceAfter,
      debtBefore: calc.debtBefore,
      debtAfter: calc.debtAfter,
      referenceId: cleanRef,
      referenceType: refType,
      adminId: params.adminUserId,
      adminName,
      reason: cleanReason,
      description: `Verified Penalty (${cleanRef}): ${cleanReason}`,
      status: 'COMPLETED',
      createdAt: now,
      timestamp: now,
    });

    const auditRef = db.collection('auditLogs').doc();
    transaction.set(auditRef, {
      id: auditRef.id,
      action: 'ADMIN_PENALTY_APPLIED',
      targetUserId,
      referenceId: cleanRef,
      referenceType: refType,
      adminId: params.adminUserId,
      adminName,
      penaltyAmount: calc.penaltyAmount,
      balanceBefore: calc.balanceBefore,
      balanceAfter: calc.balanceAfter,
      debtBefore: calc.debtBefore,
      debtAfter: calc.debtAfter,
      reason: cleanReason,
      txId: adminPenaltyTxId,
      timestamp: now,
    });

    return {
      success: true,
      txId: adminPenaltyTxId,
      targetUserId,
      referenceId: cleanRef,
      adminId: params.adminUserId,
      timestamp: now,
      penaltyAmount: calc.penaltyAmount,
      balanceBefore: calc.balanceBefore,
      balanceAfter: calc.balanceAfter,
      debtBefore: calc.debtBefore,
      debtAfter: calc.debtAfter,
    };
  });
}
