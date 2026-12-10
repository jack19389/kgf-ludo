export interface FeeConfig {
  feeMode?: 'tiered' | 'flat';
  flatFeePercent?: number;
  defaultFeePercent?: number; // Base fee % when <= highStakesThreshold (default 10)
  highStakesFeePercent?: number; // Fee % when > highStakesThreshold (default 6)
  highStakesThreshold?: number; // Threshold in coins (default 500)
}

export const DEFAULT_FEE_CONFIG: Required<FeeConfig> = {
  feeMode: 'tiered',
  flatFeePercent: 10,
  defaultFeePercent: 10,
  highStakesFeePercent: 6,
  highStakesThreshold: 500
};

function toFiniteNumberOrFallback(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

function clampFeePercent(percent: number): number {
  return Math.max(0, Math.min(50, percent));
}

export function normalizeFeeConfig(config?: FeeConfig | null): Required<FeeConfig> {
  if (!config || typeof config !== 'object') {
    return { ...DEFAULT_FEE_CONFIG };
  }

  return {
    feeMode: config.feeMode === 'flat' ? 'flat' : 'tiered',
    flatFeePercent: clampFeePercent(
      toFiniteNumberOrFallback(config.flatFeePercent, DEFAULT_FEE_CONFIG.flatFeePercent)
    ),
    defaultFeePercent: clampFeePercent(
      toFiniteNumberOrFallback(config.defaultFeePercent, DEFAULT_FEE_CONFIG.defaultFeePercent)
    ),
    highStakesFeePercent: clampFeePercent(
      toFiniteNumberOrFallback(config.highStakesFeePercent, DEFAULT_FEE_CONFIG.highStakesFeePercent)
    ),
    highStakesThreshold: Math.max(
      0,
      toFiniteNumberOrFallback(config.highStakesThreshold, DEFAULT_FEE_CONFIG.highStakesThreshold)
    ),
  };
}

export function calculateMatchFee(
  entryFee: number,
  playerCount: number = 2,
  config?: FeeConfig | null
) {
  const validEntryFee = Math.max(0, toFiniteNumberOrFallback(entryFee, 0));
  const validPlayers = Math.max(1, Math.floor(toFiniteNumberOrFallback(playerCount, 2)));
  const normalized = normalizeFeeConfig(config);

  const feePercent =
    normalized.feeMode === 'flat'
      ? normalized.flatFeePercent
      : validEntryFee <= normalized.highStakesThreshold
        ? normalized.defaultFeePercent
        : normalized.highStakesFeePercent;

  const feeRate = feePercent / 100;
  const totalStack = validEntryFee * validPlayers;
  // Compute fee on total match pool so fractional percentages (e.g. 10% of 30 = 3, 6% of 20 = 1)
  // don't round away to 0 before multiplying across players, while guarding JS float drift.
  const totalPlatformFee = Math.floor(Number(((totalStack * feePercent) / 100).toFixed(6)));
  const winnerPrize = Math.max(0, totalStack - totalPlatformFee);
  const feePerPlayer = Number((totalPlatformFee / validPlayers).toFixed(2));

  return {
    entryFee: validEntryFee,
    playerCount: validPlayers,
    feeRate,
    feePercent,
    feePerPlayer,
    totalStack,
    totalPlatformFee,
    winnerPrize,
    feeRuleVersion: normalized.feeMode === 'flat' ? 'flat-v1' : 'entry-fee-tier-v1'
  };
}

export function getFeeConfigFromPlatformSettings(settings?: any): Required<FeeConfig> {
  if (!settings || !settings.feeConfig) {
    return { ...DEFAULT_FEE_CONFIG };
  }
  return normalizeFeeConfig(settings.feeConfig);
}

export function roundCurrency2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Number(value.toFixed(2));
}

export interface SettlementWithReferralParams {
  entryAmount: number;
  playerCount?: number;
  feeConfig?: FeeConfig | null;
  feePercentOverride?: number | null;
  poolAmountOverride?: number | null;
  originalPlatformFeeOverride?: number | null;
  winnerPrizeOverride?: number | null;
  referralEnabled: boolean;
  referralCommissionPercent: number;
  hasValidReferrer: boolean;
  isWinningSettlement: boolean;
}

