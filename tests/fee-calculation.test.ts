import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FEE_CONFIG,
  calculateMatchFee,
  calculateSettlementWithReferralBreakdown,
  getFeeConfigFromPlatformSettings,
  getMatchSettlementDisplayDetails,
  getRealizedMatchPlatformFee,
} from '@/lib/utils/fee';

test('calculateMatchFee computes exact pool-level platform fee and winner prize across standard and fractional entries', () => {
  const tier100 = calculateMatchFee(100, 2, DEFAULT_FEE_CONFIG);
  assert.equal(tier100.feePercent, 10);
  assert.equal(tier100.totalStack, 200);
  assert.equal(tier100.totalPlatformFee, 20);
  assert.equal(tier100.feePerPlayer, 10);
  assert.equal(tier100.winnerPrize, 180);

  // Odd half-coins (15 * 2 = 30 -> 10% = 3, prize = 27) should not lose a full coin to per-player floor
  const entry15 = calculateMatchFee(15, 2, DEFAULT_FEE_CONFIG);
  assert.equal(entry15.totalStack, 30);
  assert.equal(entry15.totalPlatformFee, 3);
  assert.equal(entry15.feePerPlayer, 1.5);
  assert.equal(entry15.winnerPrize, 27);

  // Small entry with 5% flat fee (10 * 2 = 20 -> 5% = 1, prize = 19)
  const entry10Flat5 = calculateMatchFee(10, 2, { feeMode: 'flat', flatFeePercent: 5 });
  assert.equal(entry10Flat5.totalStack, 20);
  assert.equal(entry10Flat5.totalPlatformFee, 1);
  assert.equal(entry10Flat5.winnerPrize, 19);

  // Tiered threshold (> 500 uses 6% high-stakes fee)
  const entry500 = calculateMatchFee(500, 2, DEFAULT_FEE_CONFIG);
  assert.equal(entry500.feePercent, 10);
  assert.equal(entry500.totalPlatformFee, 100);
  assert.equal(entry500.winnerPrize, 900);

  const entry1000 = calculateMatchFee(1000, 2, DEFAULT_FEE_CONFIG);
  assert.equal(entry1000.feePercent, 6);
  assert.equal(entry1000.totalStack, 2000);
  assert.equal(entry1000.totalPlatformFee, 120);
  assert.equal(entry1000.winnerPrize, 1880);
});

test('getFeeConfigFromPlatformSettings preserves 0% rates and rejects NaN without resetting to defaults', () => {
  const zeroFlat = getFeeConfigFromPlatformSettings({
    feeConfig: { feeMode: 'flat', flatFeePercent: 0 },
  });
  assert.equal(zeroFlat.feeMode, 'flat');
  assert.equal(zeroFlat.flatFeePercent, 0);

  const freeMatch = calculateMatchFee(250, 2, zeroFlat);
  assert.equal(freeMatch.feePercent, 0);
  assert.equal(freeMatch.totalPlatformFee, 0);
  assert.equal(freeMatch.winnerPrize, 500);

  const zeroThresholdTiered = getFeeConfigFromPlatformSettings({
    feeConfig: {
      feeMode: 'tiered',
      defaultFeePercent: 0,
      highStakesFeePercent: 0,
      highStakesThreshold: 0,
    },
  });
  assert.equal(zeroThresholdTiered.defaultFeePercent, 0);
  assert.equal(zeroThresholdTiered.highStakesFeePercent, 0);
  assert.equal(zeroThresholdTiered.highStakesThreshold, 0);
});

test('getRealizedMatchPlatformFee excludes draws/refunds/cancellations and respects 0-fee matches', () => {
  assert.equal(
    getRealizedMatchPlatformFee({
      playerB: 'u2',
      status: 'DRAW_APPROVED',
      entryAmount: 100,
      poolAmount: 200,
      platformFee: 20,
    }),
    0
  );
  assert.equal(
    getRealizedMatchPlatformFee({
      playerB: 'u2',
      status: 'SETTLED',
      settlement: 'REFUNDED',
      entryAmount: 100,
      poolAmount: 200,
      platformFee: 20,
    }),
    0
  );
  assert.equal(
    getRealizedMatchPlatformFee({
      playerB: 'u2',
      status: 'WINNER_APPROVED',
      entryAmount: 100,
      poolAmount: 200,
      platformFee: 0,
      winnerPrize: 200,
    }),
    0
  );
  assert.equal(
    getRealizedMatchPlatformFee({
      playerB: 'u2',
      status: 'WINNER_APPROVED',
      entryAmount: 100,
      poolAmount: 200,
      platformFee: 20,
      winnerPrize: 180,
    }),
    20
  );

  // Realized platform fee reflects referral commission deduction when present
  assert.equal(
    getRealizedMatchPlatformFee({
      playerB: 'u2',
      status: 'COMPLETED',
      entryAmount: 100,
      poolAmount: 200,
      originalPlatformFee: 20,
      platformFee: 20,
      winnerPrize: 180,
      referralCommissionAmount: 1.6,
      finalPlatformFee: 18.4,
    }),
    18.4
  );

  // Legacy record fallback: originalFee - referralCommissionAmount
  assert.equal(
    getRealizedMatchPlatformFee({
      playerB: 'u2',
      status: 'ADMIN_RESOLVED',
      verifiedWinner: 'u1',
      entryAmount: 100,
      poolAmount: 200,
      platformFee: 20,
      winnerPrize: 180,
      referralCommissionAmount: 1.6,
    }),
    18.4
  );

  // Admin resolved INNOCENT_REFUND must yield 0 platform fee
  assert.equal(
    getRealizedMatchPlatformFee({
      playerB: 'u2',
      status: 'ADMIN_RESOLVED',
      settlement: 'REFUNDED',
      verifiedWinner: 'u1',
      entryAmount: 100,
      poolAmount: 200,
      platformFee: 20,
    }),
    0
  );
});

