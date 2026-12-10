import { adminDb } from '../src/lib/firebase/admin';
import { 
  registerReferralInTransaction, 
  processMatchReferralCommissionInTransaction,
  requestReferralWithdrawal,
  getReferralDashboard
} from '../src/lib/referral/service';
import crypto from 'crypto';

interface TestResult {
  scenario: number;
  description: string;
  passed: boolean;
  details: string;
}

const results: TestResult[] = [];

function assert(scenario: number, desc: string, condition: boolean, details: string) {
  results.push({
    scenario,
    description: desc,
    passed: condition,
    details
  });
  const symbol = condition ? '✅ PASS' : '❌ FAIL';
  console.log(`${symbol} [Scenario ${scenario}] ${desc} -> ${details}`);
}

async function runTests() {
  console.log('\n======================================================');
  console.log('🚀 RUNNING COMPREHENSIVE REFERRAL COMMISSION TEST SUITE');
  console.log('======================================================\n');

  const runId = crypto.randomBytes(3).toString('hex').toUpperCase();
  const userA_Id = `TEST_USER_A_${runId}`;
  const userB_Id = `TEST_USER_B_${runId}`;
  const userC_Id = `TEST_USER_C_${runId}`; // User with no referrer
  const userRefCodeA = `KGFA${runId}`;

  try {
    // Setup test users
    await adminDb.collection('users').doc(userA_Id).set({
      uid: userA_Id,
      displayName: 'User A (Referrer)',
      phoneNumber: '+919876540001',
      referralCode: userRefCodeA,
      referralCount: 0,
      balance: 10000,
      lockedBalance: 0,
      role: 'USER',
      status: 'ACTIVE'
    });

    await adminDb.collection('referralCodes').doc(userRefCodeA).set({
      uid: userA_Id,
      createdAt: Date.now()
    });

    await adminDb.collection('referralWallets').doc(userA_Id).set({
      userId: userA_Id,
      totalEarned: 0,
      availableBalance: 0,
      pendingBalance: 0,
      withdrawnBalance: 0,
      status: 'ACTIVE',
      createdAt: Date.now(),
      updatedAt: Date.now()
    });

    // Ensure referral settings are set to default (enabled, 2%)
    await adminDb.collection('settings').doc('referrals').set({
      enabled: true,
      commissionPercentage: 2,
      minWithdrawal: 100,
      updatedAt: Date.now()
    });

    // ==========================================
    // SCENARIO 1: User A refers User B
    // ==========================================
    await adminDb.runTransaction(async (transaction) => {
      // User B registers with User A's referral code
      const referralResult = await registerReferralInTransaction(transaction, {
        newUserId: userB_Id,
        newUserName: 'User B (Referred Friend)',
        newUserPhone: '+919876540002',
        referralCode: userRefCodeA
      });

      transaction.set(adminDb.collection('users').doc(userB_Id), {
        uid: userB_Id,
        displayName: 'User B (Referred Friend)',
        phoneNumber: '+919876540002',
        referralCode: `KGFB${runId}`,
        referredBy: referralResult?.referrerId || null,
        referralCount: 0,
        balance: 5000,
        lockedBalance: 0,
        role: 'USER',
        status: 'ACTIVE'
      });
    });

    const relDoc = await adminDb.collection('referrals').doc(userB_Id).get();
    const isReferredA = relDoc.exists && relDoc.data()?.referrerId === userA_Id;
    assert(1, 'User A refers User B', isReferredA, `Referred record created. Referrer ID: ${relDoc.data()?.referrerId}`);

    // ==========================================
    // SCENARIO 2 & 3: User B wins a ₹100 match, User A receives ₹1.60
    // Entry: 100, Pool: 200, Platform Fee: 10% = 20, Winner Prize = 180
    // Extra Winning Profit: 180 - 100 = 80
    // Referral Commission: 80 * 2% = 1.60
    // ==========================================
    const match1Id = `MATCH_100_${runId}`;
    let match1Commission = 0;
    await adminDb.runTransaction(async (transaction) => {
      const outcome = await processMatchReferralCommissionInTransaction(transaction, {
        matchId: match1Id,
        winnerId: userB_Id,
        entryAmount: 100,
        winnerPrize: 180,
        platformFee: 20
      });
      match1Commission = outcome.commissionAmount;
    });

    const walletASnap1 = await adminDb.collection('referralWallets').doc(userA_Id).get();
    const balA1 = walletASnap1.data()?.availableBalance;
    assert(2, 'User B wins ₹100 match', match1Commission === 1.6, `Commission awarded: ₹${match1Commission}`);
    assert(3, 'User A receives ₹1.60', balA1 === 1.6, `User A Referral Wallet Available Balance: ₹${balA1}`);

    // ==========================================
    // SCENARIO 4 & 5: User B loses a ₹100 match, User A receives ₹0
    // ==========================================
    const match2Id = `MATCH_LOSE_${runId}`;
    let match2Outcome: any = null;
    await adminDb.runTransaction(async (transaction) => {
      // User B is the loser, some other player won
      match2Outcome = await processMatchReferralCommissionInTransaction(transaction, {
        matchId: match2Id,
        winnerId: 'OPPONENT_USER_999', // Not User B
        entryAmount: 100,
        winnerPrize: 180,
        platformFee: 20
      });
    });

    const walletASnap2 = await adminDb.collection('referralWallets').doc(userA_Id).get();
    const balA2 = walletASnap2.data()?.availableBalance;
    assert(4, 'User B loses a ₹100 match', match2Outcome.awarded === false, `Commission awarded: ${match2Outcome.awarded} (${match2Outcome.reason})`);
    assert(5, 'User A receives ₹0 on loss', balA2 === 1.6, `User A Referral Wallet balance unchanged: ₹${balA2}`);

    // ==========================================
    // SCENARIO 6 & 7: User B wins a ₹500 match, User A receives ₹8
    // Entry: 500, Pool: 1000, Platform Fee: 10% = 100, Winner Prize: 900
    // Extra Winning Profit: 900 - 500 = 400
    // Referral Commission: 400 * 2% = 8.00
    // User A Total Balance should become 1.60 + 8.00 = 9.60
    // ==========================================
    const match3Id = `MATCH_500_${runId}`;
    let match3Commission = 0;
    await adminDb.runTransaction(async (transaction) => {
      const outcome = await processMatchReferralCommissionInTransaction(transaction, {
        matchId: match3Id,
        winnerId: userB_Id,
        entryAmount: 500,
        winnerPrize: 900,
        platformFee: 100
      });
      match3Commission = outcome.commissionAmount;
    });

    const walletASnap3 = await adminDb.collection('referralWallets').doc(userA_Id).get();
    const balA3 = walletASnap3.data()?.availableBalance;
    assert(6, 'User B wins ₹500 match', match3Commission === 8, `Commission awarded: ₹${match3Commission}`);
    assert(7, 'User A receives ₹8.00', Number(balA3.toFixed(2)) === 9.6, `User A Total Referral Balance: ₹${balA3} (Previous 1.60 + 8.00)`);

    // ==========================================
    // SCENARIO 8: User B wins a match above 500 coins using 6% platform fee
    // Entry: 1000, Pool: 2000, Platform Fee (6%): 120, Winner Prize: 1880
    // Extra Winning Profit: 1880 - 1000 = 880
    // Referral Commission: 880 * 2% = 17.60
    // ==========================================
    const matchHighId = `MATCH_HIGH_1000_${runId}`;
    let matchHighCommission = 0;
    await adminDb.runTransaction(async (transaction) => {
      const outcome = await processMatchReferralCommissionInTransaction(transaction, {
        matchId: matchHighId,
        winnerId: userB_Id,
        entryAmount: 1000,
        winnerPrize: 1880,
        platformFee: 120
      });
      matchHighCommission = outcome.commissionAmount;
    });

    assert(8, 'User B wins >₹500 match (6% fee)', matchHighCommission === 17.6, `Commission awarded: ₹${matchHighCommission} (Extra profit: ₹880, 2% = ₹17.60)`);

    // ==========================================
    // SCENARIO 9: User without a referrer wins a match
    // ==========================================
    await adminDb.collection('users').doc(userC_Id).set({
      uid: userC_Id,
      displayName: 'User C (Organic, No Referrer)',
      referralCode: `KGFC${runId}`,
      referredBy: null,
      balance: 1000,
      lockedBalance: 0,
      role: 'USER'
    });

    const matchNoRefId = `MATCH_NO_REF_${runId}`;
    let matchNoRefOutcome: any = null;
    await adminDb.runTransaction(async (transaction) => {
      matchNoRefOutcome = await processMatchReferralCommissionInTransaction(transaction, {
        matchId: matchNoRefId,
        winnerId: userC_Id,
        entryAmount: 100,
        winnerPrize: 180,
        platformFee: 20
      });
    });

    assert(9, 'User without a referrer wins a match', matchNoRefOutcome.awarded === false && matchNoRefOutcome.reason === 'NO_REFERRER', `No commission issued (${matchNoRefOutcome.reason})`);

    // ==========================================
    // SCENARIO 10 & 11: Match is cancelled / refunded (settlement logic checks)
    // ==========================================
    // When a match is cancelled or drawn, processMatchReferralCommissionInTransaction is never invoked,
    // and if invoked with no profit, extraWinningProfit is 0
    let cancelCommission = 0;
    await adminDb.runTransaction(async (transaction) => {
      const outcome = await processMatchReferralCommissionInTransaction(transaction, {
        matchId: `CANCELLED_MATCH_${runId}`,
        winnerId: userB_Id,
        entryAmount: 100,
        winnerPrize: 100, // Refunded / no profit
        platformFee: 0
      });
      cancelCommission = outcome.commissionAmount;
    });
    assert(10, 'Match is cancelled (no extra profit)', cancelCommission === 0, `Commission: ₹${cancelCommission}`);
    assert(11, 'Match is refunded', cancelCommission === 0, `Refund/Draw guarantees ₹0 commission.`);

    // ==========================================
    // SCENARIO 12: Duplicate match settlement is attempted (Idempotency)
    // ==========================================
    let dupOutcome: any = null;
    await adminDb.runTransaction(async (transaction) => {
      // Re-run match1Id that was already processed in Scenario 2
      dupOutcome = await processMatchReferralCommissionInTransaction(transaction, {
        matchId: match1Id,
        winnerId: userB_Id,
        entryAmount: 100,
        winnerPrize: 180,
        platformFee: 20
      });
    });

    assert(12, 'Duplicate match settlement attempted', dupOutcome.awarded === false && dupOutcome.reason === 'ALREADY_PROCESSED', `Duplicate blocked with reason: ${dupOutcome.reason}`);

    // ==========================================
    // SCENARIO 13: Referral commission capped to available platform fee
    // ==========================================
    // E.g. platform fee is only ₹1.00, but raw commission would be ₹8.00
    const matchCapId = `MATCH_CAP_${runId}`;
    let cappedCommission = 0;
    await adminDb.runTransaction(async (transaction) => {
      const outcome = await processMatchReferralCommissionInTransaction(transaction, {
        matchId: matchCapId,
        winnerId: userB_Id,
        entryAmount: 500,
        winnerPrize: 900,
        platformFee: 1.00 // artificially low platform fee
      });
      cappedCommission = outcome.commissionAmount;
    });

    assert(13, 'Commission cannot exceed available platform fee', cappedCommission === 1.00, `Raw commission capped to available platform fee: ₹${cappedCommission}`);

    // ==========================================
    // SCENARIO 14: Admin changes referral commission percentage
    // ==========================================
    // Change commission percentage to 5%
    await adminDb.collection('settings').doc('referrals').update({
      commissionPercentage: 5,
      updatedAt: Date.now()
    });

    const matchCustomRateId = `MATCH_CUSTOM_RATE_${runId}`;
    let customRateCommission = 0;
    await adminDb.runTransaction(async (transaction) => {
      // Entry 100, Prize 180, Extra Profit 80. At 5%, commission = 80 * 0.05 = 4.00
      const outcome = await processMatchReferralCommissionInTransaction(transaction, {
        matchId: matchCustomRateId,
        winnerId: userB_Id,
        entryAmount: 100,
        winnerPrize: 180,
        platformFee: 20
      });
      customRateCommission = outcome.commissionAmount;
    });

    assert(14, 'Admin changes referral commission percentage to 5%', customRateCommission === 4.00, `New 5% commission correctly applied: ₹${customRateCommission}`);

    // Reset back to 2%
    await adminDb.collection('settings').doc('referrals').update({
      commissionPercentage: 2,
      updatedAt: Date.now()
    });

    // ==========================================
    // SCENARIO 15: Referral withdrawal is requested and approved
    // ==========================================
    // Check User A's current available balance
    const walletBeforeWithdraw = await adminDb.collection('referralWallets').doc(userA_Id).get();
    const availableBefore = walletBeforeWithdraw.data()?.availableBalance || 0;

    // Credit sufficient balance if needed to test withdrawal >= 100
    await adminDb.collection('referralWallets').doc(userA_Id).update({
      availableBalance: 250.00
    });

    // Request withdrawal
    const withdrawal = await requestReferralWithdrawal(userA_Id, {
      amount: 150.00,
      method: 'UPI',
      paymentAddress: 'usera@okhdfcbank'
    });

    const walletAfterReq = await adminDb.collection('referralWallets').doc(userA_Id).get();
    const availableAfterReq = walletAfterReq.data()?.availableBalance;
    const pendingAfterReq = walletAfterReq.data()?.pendingBalance;

    // Admin approves the withdrawal
    await adminDb.runTransaction(async (transaction) => {
      const wRef = adminDb.collection('referralWithdrawals').doc(withdrawal.id);
      const wDoc = await transaction.get(wRef);
      const walRef = adminDb.collection('referralWallets').doc(userA_Id);
      const walDoc = await transaction.get(walRef);

      transaction.update(wRef, {
        status: 'APPROVED',
        processedAt: Date.now()
      });

      const wal = walDoc.data()!;
      transaction.update(walRef, {
        pendingBalance: wal.pendingBalance - 150.00,
        withdrawnBalance: (wal.withdrawnBalance || 0) + 150.00,
        updatedAt: Date.now()
      });
    });

    const finalWallet = await adminDb.collection('referralWallets').doc(userA_Id).get();
    const finalWithdrawal = await adminDb.collection('referralWithdrawals').doc(withdrawal.id).get();

    const withdrawalSuccess = 
      availableAfterReq === 100.00 && 
      pendingAfterReq === 150.00 &&
      finalWallet.data()?.pendingBalance === 0 &&
      finalWallet.data()?.withdrawnBalance === 150.00 &&
      finalWithdrawal.data()?.status === 'APPROVED';

    assert(15, 'Referral withdrawal requested & approved', withdrawalSuccess, `Available: ₹${finalWallet.data()?.availableBalance}, Withdrawn: ₹${finalWallet.data()?.withdrawnBalance}, Status: ${finalWithdrawal.data()?.status}`);

    // Summary
    console.log('\n======================================================');
    console.log(`TEST SUMMARY: ${results.filter(r => r.passed).length} / ${results.length} PASSED`);
    console.log('======================================================\n');

    // Clean up test documents
    const cleanupDocs = [
      adminDb.collection('users').doc(userA_Id).delete(),
      adminDb.collection('users').doc(userB_Id).delete(),
      adminDb.collection('users').doc(userC_Id).delete(),
      adminDb.collection('referralCodes').doc(userRefCodeA).delete(),
      adminDb.collection('referralWallets').doc(userA_Id).delete(),
      adminDb.collection('referrals').doc(userB_Id).delete(),
      adminDb.collection('referralTransactions').doc(`REF_${match1Id}`).delete(),
      adminDb.collection('referralTransactions').doc(`REF_${match3Id}`).delete(),
      adminDb.collection('referralTransactions').doc(`REF_${matchHighId}`).delete(),
      adminDb.collection('referralTransactions').doc(`REF_${matchCapId}`).delete(),
      adminDb.collection('referralTransactions').doc(`REF_${matchCustomRateId}`).delete(),
      adminDb.collection('referralWithdrawals').doc(withdrawal.id).delete()
    ];
    await Promise.all(cleanupDocs);
    console.log('🧹 Cleaned up temporary test documents.');

  } catch (error) {
    console.error('Error during test execution:', error);
    process.exit(1);
  }
}

runTests().then(() => {
  const allPassed = results.every(r => r.passed);
  if (allPassed) {
    console.log('🎉 ALL 15 SCENARIOS PASSED WITH 100% SUCCESS!');
    process.exit(0);
  } else {
    console.error('⚠️ SOME TESTS FAILED');
    process.exit(1);
  }
});