export interface SettlementWithReferralBreakdown {
  entryAmount: number;
  poolAmount: number;
  feePercent: number;
  originalPlatformFee: number;
  winnerPrize: number;
  winnerExtraWinningAmount: number;
  referralEnabled: boolean;
  referralCommissionPercent: number;
  referralCommissionAmount: number;
  finalPlatformFee: number;
}

/**
 * Calculates the full match settlement breakdown:
 * 1. Total match pool
 * 2. Original platform fee from pool
 * 3. Winner prize (pool - original fee)
 * 4. Winner extra winning amount (winner prize - entry amount)
 * 5. Referral commission (% of extra winning amount, capped at original platform fee)
 * 6. Final platform fee (original platform fee - referral commission)
 */
export function calculateSettlementWithReferralBreakdown(
  params: SettlementWithReferralParams
): SettlementWithReferralBreakdown {
  const validEntry = Math.max(0, toFiniteNumberOrFallback(params.entryAmount, 0));
  const calculated = calculateMatchFee(validEntry, params.playerCount ?? 2, params.feeConfig);

  const poolAmount =
    typeof params.poolAmountOverride === 'number' &&
      Number.isFinite(params.poolAmountOverride) &&
      params.poolAmountOverride >= 0
      ? roundCurrency2(params.poolAmountOverride)
      : calculated.totalStack;

  const validReferralPercent = Math.max(
    0,
    Math.min(50, toFiniteNumberOrFallback(params.referralCommissionPercent, 0))
  );

  if (!params.isWinningSettlement) {
    return {
      entryAmount: validEntry,
      poolAmount,
      feePercent:
        typeof params.feePercentOverride === 'number' && Number.isFinite(params.feePercentOverride)
          ? clampFeePercent(params.feePercentOverride)
          : calculated.feePercent,
      originalPlatformFee: 0,
      winnerPrize: 0,
      winnerExtraWinningAmount: 0,
      referralEnabled: Boolean(params.referralEnabled),
      referralCommissionPercent: validReferralPercent,
      referralCommissionAmount: 0,
      finalPlatformFee: 0,
    };
  }

  const originalPlatformFee =
    typeof params.originalPlatformFeeOverride === 'number' &&
      Number.isFinite(params.originalPlatformFeeOverride) &&
      params.originalPlatformFeeOverride >= 0
      ? roundCurrency2(params.originalPlatformFeeOverride)
      : calculated.totalPlatformFee;

  const winnerPrize =
    typeof params.winnerPrizeOverride === 'number' &&
      Number.isFinite(params.winnerPrizeOverride) &&
      params.winnerPrizeOverride >= 0
      ? roundCurrency2(params.winnerPrizeOverride)
      : Math.max(0, roundCurrency2(poolAmount - originalPlatformFee));

  const feePercent =
    typeof params.feePercentOverride === 'number' && Number.isFinite(params.feePercentOverride)
      ? clampFeePercent(params.feePercentOverride)
      : poolAmount > 0 && params.originalPlatformFeeOverride != null
        ? clampFeePercent(roundCurrency2((originalPlatformFee / poolAmount) * 100))
        : calculated.feePercent;

  const winnerExtraWinningAmount = Math.max(0, roundCurrency2(winnerPrize - validEntry));

  const rawReferralCommission =
    params.referralEnabled &&
      params.hasValidReferrer &&
      winnerExtraWinningAmount > 0 &&
      validReferralPercent > 0
      ? roundCurrency2(winnerExtraWinningAmount * (validReferralPercent / 100))
      : 0;

  // Never deduct more referral commission than the original platform fee
  const referralCommissionAmount = Math.min(rawReferralCommission, originalPlatformFee);
  const finalPlatformFee = Math.max(
    0,
    roundCurrency2(originalPlatformFee - referralCommissionAmount)
  );

  return {
    entryAmount: validEntry,
    poolAmount,
    feePercent,
    originalPlatformFee,
    winnerPrize,
    winnerExtraWinningAmount,
    referralEnabled: Boolean(params.referralEnabled),
    referralCommissionPercent: validReferralPercent,
    referralCommissionAmount,
    finalPlatformFee,
  };
}

