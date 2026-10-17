export function calculateMatchFee(entryFee: number, playerCount: number = 2) {
  const feeRate = entryFee <= 500 ? 0.10 : 0.06;
  const feePerPlayer = Math.floor(entryFee * feeRate);
  
  const totalStack = entryFee * playerCount;
  const totalPlatformFee = feePerPlayer * playerCount;
  const winnerPrize = totalStack - totalPlatformFee;

  return {
    entryFee,
    playerCount,
    feeRate,
    feePercent: feeRate * 100,
    feePerPlayer,
    totalStack,
    totalPlatformFee,
    winnerPrize,
    feeRuleVersion: "entry-fee-tier-v1"
  };
}
