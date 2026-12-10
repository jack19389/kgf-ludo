import { NextRequest, NextResponse } from 'next/server';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { PhonePeProvider } from '@/lib/payments/phonepe';
import { applyWalletCredit } from '@/lib/wallet/balance';

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const checksum = req.headers.get('X-VERIFY') || '';
    
    const phonePe = new PhonePeProvider();
    
    // Only skip checksum verification for local mock development. In production
    // builds the webhook is always authenticated, so PAYMENT_MODE=mock cannot
    // be used to self-confirm payments.
    const allowMockWebhook =
      process.env.PAYMENT_MODE === 'mock' && process.env.NODE_ENV !== 'production';
    if (!allowMockWebhook) {
      if (!phonePe.verifyChecksum(rawBody, checksum)) {
        return NextResponse.json({ error: 'Invalid checksum' }, { status: 400 });
      }
    }

    const payload = JSON.parse(Buffer.from(JSON.parse(rawBody).response, 'base64').toString('utf-8'));
    const { merchantTransactionId, code, amount, providerReferenceId } = payload;

    // Secure Firestore Transaction for Idempotent Balance Update
    await adminDb.runTransaction(async (transaction) => {
      const paymentRef = adminDb.collection('payments').doc(merchantTransactionId);
      const paymentDoc = await transaction.get(paymentRef);

      if (!paymentDoc.exists) {
        throw new Error('Payment not found');
      }

      const paymentData = paymentDoc.data()!;
      
      // Idempotency check
      if (paymentData.status === 'SUCCESS' || paymentData.status === 'FAILED') {
        return; // Already processed
      }

      const userRef = adminDb.collection('users').doc(paymentData.userId);
      const userDoc = await transaction.get(userRef);
      
      if (!userDoc.exists) {
        throw new Error('User not found');
      }

      const userData = userDoc.data()!;

      if (code === 'PAYMENT_SUCCESS') {
        const coinsToAdd = paymentData.coins;
        const creditCalc = applyWalletCredit(userData.balance, coinsToAdd);

        // 1. Update User Balance
        transaction.update(userRef, { balance: creditCalc.balanceAfter });

        // 2. Create Transaction Ledger Entry
        const ledgerRef = adminDb.collection('coinTransactions').doc();
        transaction.set(ledgerRef, {
          id: ledgerRef.id,
          userId: paymentData.userId,
          type: 'DEPOSIT',
          amount: coinsToAdd,
          balanceBefore: creditCalc.balanceBefore,
          balanceAfter: creditCalc.balanceAfter,
          debtBefore: creditCalc.debtBefore,
          debtAfter: creditCalc.debtAfter,
          debtRecovered: creditCalc.debtRecovered,
          netCreditedToAvailable: creditCalc.netCreditedToAvailable,
          referenceId: merchantTransactionId,
          description:
            creditCalc.debtRecovered > 0
              ? `PhonePe Deposit - ${merchantTransactionId} (Debt recovered: 🪙${creditCalc.debtRecovered})`
              : `PhonePe Deposit - ${merchantTransactionId}`,
          createdAt: Date.now()
        });

        // 3. Mark Payment as Success
        transaction.update(paymentRef, {
          status: 'SUCCESS',
          verifiedAt: Date.now(),
          providerTransactionId: providerReferenceId
        });

      } else {
        // Mark Payment as Failed
        transaction.update(paymentRef, {
          status: 'FAILED',
          verifiedAt: Date.now(),
          failureReason: code
        });
      }
    });

    return NextResponse.json({ success: true });

  } catch (error) {
    console.error('Webhook processing error:', error);
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