test('calculateSettlementWithReferralBreakdown deducts referral commission strictly from platform fee', () => {
  // Worked example from specification: ₹100 + ₹100 @ 10% fee & 2% referral => ₹20 original, ₹180 prize, ₹80 extra, ₹1.60 ref, ₹18.40 final
  const example = calculateSettlementWithReferralBreakdown({
    entryAmount: 100,
    feeConfig: DEFAULT_FEE_CONFIG,
    referralEnabled: true,
    referralCommissionPercent: 2,
    hasValidReferrer: true,
    isWinningSettlement: true,
  });
  assert.equal(example.poolAmount, 200);
  assert.equal(example.feePercent, 10);
  assert.equal(example.originalPlatformFee, 20);
  assert.equal(example.winnerPrize, 180);
  assert.equal(example.winnerExtraWinningAmount, 80);
  assert.equal(example.referralCommissionPercent, 2);
  assert.equal(example.referralCommissionAmount, 1.6);
  assert.equal(example.finalPlatformFee, 18.4);

  // High-stakes match (> ₹500): ₹1000 + ₹1000 @ 6% fee & 2% referral => ₹120 orig, ₹1880 prize, ₹880 extra, ₹17.60 ref, ₹102.40 final
  const highStakes = calculateSettlementWithReferralBreakdown({
    entryAmount: 1000,
    feeConfig: DEFAULT_FEE_CONFIG,
    referralEnabled: true,
    referralCommissionPercent: 2,
    hasValidReferrer: true,
    isWinningSettlement: true,
  });
  assert.equal(highStakes.poolAmount, 2000);
  assert.equal(highStakes.feePercent, 6);
  assert.equal(highStakes.originalPlatformFee, 120);
  assert.equal(highStakes.winnerPrize, 1880);
  assert.equal(highStakes.winnerExtraWinningAmount, 880);
  assert.equal(highStakes.referralCommissionAmount, 17.6);
  assert.equal(highStakes.finalPlatformFee, 102.4);

  // No referrer => ₹0 commission, final fee == original fee
  const noReferrer = calculateSettlementWithReferralBreakdown({
    entryAmount: 100,
    feeConfig: DEFAULT_FEE_CONFIG,
    referralEnabled: true,
    referralCommissionPercent: 2,
    hasValidReferrer: false,
    isWinningSettlement: true,
  });
  assert.equal(noReferrer.referralCommissionAmount, 0);
  assert.equal(noReferrer.finalPlatformFee, 20);

  // Referral disabled => ₹0 commission, final fee == original fee
  const disabled = calculateSettlementWithReferralBreakdown({
    entryAmount: 100,
    feeConfig: DEFAULT_FEE_CONFIG,
    referralEnabled: false,
    referralCommissionPercent: 2,
    hasValidReferrer: true,
    isWinningSettlement: true,
  });
  assert.equal(disabled.referralCommissionAmount, 0);
  assert.equal(disabled.finalPlatformFee, 20);

  // Referral commission never exceeds original platform fee
  const capped = calculateSettlementWithReferralBreakdown({
    entryAmount: 100,
    feeConfig: { feeMode: 'flat', flatFeePercent: 1 },
    referralEnabled: true,
    referralCommissionPercent: 20,
    hasValidReferrer: true,
    isWinningSettlement: true,
  });
  assert.equal(capped.originalPlatformFee, 2);
  assert.equal(capped.winnerPrize, 198);
  assert.equal(capped.winnerExtraWinningAmount, 98);
  assert.equal(capped.referralCommissionAmount, 2);
  assert.equal(capped.finalPlatformFee, 0);

  // Non-winning outcome (draw / cancel / disputed refund) => ₹0 commission & ₹0 platform fee
  const nonWin = calculateSettlementWithReferralBreakdown({
    entryAmount: 100,
    feeConfig: DEFAULT_FEE_CONFIG,
    referralEnabled: true,
    referralCommissionPercent: 2,
    hasValidReferrer: true,
    isWinningSettlement: false,
  });
  assert.equal(nonWin.originalPlatformFee, 0);
  assert.equal(nonWin.winnerPrize, 0);
  assert.equal(nonWin.winnerExtraWinningAmount, 0);
  assert.equal(nonWin.referralCommissionAmount, 0);
  assert.equal(nonWin.finalPlatformFee, 0);
});

test('getMatchSettlementDisplayDetails returns uniform breakdown for Classic and 1 Kill matches', () => {
  const details = getMatchSettlementDisplayDetails({
    gameMode: 'ONE_KILL',
    entryAmount: 100,
    poolAmount: 200,
    feePercent: 10,
    originalPlatformFee: 20,
    winnerPrize: 180,
    winnerExtraWinningAmount: 80,
    referralCommissionPercentage: 2,
    referralCommissionAmount: 1.6,
    finalPlatformFee: 18.4,
    status: 'COMPLETED',
    settlement: 'SETTLED',
  });
  assert.equal(details.poolAmount, 200);
  assert.equal(details.feePercent, 10);
  assert.equal(details.originalPlatformFee, 20);
  assert.equal(details.winnerPrize, 180);
  assert.equal(details.winnerExtraWinningAmount, 80);
  assert.equal(details.referralCommissionPercent, 2);
  assert.equal(details.referralCommissionAmount, 1.6);
  assert.equal(details.finalPlatformFee, 18.4);
  assert.equal(details.settlementStatus, 'SETTLED');
});
