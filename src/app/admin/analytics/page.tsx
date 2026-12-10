"use client";

import { useState, useEffect } from "react";
import { 
  LineChart, 
  IndianRupee, 
  Users, 
  Swords, 
  TrendingUp, 
  Wallet, 
  ArrowDownLeft, 
  ArrowUpRight, 
  Trophy, 
  AlertOctagon, 
  RefreshCcw, 
  PieChart, 
  BarChart3, 
  Calendar 
} from "lucide-react";
import { db } from "@/lib/firebase/config";
import { collection, query, where, getDocs, onSnapshot, getCountFromServer } from "firebase/firestore";
import { getRealizedMatchPlatformFee } from "@/lib/utils/fee";

export default function AdminAnalyticsPage() {
  const [loading, setLoading] = useState(true);
  const [timeRange, setTimeRange] = useState<"7D" | "30D" | "ALL">("ALL");

  const [metrics, setMetrics] = useState({
    totalUsers: 0,
    newUsersPeriod: 0,
    totalDeposits: 0,
    totalWithdrawals: 0,
    netCashflow: 0,
    platformRevenue: 0,
    totalMatches: 0,
    completedMatches: 0,
    activeMatches: 0,
    disputedMatches: 0,
    totalWalletCoins: 0,
    totalWinnings: 0
  });

  const [stakeBreakdown, setStakeBreakdown] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!db) return;
    setLoading(true);

    const loadAnalytics = async () => {
      try {
        const now = Date.now();
        const cutoff = timeRange === "7D" 
          ? now - 7 * 24 * 60 * 60 * 1000 
          : timeRange === "30D" 
          ? now - 30 * 24 * 60 * 60 * 1000 
          : 0;

        // 1. Fetch Users
        const usersSnap = await getDocs(collection(db, "users"));
        let totalUsers = 0;
        let newUsersPeriod = 0;
        let totalWalletCoins = 0;

        usersSnap.forEach((doc) => {
          totalUsers++;
          const data = doc.data();
          totalWalletCoins += Number(data.balance || 0);
          if (data.createdAt && data.createdAt >= cutoff) {
            newUsersPeriod++;
          }
        });

        // 2. Fetch Payment Requests (Deposits)
        const paymentsSnap = await getDocs(collection(db, "paymentRequests"));
        let totalDeposits = 0;

        paymentsSnap.forEach((doc) => {
          const data = doc.data();
          const isPaid = data.status === "VERIFIED" || data.status === "COMPLETED" || data.status === "PAID";
          const timestamp = data.verifiedAt || data.createdAt || 0;
          if (isPaid && (cutoff === 0 || timestamp >= cutoff)) {
            totalDeposits += Number(data.paymentAmount || data.requestedCoins || 0);
          }
        });

        // 3. Fetch Withdrawal Requests
        const withdrawSnap = await getDocs(collection(db, "withdrawRequests"));
        let totalWithdrawals = 0;

        withdrawSnap.forEach((doc) => {
          const data = doc.data();
          const isApproved = data.status === "APPROVED" || data.status === "COMPLETED";
          const timestamp = data.processedAt || data.createdAt || 0;
          if (isApproved && (cutoff === 0 || timestamp >= cutoff)) {
            totalWithdrawals += Number(data.amount || 0);
          }
        });

        // 4. Fetch Matches & Platform Commission
        const matchesSnap = await getDocs(collection(db, "matches"));
        let totalMatches = 0;
        let completedMatches = 0;
        let activeMatches = 0;
        let disputedMatches = 0;
        let platformRevenue = 0;
        let totalWinnings = 0;
        const stakes: Record<string, number> = { "10": 0, "50": 0, "100": 0, "250+": 0 };

        matchesSnap.forEach((doc) => {
          const data = doc.data();
          if (!data.playerB || data.temporaryMatchmakingOnly) {
            return;
          }
          totalMatches++;
          const entry = Number(data.entryAmount || data.entryFee || 0);

          if (
            data.status === "WAITING_FOR_PLAYER" ||
            data.status === "MATCH_READY" ||
            data.status === "WAITING_FOR_ROOM_CODE" ||
            data.status === "ROOM_CODE_SUBMITTED" ||
            data.status === "PLAYING" ||
            data.status === "RESULT_PENDING" ||
            data.status === "WAITING" ||
            data.status === "ROOM_READY"
          ) {
            activeMatches++;
          } else if (data.status === "DISPUTED") {
            disputedMatches++;
          } else if (data.status === "COMPLETED" || data.status === "SETTLED" || data.status === "WINNER_APPROVED" || data.status === "DRAW_APPROVED") {
            completedMatches++;
            const fee = getRealizedMatchPlatformFee(data);
            platformRevenue += fee;
            if (
              data.status !== "DRAW_APPROVED" &&
              data.settlement !== "REFUNDED" &&
              data.outcome !== "DRAW"
            ) {
              totalWinnings += Number(data.winnerPrize ?? data.prizePool ?? 0);
            }
          }

          // Stakes breakdown
          if (entry <= 10) stakes["10"] = (stakes["10"] || 0) + 1;
          else if (entry <= 50) stakes["50"] = (stakes["50"] || 0) + 1;
          else if (entry <= 100) stakes["100"] = (stakes["100"] || 0) + 1;
          else stakes["250+"] = (stakes["250+"] || 0) + 1;
        });

        setStakeBreakdown(stakes);
        setMetrics({
          totalUsers,
          newUsersPeriod,
          totalDeposits,
          totalWithdrawals,
          netCashflow: totalDeposits - totalWithdrawals,
          platformRevenue,
          totalMatches,
          completedMatches,
          activeMatches,
          disputedMatches,
          totalWalletCoins,
          totalWinnings
        });

      } catch (err) {
        console.error("Error loading analytics:", err);
      } finally {
        setLoading(false);
      }
    };

    loadAnalytics();
  }, [timeRange]);

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-7xl mx-auto space-y-6 sm:space-y-8">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-800 pb-5 sm:pb-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white flex items-center gap-2.5 sm:gap-3">
            <LineChart className="text-neon-purple shrink-0" size={28} /> 
            <span>Platform Analytics</span>
          </h2>
          <p className="text-gray-400 mt-1 text-xs sm:text-sm">
            Live real-time financial overview, gaming liquidity, and platform performance.
          </p>
        </div>

        {/* Time Filter */}
        <div className="flex bg-[#14141e] border border-gray-800 p-1.5 rounded-xl text-xs w-full sm:w-auto overflow-x-auto no-scrollbar">
          {[
            { id: "7D", label: "Last 7 Days" },
            { id: "30D", label: "Last 30 Days" },
            { id: "ALL", label: "All Time" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTimeRange(t.id as any)}
              className={`flex-1 sm:flex-none whitespace-nowrap px-3.5 py-2 sm:py-1.5 rounded-lg font-bold transition-all ${
                timeRange === t.id
                  ? "bg-neon-purple text-white shadow-md shadow-purple-500/20"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      {/* KPI Cards Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
        
        {/* Card 1: Platform Net Commission */}
        <div className="bg-[#14141e] border border-gray-800 p-4 sm:p-6 rounded-2xl relative overflow-hidden group shadow-xl">
          <div className="absolute top-0 right-0 w-32 h-32 bg-neon-purple/10 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500" />
          <p className="text-gray-400 text-[11px] sm:text-xs uppercase tracking-wider font-bold mb-1 relative">Platform Commission</p>
          <p className="text-xl sm:text-3xl font-black text-white relative">
            {loading ? "..." : `₹${metrics.platformRevenue.toLocaleString()}`}
          </p>
          <div className="flex items-center gap-1.5 mt-3 sm:mt-4 text-[11px] sm:text-xs text-neon-purple relative font-semibold">
            <Trophy size={14} className="shrink-0" /> <span>Earned from fees</span>
          </div>
        </div>

        {/* Card 2: Net Deposits */}
        <div className="bg-[#14141e] border border-emerald-900/40 p-4 sm:p-6 rounded-2xl relative overflow-hidden group shadow-xl">
          <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500" />
          <p className="text-emerald-400 text-[11px] sm:text-xs uppercase tracking-wider font-bold mb-1 relative">Total Deposits</p>
          <p className="text-xl sm:text-3xl font-black text-emerald-400 relative">
            {loading ? "..." : `₹${metrics.totalDeposits.toLocaleString()}`}
          </p>
          <div className="flex items-center gap-1.5 mt-3 sm:mt-4 text-[11px] sm:text-xs text-gray-400 relative">
            <ArrowDownLeft size={14} className="text-emerald-400 shrink-0" /> <span>Verified coin deposits</span>
          </div>
        </div>

        {/* Card 3: Total Matches */}
        <div className="bg-[#14141e] border border-cyan-900/40 p-4 sm:p-6 rounded-2xl relative overflow-hidden group shadow-xl">
          <div className="absolute top-0 right-0 w-32 h-32 bg-cyan-500/10 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500" />
          <p className="text-cyan-400 text-[11px] sm:text-xs uppercase tracking-wider font-bold mb-1 relative">Total Matches</p>
          <p className="text-xl sm:text-3xl font-black text-cyan-400 relative">
            {loading ? "..." : metrics.totalMatches.toLocaleString()}
          </p>
          <div className="flex items-center gap-1.5 mt-3 sm:mt-4 text-[11px] sm:text-xs text-gray-400 relative">
            <Swords size={14} className="text-cyan-400 shrink-0" /> <span>{metrics.completedMatches} finished</span>
          </div>
        </div>

        {/* Card 4: Registered Players */}
        <div className="bg-[#14141e] border border-gray-800 p-4 sm:p-6 rounded-2xl relative overflow-hidden group shadow-xl">
          <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/10 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500" />
          <p className="text-gray-400 text-[11px] sm:text-xs uppercase tracking-wider font-bold mb-1 relative">Total Players</p>
          <p className="text-xl sm:text-3xl font-black text-white relative">
            {loading ? "..." : metrics.totalUsers.toLocaleString()}
          </p>
          <div className="flex items-center gap-1.5 mt-3 sm:mt-4 text-[11px] sm:text-xs text-green-400 relative font-semibold">
            <Users size={14} className="shrink-0" /> <span>{metrics.newUsersPeriod} new in period</span>
          </div>
        </div>

      </div>

      {/* Visual Analytics Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        
        {/* Cashflow & Financial Liquidity */}
        <div className="bg-[#14141e] border border-gray-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="flex items-center justify-between border-b border-gray-800 pb-4">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <Wallet className="text-emerald-400" size={20} />
              Financial Liquidity & Cash Flow
            </h3>
            <span className="text-xs text-gray-500 font-mono">Real-time</span>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-400">Total Inflow (Deposits)</span>
                <span className="font-mono font-bold text-emerald-400">₹{metrics.totalDeposits.toLocaleString()}</span>
              </div>
              <div className="w-full bg-gray-800 h-2.5 rounded-full overflow-hidden">
                <div 
                  className="bg-emerald-500 h-full rounded-full transition-all duration-1000"
                  style={{ width: metrics.totalDeposits > 0 ? "100%" : "0%" }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-400">Total Outflow (Withdrawals Paid)</span>
                <span className="font-mono font-bold text-pink-400">₹{metrics.totalWithdrawals.toLocaleString()}</span>
              </div>
              <div className="w-full bg-gray-800 h-2.5 rounded-full overflow-hidden">
                <div 
                  className="bg-pink-500 h-full rounded-full transition-all duration-1000"
                  style={{ 
                    width: metrics.totalDeposits > 0 
                      ? `${Math.min(100, Math.round((metrics.totalWithdrawals / metrics.totalDeposits) * 100))}%` 
                      : "0%" 
                  }}
                />
              </div>
            </div>

            <div className="pt-4 border-t border-gray-800/80 grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="bg-[#0a0a0f] p-3.5 rounded-xl border border-gray-800">
                <p className="text-xs text-gray-400 font-semibold">Net Retention (Inflow - Outflow)</p>
                <p className={`text-xl font-black font-mono mt-1 ${metrics.netCashflow >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                  {metrics.netCashflow >= 0 ? `+ ₹${metrics.netCashflow.toLocaleString()}` : `- ₹${Math.abs(metrics.netCashflow).toLocaleString()}`}
                </p>
              </div>

              <div className="bg-[#0a0a0f] p-3.5 rounded-xl border border-gray-800">
                <p className="text-xs text-gray-400 font-semibold">Player Wallet Balance Liability</p>
                <p className="text-xl font-black font-mono text-yellow-400 mt-1">
                  🪙 {metrics.totalWalletCoins.toLocaleString()}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Match Economics & Activity */}
        <div className="bg-[#14141e] border border-gray-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="flex items-center justify-between border-b border-gray-800 pb-4">
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              <BarChart3 className="text-cyan-400" size={20} />
              Match Distribution by Entry Fee
            </h3>
            <span className="text-xs text-gray-500 font-mono">Live Matches</span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {[
              { stake: "₹10 Matches", count: stakeBreakdown["10"] || 0, color: "text-blue-400", bar: "bg-blue-500" },
              { stake: "₹50 Matches", count: stakeBreakdown["50"] || 0, color: "text-purple-400", bar: "bg-purple-500" },
              { stake: "₹100 Matches", count: stakeBreakdown["100"] || 0, color: "text-pink-400", bar: "bg-pink-500" },
              { stake: "₹250+ Matches", count: stakeBreakdown["250+"] || 0, color: "text-yellow-400", bar: "bg-yellow-500" },
            ].map((s) => (
              <div key={s.stake} className="bg-[#0a0a0f] p-4 rounded-xl border border-gray-800">
                <p className="text-xs text-gray-400 font-semibold">{s.stake}</p>
                <p className={`text-2xl font-black mt-1 ${s.color}`}>{s.count}</p>
                <div className="w-full bg-gray-800 h-1.5 rounded-full mt-2 overflow-hidden">
                  <div 
                    className={`${s.bar} h-full rounded-full`}
                    style={{ 
                      width: metrics.totalMatches > 0 
                        ? `${Math.round((s.count / metrics.totalMatches) * 100)}%` 
                        : "0%" 
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-gray-800 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="bg-[#0a0a0f] p-2.5 rounded-lg border border-gray-800">
              <span className="text-gray-400">Playing Live:</span>
              <p className="font-bold text-cyan-400 text-sm mt-0.5">{metrics.activeMatches}</p>
            </div>
            <div className="bg-[#0a0a0f] p-2.5 rounded-lg border border-gray-800">
              <span className="text-gray-400">Completed:</span>
              <p className="font-bold text-emerald-400 text-sm mt-0.5">{metrics.completedMatches}</p>
            </div>
            <div className="bg-[#0a0a0f] p-2.5 rounded-lg border border-gray-800">
              <span className="text-gray-400">Disputed:</span>
              <p className="font-bold text-red-400 text-sm mt-0.5">{metrics.disputedMatches}</p>
            </div>
          </div>
        </div>

      </div>

    </div>
  );
}
