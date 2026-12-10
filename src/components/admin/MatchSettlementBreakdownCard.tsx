"use client";

import type { MatchSettlementDisplayDetails } from "@/lib/utils/fee";

function formatCoins(value: number): string {
  const num = Number(value || 0);
  return Number.isInteger(num) ? `₹${num}` : `₹${num.toFixed(2)}`;
}

export function MatchSettlementBreakdownCard({
  details,
  compact = false,
}: {
  details: MatchSettlementDisplayDetails;
  compact?: boolean;
}) {
  return (
    <div className="bg-[#0a0a0f] border border-gray-800 rounded-lg p-3 sm:p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-800/80 pb-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
          Settlement &amp; Fee Breakdown
        </span>
        <span className="text-[11px] font-bold px-2 py-0.5 rounded border border-neon-purple/40 bg-neon-purple/10 text-neon-purple">
          Status: {details.settlementStatus}
        </span>
      </div>

      <div className={`grid gap-2 ${compact ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3"}`}>
        <div className="bg-[#14141e] border border-gray-800/80 rounded-md px-2.5 py-2">
          <div className="text-[10px] text-gray-400">Total Match Pool</div>
          <div className="text-xs sm:text-sm font-bold text-white">{formatCoins(details.poolAmount)}</div>
        </div>

        <div className="bg-[#14141e] border border-gray-800/80 rounded-md px-2.5 py-2">
          <div className="text-[10px] text-gray-400">Platform Fee ({details.feePercent}%)</div>
          <div className="text-xs sm:text-sm font-bold text-neon-pink">
            {formatCoins(details.originalPlatformFee)}
          </div>
        </div>

        <div className="bg-[#14141e] border border-gray-800/80 rounded-md px-2.5 py-2">
          <div className="text-[10px] text-gray-400">Winner&apos;s Prize</div>
          <div className="text-xs sm:text-sm font-bold text-green-400">{formatCoins(details.winnerPrize)}</div>
        </div>

        <div className="bg-[#14141e] border border-gray-800/80 rounded-md px-2.5 py-2">
          <div className="text-[10px] text-gray-400">Winner Extra Winning</div>
          <div className="text-xs sm:text-sm font-bold text-neon-cyan">
            {formatCoins(details.winnerExtraWinningAmount)}
          </div>
        </div>

        <div className="bg-[#14141e] border border-gray-800/80 rounded-md px-2.5 py-2">
          <div className="text-[10px] text-gray-400">
            Referral Paid ({details.referralCommissionPercent}%)
          </div>
          <div className="text-xs sm:text-sm font-bold text-amber-300">
            {details.referralCommissionAmount > 0
              ? `- ${formatCoins(details.referralCommissionAmount)}`
              : formatCoins(0)}
          </div>
        </div>

        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-md px-2.5 py-2 col-span-2 sm:col-span-1">
          <div className="text-[10px] text-emerald-300 font-semibold">
            Final Platform Fee After Referral Deduction
          </div>
          <div className="text-xs sm:text-sm font-black text-emerald-400">
            {formatCoins(details.finalPlatformFee)}
          </div>
        </div>
      </div>
    </div>
  );
}