export interface MatchSettlementDisplayDetails {
  entryAmount: number;
  poolAmount: number;
  feePercent: number;
  originalPlatformFee: number;
  winnerPrize: number;
  winnerExtraWinningAmount: number;
  referralCommissionPercent: number;
  referralCommissionAmount: number;
  finalPlatformFee: number;
  settlementStatus: string;
}

/**
 * Extracts normalized settlement metrics for Admin UI tables, detail views, and CSV exports.
 * Works consistently across Ludo Classic and 1 Kill Ludo matches (including legacy records).
 */
export function getMatchSettlementDisplayDetails(
  match: any,
  defaultReferralPercent: number = 2
): MatchSettlementDisplayDetails {
  const entryAmount = Math.max(0, toFiniteNumberOrFallback(match?.entryAmount ?? match?.entryFee, 0));
  const poolAmount =
    typeof match?.poolAmount === 'number' && Number.isFinite(match.poolAmount)
      ? Math.max(0, match.poolAmount)
      : typeof match?.pool === 'number' && Number.isFinite(match.pool)
        ? Math.max(0, match.pool)
        : entryAmount * 2;

  const status = String(match?.status || 'PENDING');
  const settlement = String(match?.settlement || match?.settlementStatus || '');
  const outcome = String(match?.outcome || '');
  const settlementStatus = settlement || status || 'PENDING';

  const isNonWinning =
    status === 'CANCELLED' ||
    status === 'REJECTED' ||
    status === 'DRAW_APPROVED' ||
    settlement === 'REFUNDED' ||
    settlement === 'REJECTED' ||
    outcome === 'DRAW';

  if (isNonWinning) {
    const configuredFeePercent =
      typeof match?.feePercent === 'number' && Number.isFinite(match.feePercent)
        ? match.feePercent
        : 0;
    return {
      entryAmount,
      poolAmount,
      feePercent: configuredFeePercent,
      originalPlatformFee: 0,
      winnerPrize: 0,
      winnerExtraWinningAmount: 0,
      referralCommissionPercent:
        typeof match?.referralCommissionPercentage === 'number' &&
          Number.isFinite(match.referralCommissionPercentage)
          ? match.referralCommissionPercentage
          : 0,
      referralCommissionAmount: 0,
      finalPlatformFee: 0,
      settlementStatus,
    };
  }

  const storedOriginalFee =
    typeof match?.originalPlatformFee === 'number' && Number.isFinite(match.originalPlatformFee)
      ? Math.max(0, match.originalPlatformFee)
      : typeof match?.platformFee === 'number' && Number.isFinite(match.platformFee)
        ? Math.max(0, match.platformFee)
        : null;

  const storedWinnerPrize =
    typeof match?.winnerPrize === 'number' && Number.isFinite(match.winnerPrize)
      ? Math.max(0, match.winnerPrize)
      : typeof match?.prizePool === 'number' && Number.isFinite(match.prizePool)
        ? Math.max(0, match.prizePool)
        : null;

  const originalPlatformFee =
    storedOriginalFee !== null
      ? storedOriginalFee
      : storedWinnerPrize !== null
        ? Math.max(0, roundCurrency2(poolAmount - storedWinnerPrize))
        : 0;

  const winnerPrize =
    storedWinnerPrize !== null
      ? storedWinnerPrize
      : Math.max(0, roundCurrency2(poolAmount - originalPlatformFee));

  const feePercent =
    typeof match?.feePercent === 'number' && Number.isFinite(match.feePercent)
      ? clampFeePercent(match.feePercent)
      : poolAmount > 0 && originalPlatformFee > 0
        ? clampFeePercent(roundCurrency2((originalPlatformFee / poolAmount) * 100))
        : 0;

  const winnerExtraWinningAmount =
    typeof match?.winnerExtraWinningAmount === 'number' &&
      Number.isFinite(match.winnerExtraWinningAmount)
      ? Math.max(0, match.winnerExtraWinningAmount)
      : Math.max(0, roundCurrency2(winnerPrize - entryAmount));

  const rawReferralPaid =
    typeof match?.referralCommissionAmount === 'number' &&
      Number.isFinite(match.referralCommissionAmount)
      ? Math.max(0, match.referralCommissionAmount)
      : 0;
  const referralCommissionAmount = Math.min(rawReferralPaid, originalPlatformFee);

  const referralCommissionPercent =
    typeof match?.referralCommissionPercentage === 'number' &&
      Number.isFinite(match.referralCommissionPercentage)
      ? Math.max(0, match.referralCommissionPercentage)
      : referralCommissionAmount > 0 && winnerExtraWinningAmount > 0
        ? roundCurrency2((referralCommissionAmount / winnerExtraWinningAmount) * 100)
        : defaultReferralPercent;

  const finalPlatformFee =
    typeof match?.finalPlatformFee === 'number' && Number.isFinite(match.finalPlatformFee)
      ? Math.max(0, roundCurrency2(match.finalPlatformFee))
      : Math.max(0, roundCurrency2(originalPlatformFee - referralCommissionAmount));

  return {
    entryAmount,
    poolAmount,
    feePercent,
    originalPlatformFee,
    winnerPrize,
    winnerExtraWinningAmount,
    referralCommissionPercent,
    referralCommissionAmount,
    finalPlatformFee,
    settlementStatus,
  };
}

