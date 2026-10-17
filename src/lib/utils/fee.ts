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

export function calculateMatchFee(
  entryFee: number, 
  playerCount: number = 2, 
  config?: FeeConfig | null
) {
  const validEntryFee = Math.max(0, Number(entryFee) || 0);
  let feePercent = 10;
  
  if (config?.feeMode === 'flat' && typeof config.flatFeePercent === 'number') {
    feePercent = Math.max(0, Math.min(50, config.flatFeePercent));
  } else {
    const threshold = config?.highStakesThreshold ?? DEFAULT_FEE_CONFIG.highStakesThreshold;
    const baseFee = config?.defaultFeePercent ?? DEFAULT_FEE_CONFIG.defaultFeePercent;
    const highStakesFee = config?.highStakesFeePercent ?? DEFAULT_FEE_CONFIG.highStakesFeePercent;
    
    feePercent = validEntryFee <= threshold ? baseFee : highStakesFee;
    feePercent = Math.max(0, Math.min(50, feePercent));
  }
  
  const feeRate = feePercent / 100;
  const feePerPlayer = Math.floor(validEntryFee * feeRate);
  
  const totalStack = validEntryFee * playerCount;
  const totalPlatformFee = feePerPlayer * playerCount;
  const winnerPrize = totalStack - totalPlatformFee;

  return {
    entryFee: validEntryFee,
    playerCount,
    feeRate,
    feePercent,
    feePerPlayer,
    totalStack,
    totalPlatformFee,
    winnerPrize,
    feeRuleVersion: config?.feeMode === 'flat' ? "flat-v1" : "entry-fee-tier-v1"
  };
}

export function getFeeConfigFromPlatformSettings(settings?: any): FeeConfig {
  if (!settings || !settings.feeConfig) {
    return DEFAULT_FEE_CONFIG;
  }
  return {
    feeMode: settings.feeConfig.feeMode || DEFAULT_FEE_CONFIG.feeMode,
    flatFeePercent: Number(settings.feeConfig.flatFeePercent) || DEFAULT_FEE_CONFIG.flatFeePercent,
    defaultFeePercent: Number(settings.feeConfig.defaultFeePercent) || DEFAULT_FEE_CONFIG.defaultFeePercent,
    highStakesFeePercent: Number(settings.feeConfig.highStakesFeePercent) || DEFAULT_FEE_CONFIG.highStakesFeePercent,
    highStakesThreshold: Number(settings.feeConfig.highStakesThreshold) || DEFAULT_FEE_CONFIG.highStakesThreshold
  };
}

