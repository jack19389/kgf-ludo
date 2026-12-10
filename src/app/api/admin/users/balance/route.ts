import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import crypto from 'crypto';
import {
  ADMIN_PENALTY_ROLES,
  WalletOperationError,
  applyAdminPenaltyToUser,
  applyWalletCredit,
} from '@/lib/wallet/balance';

export async function POST(req: NextRequest) {
  try {
    const adminUserId = await verifyRequestUser(req);

    // Verify admin role
    const adminDoc = await adminDb.collection('users').doc(adminUserId).get();
    if (!adminDoc.exists || !ADMIN_PENALTY_ROLES.includes(String(adminDoc.data()?.role || ''))) {
      return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
    }

    const { targetUserId, action, amount, reason, referenceId } = await req.json();

    if (!targetUserId || !amount || !reason || !['ADD', 'DEDUCT', 'PENALTY'].includes(action)) {
      return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
    }

    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return NextResponse.json({ error: 'Amount must be a positive number' }, { status: 400 });
    }

    if (action === 'PENALTY') {
      const penaltyResult = await applyAdminPenaltyToUser(adminDb, {
        adminUserId,
        targetUserId,
        amount: numAmount,
        reason,
        referenceId,
      });
      const debtText =
        penaltyResult.debtAfter > 0
          ? ` Wallet balance: 🪙 ${penaltyResult.balanceAfter} (Debt: 🪙 ${penaltyResult.debtAfter}).`
          : ` New balance: 🪙 ${penaltyResult.balanceAfter}.`;

      return NextResponse.json({
        ...penaltyResult,
        message: `Applied verified penalty of ${numAmount} coins.${debtText}`,
      });
    }

    const txResult = await adminDb.runTransaction(async (transaction) => {
      const userRef = adminDb.collection('users').doc(targetUserId);
      const userDoc = await transaction.get(userRef);

      if (!userDoc.exists) {
        throw new WalletOperationError('User not found', 404, 'USER_NOT_FOUND');
      }

      const now = Date.now();
      const userData = userDoc.data()!;
      const prevBalance = Number(userData.balance || 0);
      let newBalance = prevBalance;
      let creditMeta: ReturnType<typeof applyWalletCredit> | null = null;

      if (action === 'ADD') {
        creditMeta = applyWalletCredit(prevBalance, numAmount);
        newBalance = creditMeta.balanceAfter;
      } else if (action === 'DEDUCT') {
        if (prevBalance < numAmount) {
          throw new WalletOperationError(
            'User has insufficient available balance to deduct. Use Verified Penalty for negative/debt deductions.',
            400,
            'INSUFFICIENT_BALANCE'
          );
        }
        newBalance = Number((prevBalance - numAmount).toFixed(2));
      }

      // Update user balance
      transaction.update(userRef, { balance: newBalance });

      // Create a ledger log for the coin transaction
      const txRef = adminDb.collection('coinTransactions').doc();
      const refId = referenceId ? String(referenceId).trim() : `TXN_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const baseDesc = String(reason || '').trim() || (action === 'ADD' ? 'Wallet Credit Bonus' : 'Wallet Debit Adjustment');
      const fullDesc =
        creditMeta && creditMeta.debtRecovered > 0
          ? `${baseDesc} (Debt recovered: 🪙${creditMeta.debtRecovered}, Available: 🪙${creditMeta.netCreditedToAvailable})`
          : baseDesc;

      transaction.set(txRef, {
        id: txRef.id,
        userId: targetUserId,
        amount: action === 'ADD' ? numAmount : -numAmount,
        balanceBefore: prevBalance,
        balanceAfter: newBalance,
        ...(creditMeta
          ? {
            debtBefore: creditMeta.debtBefore,
            debtAfter: creditMeta.debtAfter,
            debtRecovered: creditMeta.debtRecovered,
            netCreditedToAvailable: creditMeta.netCreditedToAvailable,
          }
          : {}),
        type: action === 'ADD' ? 'BONUS' : 'ADJUSTMENT',
        status: 'COMPLETED',
        referenceId: refId,
        adminId: adminUserId,
        description: fullDesc,
        createdAt: now,
      });

      return {
        balanceBefore: prevBalance,
        balanceAfter: newBalance,
        debtRecovered: creditMeta?.debtRecovered ?? 0,
      };
    });

    const extraMsg =
      txResult.debtRecovered > 0
        ? ` Recovered 🪙 ${txResult.debtRecovered} debt. New balance: 🪙 ${txResult.balanceAfter}.`
        : '';

    return NextResponse.json({
      success: true,
      ...txResult,
      message: `Successfully ${action === 'ADD' ? 'added' : 'deducted'} ${amount} coins.${extraMsg}`,
    });
  } catch (error: any) {
    console.error('Admin Balance Adjustment Error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof WalletOperationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: error.message || 'Failed to adjust balance' },
      { status: 500 }
    );
  }
}