/**
 * Computes realized net platform fee earned from a match record (after referral commission
 * deduction) for Admin dashboards/analytics. Returns 0 for draws, refunds, cancelled,
 * rejected, or incomplete matches.
 */
export function getRealizedMatchPlatformFee(match: any): number {
  if (!match || !match.playerB || match.temporaryMatchmakingOnly) {
    return 0;
  }

  const status = String(match.status || '');
  const settlement = String(match.settlement || match.settlementStatus || '');
  const outcome = String(match.outcome || '');

  if (
    status === 'CANCELLED' ||
    status === 'REJECTED' ||
    status === 'DRAW_APPROVED' ||
    settlement === 'REFUNDED' ||
    settlement === 'REJECTED' ||
    outcome === 'DRAW'
  ) {
    return 0;
  }

  const isSettledWinning =
    status === 'COMPLETED' ||
    status === 'SETTLED' ||
    status === 'WINNER_APPROVED' ||
    (status === 'ADMIN_RESOLVED' &&
      Boolean(match.verifiedWinner) &&
      match.verifiedWinner !== 'DRAW');

  if (!isSettledWinning) {
    return 0;
  }

  if (typeof match.finalPlatformFee === 'number' && Number.isFinite(match.finalPlatformFee)) {
    return Math.max(0, roundCurrency2(match.finalPlatformFee));
  }

  const referralDeducted =
    typeof match.referralCommissionAmount === 'number' &&
      Number.isFinite(match.referralCommissionAmount)
      ? Math.max(0, match.referralCommissionAmount)
      : 0;

  let originalFee: number | null = null;
  if (typeof match.originalPlatformFee === 'number' && Number.isFinite(match.originalPlatformFee)) {
    originalFee = Math.max(0, match.originalPlatformFee);
  } else if (typeof match.commission === 'number' && Number.isFinite(match.commission)) {
    originalFee = Math.max(0, match.commission);
  } else if (typeof match.platformFee === 'number' && Number.isFinite(match.platformFee)) {
    originalFee = Math.max(0, match.platformFee);
  } else {
    const entry = toFiniteNumberOrFallback(match.entryAmount ?? match.entryFee, 0);
    const pool =
      typeof match.poolAmount === 'number' && Number.isFinite(match.poolAmount)
        ? match.poolAmount
        : entry * 2;
    const prize = toFiniteNumberOrFallback(match.winnerPrize ?? match.prizePool, NaN);
    if (Number.isFinite(prize)) {
      originalFee = Math.max(0, pool - prize);
    }
  }

  if (originalFee === null) {
    return 0;
  }

  return Math.max(0, roundCurrency2(originalFee - Math.min(referralDeducted, originalFee)));
}
