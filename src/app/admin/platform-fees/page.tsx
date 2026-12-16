"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownUp,
  BarChart3,
  Calendar,
  CheckCircle2,
  Download,
  Filter,
  Flame,
  Gamepad2,
  IndianRupee,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";
import {
  DatePresetFilter,
  FeeSortOrder,
  MonthlyPlatformFeeRow,
  PlatformFeeEarningRecord,
  PlatformFeeSummary,
  buildMonthlyPlatformFeeReport,
  filterAndSortPlatformFeeRecords,
  formatInrCurrency,
  formatIstDateKeyLabel,
  generateMonthlyReportCsv,
  generatePlatformFeeHistoryCsv,
} from "@/lib/admin/platformFees";

interface ApiResponse {
  summary: PlatformFeeSummary;
  records: PlatformFeeEarningRecord[];
  monthly: MonthlyPlatformFeeRow[];
  serverNow: number;
}

const DATE_PRESETS: { id: DatePresetFilter; label: string }[] = [
  { id: "ALL", label: "All Time" },
  { id: "TODAY", label: "Today" },
  { id: "YESTERDAY", label: "Yesterday" },
  { id: "LAST_7_DAYS", label: "Last 7 Days" },
  { id: "LAST_30_DAYS", label: "Last 30 Days" },
  { id: "THIS_MONTH", label: "This Month" },
  { id: "PREVIOUS_MONTH", label: "Previous Month" },
  { id: "CUSTOM", label: "Custom Range" },
];

function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function AdminPlatformFeesPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ApiResponse | null>(null);

  // Filters & search state
  const [preset, setPreset] = useState<DatePresetFilter>("ALL");
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [gameModeFilter, setGameModeFilter] = useState<"ALL" | "CLASSIC" | "ONE_KILL">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "SETTLED">("ALL");
  const [sortOrder, setSortOrder] = useState<FeeSortOrder>("newest");

  const loadEarnings = useCallback(
    async (isManual = false) => {
      if (!user) return;
      if (isManual) setRefreshing(true);
      setError(null);
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/platform-fees", {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || "Failed to load platform fee earnings");
        }
        setData(json as ApiResponse);
      } catch (err: any) {
        const msg = err?.message || "Failed to load platform fee earnings";
        setError(msg);
        if (isManual) toast.error(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user]
  );

  useEffect(() => {
    loadEarnings(false);
  }, [loadEarnings]);

  const records = data?.records || [];
  const summary = data?.summary;
  const serverNow = data?.serverNow || Date.now();

  const filteredRecords = useMemo(
    () =>
      filterAndSortPlatformFeeRecords(records, {
        preset,
        selectedDate,
        startDate,
        endDate,
        search,
        gameMode: gameModeFilter,
        status: statusFilter,
        sort: sortOrder,
        nowMs: serverNow,
      }),
    [
      records,
      preset,
      selectedDate,
      startDate,
      endDate,
      search,
      gameModeFilter,
      statusFilter,
      sortOrder,
      serverNow,
    ]
  );

  const filteredTotals = useMemo(() => {
    let original = 0;
    let referral = 0;
    let finalEarned = 0;
    for (const r of filteredRecords) {
      original += r.originalPlatformFee;
      referral += r.referralCommissionDeducted;
      finalEarned += r.finalPlatformFee;
    }
    return {
      count: filteredRecords.length,
      original: Number(original.toFixed(2)),
      referral: Number(referral.toFixed(2)),
      finalEarned: Number(finalEarned.toFixed(2)),
    };
  }, [filteredRecords]);

  // Monthly report respects active date/mode/search filters when filtered, or shows all months cleanly
  const monthlyRows = useMemo(
    () => buildMonthlyPlatformFeeReport(filteredRecords),
    [filteredRecords]
  );

  // Chart ordered chronologically (oldest -> newest) for intuitive left-to-right comparison
  const chartMonths = useMemo(() => [...monthlyRows].reverse(), [monthlyRows]);
  const maxChartFee = useMemo(() => {
    let max = 0;
    for (const m of chartMonths) {
      max = Math.max(max, m.totalOriginalPlatformFee, m.finalPlatformFeeEarned);
    }
    return max > 0 ? max : 1;
  }, [chartMonths]);

  const handlePresetClick = (nextPreset: DatePresetFilter) => {
    setSelectedDate("");
    setPreset(nextPreset);
  };

  const handleSelectSpecificDate = (val: string) => {
    setSelectedDate(val);
    if (val) {
      setPreset("ALL");
    }
  };

  const handleExportDailyCsv = () => {
    const label = selectedDate || preset.toLowerCase();
    const csv = generatePlatformFeeHistoryCsv(filteredRecords);
    downloadCsvFile(`kgf-ludo-daily-fee-report-${label}.csv`, csv);
    toast.success(`Exported ${filteredRecords.length} daily fee records`);
  };

  const handleExportMonthlyCsv = () => {
    const label = selectedDate || preset.toLowerCase();
    const csv = generateMonthlyReportCsv(monthlyRows);
    downloadCsvFile(`kgf-ludo-monthly-fee-report-${label}.csv`, csv);
    toast.success(`Exported ${monthlyRows.length} monthly summary rows`);
  };

  const handleExportAllCsv = () => {
    const targetRecords =
      preset === "ALL" &&
      !selectedDate &&
      !search.trim() &&
      gameModeFilter === "ALL" &&
      statusFilter === "ALL"
        ? records
        : filteredRecords;
    const csv = generatePlatformFeeHistoryCsv(targetRecords);
    downloadCsvFile(`kgf-ludo-platform-fee-history-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    toast.success(`Exported ${targetRecords.length} fee history transactions`);
  };

  const clearFilters = () => {
    setPreset("ALL");
    setSelectedDate("");
    setStartDate("");
    setEndDate("");
    setSearch("");
    setGameModeFilter("ALL");
    setStatusFilter("ALL");
    setSortOrder("newest");
  };

  const hasActiveFilter =
    preset !== "ALL" ||
    Boolean(selectedDate) ||
    Boolean(search.trim()) ||
    gameModeFilter !== "ALL" ||
    statusFilter !== "ALL";

  if (loading) {
    return (
      <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6 animate-pulse">
        <div className="h-10 w-72 bg-white/10 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 bg-[#14141e] border border-gray-800 rounded-2xl" />
          ))}
        </div>
        <div className="h-64 bg-[#14141e] border border-gray-800 rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in duration-300">
      {/* Page Header */}
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#9d4edd]/15 border border-[#9d4edd]/40 text-[#e0b3ff] text-xs font-bold uppercase tracking-wider mb-2">
            <ShieldCheck size={14} className="text-[#00f5d4]" /> Verified Net Revenue (IST • Asia/Kolkata)
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-2.5">
            <IndianRupee className="text-[#00f5d4] shrink-0" size={28} />
            <span>Platform Fee Earnings</span>
          </h2>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            Net platform fee earned per settled match after referral commission deduction (Final Fee = Original Fee − Referral Commission).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => loadEarnings(true)}
            disabled={refreshing}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#14141e] border border-gray-700 hover:border-[#9d4edd] text-gray-200 text-xs sm:text-sm font-bold transition-colors disabled:opacity-50"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin text-[#00f5d4]" : ""} />
            {refreshing ? "Refreshing..." : "Refresh"}
          </button>
          <button
            type="button"
            onClick={handleExportDailyCsv}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#00f5d4]/15 hover:bg-[#00f5d4]/25 border border-[#00f5d4]/40 text-[#00f5d4] text-xs sm:text-sm font-bold transition-colors"
          >
            <Download size={14} /> Export Daily Report (CSV)
          </button>
          <button
            type="button"
            onClick={handleExportMonthlyCsv}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#9d4edd]/20 hover:bg-[#9d4edd]/30 border border-[#9d4edd]/50 text-[#e0b3ff] text-xs sm:text-sm font-bold transition-colors"
          >
            <Download size={14} /> Export Monthly Report (CSV)
          </button>
          <button
            type="button"
            onClick={handleExportAllCsv}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#ff007f]/15 hover:bg-[#ff007f]/25 border border-[#ff007f]/45 text-pink-300 text-xs sm:text-sm font-bold transition-colors"
          >
            <Download size={14} /> Export All Fee History (CSV)
          </button>
        </div>
      </header>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-rose-200 font-medium">{error}</p>
          <button
            type="button"
            onClick={() => loadEarnings(true)}
            className="px-3.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-bold hover:bg-rose-500/30"
          >
            Retry
          </button>
        </div>
      )}

      {/* 1. Earnings Summary Cards */}
      <section aria-label="Earnings Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Today's Platform Fee */}
        <div className="bg-[#14141e] border border-[#00f5d4]/35 rounded-2xl p-5 shadow-[0_0_24px_rgba(0,245,212,0.08)] flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                Today&apos;s Platform Fee
              </p>
              <p className="text-xs text-[#00f5d4] font-semibold mt-0.5">
                {summary?.todayDateLabel || "Today"}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#00f5d4]/15 border border-[#00f5d4]/30 flex items-center justify-center text-[#00f5d4] shrink-0">
              <TrendingUp size={20} />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              {formatInrCurrency(summary?.todayEarnings ?? 0)}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {summary?.todayMatchesCount ?? 0} settled match{(summary?.todayMatchesCount ?? 0) === 1 ? "" : "es"} today
            </p>
          </div>
        </div>

        {/* Yesterday's Platform Fee */}
        <div className="bg-[#14141e] border border-[#9d4edd]/35 rounded-2xl p-5 shadow-[0_0_24px_rgba(157,78,221,0.08)] flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                Yesterday&apos;s Platform Fee
              </p>
              <p className="text-xs text-[#c084fc] font-semibold mt-0.5">
                {summary?.yesterdayDateLabel || "Yesterday"}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#9d4edd]/15 border border-[#9d4edd]/30 flex items-center justify-center text-[#c084fc] shrink-0">
              <Calendar size={20} />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              {formatInrCurrency(summary?.yesterdayEarnings ?? 0)}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {summary?.yesterdayMatchesCount ?? 0} settled match{(summary?.yesterdayMatchesCount ?? 0) === 1 ? "" : "es"} yesterday
            </p>
          </div>
        </div>

        {/* This Month's Platform Fee */}
        <div className="bg-[#14141e] border border-[#ff007f]/35 rounded-2xl p-5 shadow-[0_0_24px_rgba(255,0,127,0.08)] flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                This Month&apos;s Platform Fee
              </p>
              <p className="text-xs text-pink-400 font-semibold mt-0.5">
                {summary?.thisMonthLabel || "Current Month"}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#ff007f]/15 border border-[#ff007f]/35 flex items-center justify-center text-[#ff007f] shrink-0">
              <BarChart3 size={20} />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              {formatInrCurrency(summary?.thisMonthEarnings ?? 0)}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {summary?.thisMonthMatchesCount ?? 0} settled match{(summary?.thisMonthMatchesCount ?? 0) === 1 ? "" : "es"} this month
            </p>
          </div>
        </div>

        {/* Total Platform Fee Earned (Lifetime) */}
        <div className="bg-[#14141e] border border-emerald-500/35 rounded-2xl p-5 shadow-[0_0_24px_rgba(16,185,129,0.08)] flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                Total Platform Fee Earned
              </p>
              <p className="text-xs text-emerald-400 font-semibold mt-0.5">
                Lifetime Net Revenue
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <IndianRupee size={20} />
            </div>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              {formatInrCurrency(summary?.lifetimeEarnings ?? 0)}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {summary?.lifetimeMatchesCount ?? 0} settled • Ref deducted:{" "}
              <span className="text-pink-300 font-semibold">
                {formatInrCurrency(summary?.totalReferralDeducted ?? 0)}
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* 2. Filters, Search & Selected Date Summary */}
      <section className="bg-[#14141e] border border-gray-800 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Filter size={16} className="text-[#9d4edd]" />
            <span>Date Filters &amp; Search</span>
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-xs font-bold text-pink-300 hover:text-white px-2.5 py-1 rounded-lg bg-[#ff007f]/15 border border-[#ff007f]/35 transition-colors"
            >
              <X size={13} /> Reset Filters
            </button>
          )}
        </div>

        {/* Date Presets */}
        <div className="flex flex-wrap gap-2">
          {DATE_PRESETS.map((p) => {
            const active = !selectedDate && preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePresetClick(p.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                  active
                    ? "bg-[#9d4edd]/25 border-[#9d4edd] text-white shadow-[0_0_12px_rgba(157,78,221,0.3)]"
                    : "bg-[#0a0a0f] border-gray-800 text-gray-400 hover:text-white hover:border-gray-700"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {/* Custom Range + Specific Day + Search + Mode + Status + Sort */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
          <div className="xl:col-span-2 relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Match ID or Transaction ID..."
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#9d4edd]"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
              View Specific Date
            </label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => handleSelectSpecificDate(e.target.value)}
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#00f5d4]"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
              Game Mode
            </label>
            <select
              value={gameModeFilter}
              onChange={(e) => setGameModeFilter(e.target.value as any)}
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#9d4edd]"
            >
              <option value="ALL">All Game Modes</option>
              <option value="CLASSIC">Ludo Classic</option>
              <option value="ONE_KILL">1 Kill Ludo</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
              Settlement Status
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#9d4edd]"
            >
              <option value="ALL">All Statuses</option>
              <option value="SETTLED">SETTLED</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
              Sort Order
            </label>
            <button
              type="button"
              onClick={() => setSortOrder((s) => (s === "newest" ? "oldest" : "newest"))}
              className="w-full inline-flex items-center justify-between gap-2 bg-[#0a0a0f] border border-gray-800 hover:border-[#9d4edd] rounded-xl px-3 py-2 text-sm text-white font-semibold"
            >
              <span>{sortOrder === "newest" ? "Newest First" : "Oldest First"}</span>
              <ArrowDownUp size={15} className="text-[#00f5d4]" />
            </button>
          </div>
        </div>

        {!selectedDate && preset === "CUSTOM" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-gray-800/80 max-w-lg">
            <div>
              <label className="block text-[11px] font-bold text-gray-400 mb-1">From Date (IST)</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full bg-[#0a0a0f] border border-gray-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#9d4edd]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-gray-400 mb-1">To Date (IST)</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full bg-[#0a0a0f] border border-gray-800 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-[#9d4edd]"
              />
            </div>
          </div>
        )}

        {/* Active Filter / Selected Date Total Bar */}
        <div className="rounded-xl bg-[#0a0a0f] border border-[#00f5d4]/30 px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
            <span className="font-bold text-white">
              {selectedDate
                ? `Selected Date (${formatIstDateKeyLabel(selectedDate)}):`
                : "Filtered Selection:"}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-gray-300 font-semibold">
              {filteredTotals.count} Settled Match{filteredTotals.count === 1 ? "" : "es"}
            </span>
            <span className="text-gray-400">
              Original Fee:{" "}
              <strong className="text-white">{formatInrCurrency(filteredTotals.original)}</strong>
            </span>
            <span className="text-gray-400">
              Referral Deducted:{" "}
              <strong className="text-pink-300">−{formatInrCurrency(filteredTotals.referral)}</strong>
            </span>
          </div>
          <div className="text-sm sm:text-base font-black text-[#00f5d4]">
            Final Platform Fee Earned: {formatInrCurrency(filteredTotals.finalEarned)}
          </div>
        </div>
      </section>

      {/* 3. Monthly Earnings Report & Chart */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Monthly Chart */}
        <div className="lg:col-span-5 bg-[#14141e] border border-gray-800 rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-lg font-extrabold text-white flex items-center gap-2">
                <BarChart3 size={18} className="text-[#9d4edd]" />
                Monthly Earnings Comparison
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Net platform fee vs referral commissions deducted
              </p>
            </div>
          </div>

          {chartMonths.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-12 text-sm text-gray-500">
              No monthly earnings data for the selected filters.
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-end space-y-4">
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {chartMonths.map((m) => {
                  const netPct = Math.max(
                    3,
                    Math.round((m.finalPlatformFeeEarned / maxChartFee) * 100)
                  );
                  const refPct =
                    m.totalReferralDeducted > 0
                      ? Math.max(2, Math.round((m.totalReferralDeducted / maxChartFee) * 100))
                      : 0;
                  return (
                    <div key={m.monthKey} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-gray-200">{m.monthLabel}</span>
                        <span className="font-extrabold text-[#00f5d4]">
                          {formatInrCurrency(m.finalPlatformFeeEarned)}{" "}
                          <span className="text-gray-400 font-normal">
                            ({m.settledMatchesCount} matches)
                          </span>
                        </span>
                      </div>
                      <div className="h-4 w-full rounded-full bg-[#0a0a0f] border border-gray-800 overflow-hidden flex">
                        <div
                          className="h-full bg-gradient-to-r from-[#9d4edd] to-[#00f5d4] transition-all duration-500"
                          style={{ width: `${netPct}%` }}
                          title={`Final Platform Fee: ${formatInrCurrency(m.finalPlatformFeeEarned)}`}
                        />
                        {refPct > 0 && (
                          <div
                            className="h-full bg-[#ff007f]"
                            style={{ width: `${refPct}%` }}
                            title={`Referral Deducted: ${formatInrCurrency(m.totalReferralDeducted)}`}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-gray-800 text-[11px] text-gray-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-gradient-to-r from-[#9d4edd] to-[#00f5d4]" />
                  Final Platform Fee Earned
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-[#ff007f]" />
                  Referral Commission Deducted
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Monthly Earnings Report Table */}
        <div className="lg:col-span-7 bg-[#14141e] border border-gray-800 rounded-2xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-lg font-extrabold text-white">Monthly Earnings Report</h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Grouped by calendar month (IST) with original fee &amp; referral deductions
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportMonthlyCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#9d4edd]/20 hover:bg-[#9d4edd]/30 border border-[#9d4edd]/40 text-xs font-bold text-[#e0b3ff]"
            >
              <Download size={13} /> CSV
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-gray-800 text-gray-400 text-[11px] uppercase tracking-wider">
                  <th className="py-2.5 pr-3">Month &amp; Year</th>
                  <th className="py-2.5 px-3 text-right">Settled Matches</th>
                  <th className="py-2.5 px-3 text-right">Original Fee</th>
                  <th className="py-2.5 px-3 text-right">Referral Deducted</th>
                  <th className="py-2.5 pl-3 text-right">Final Platform Fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/70">
                {monthlyRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-gray-500">
                      No settled monthly fee records found.
                    </td>
                  </tr>
                ) : (
                  monthlyRows.map((row) => (
                    <tr key={row.monthKey} className="hover:bg-white/[0.02]">
                      <td className="py-3 pr-3 font-bold text-white">{row.monthLabel}</td>
                      <td className="py-3 px-3 text-right text-gray-300 font-semibold">
                        {row.settledMatchesCount}
                      </td>
                      <td className="py-3 px-3 text-right text-gray-300">
                        {formatInrCurrency(row.totalOriginalPlatformFee)}
                      </td>
                      <td className="py-3 px-3 text-right text-pink-300">
                        {row.totalReferralDeducted > 0
                          ? `−${formatInrCurrency(row.totalReferralDeducted)}`
                          : "₹0"}
                      </td>
                      <td className="py-3 pl-3 text-right font-black text-[#00f5d4]">
                        {formatInrCurrency(row.finalPlatformFeeEarned)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 4. Daily Platform Fee History Table */}
      <section className="bg-[#14141e] border border-gray-800 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-lg font-extrabold text-white">Daily Platform Fee History</h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Immutable fee ledger recorded strictly upon verified match settlement (timestamps in IST • Asia/Kolkata).
            </p>
          </div>
          <span className="text-xs font-bold text-gray-400">
            Showing {filteredRecords.length} of {records.length} settled transactions
          </span>
        </div>

        {/* Desktop Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-800 text-gray-400 uppercase tracking-wider text-[11px]">
                <th className="py-3 pr-3">Transaction ID</th>
                <th className="py-3 px-2.5">Match ID</th>
                <th className="py-3 px-2.5">Game Mode</th>
                <th className="py-3 px-2.5 text-right">Entry Amount</th>
                <th className="py-3 px-2.5 text-right">Original Fee</th>
                <th className="py-3 px-2.5 text-right">Referral Deducted</th>
                <th className="py-3 px-2.5 text-right">Final Fee Earned</th>
                <th className="py-3 px-2.5">Winner&apos;s User ID</th>
                <th className="py-3 px-2.5">Settlement Date</th>
                <th className="py-3 px-2.5">Settlement Time</th>
                <th className="py-3 pl-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/70">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-gray-500 text-sm">
                    No settled platform fee transactions match the current filters.
                  </td>
                </tr>
              ) : (
                filteredRecords.map((r) => (
                  <tr key={r.transactionId} className="hover:bg-white/[0.025] transition-colors">
                    <td className="py-3 pr-3 font-mono text-[11px] text-gray-300">
                      {r.transactionId}
                    </td>
                    <td className="py-3 px-2.5 font-mono font-bold text-white">
                      {r.displayMatchId}
                    </td>
                    <td className="py-3 px-2.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          r.gameMode === "ONE_KILL"
                            ? "bg-[#9d4edd]/20 border-[#9d4edd]/45 text-[#e0b3ff]"
                            : "bg-[#00f5d4]/10 border-[#00f5d4]/30 text-[#00f5d4]"
                        }`}
                      >
                        {r.gameMode === "ONE_KILL" ? <Flame size={10} /> : <Gamepad2 size={10} />}
                        {r.gameModeLabel}
                      </span>
                    </td>
                    <td className="py-3 px-2.5 text-right font-semibold text-gray-200">
                      {formatInrCurrency(r.entryAmount)}
                    </td>
                    <td className="py-3 px-2.5 text-right text-gray-300">
                      {formatInrCurrency(r.originalPlatformFee)}
                    </td>
                    <td className="py-3 px-2.5 text-right text-pink-300 font-medium">
                      {r.referralCommissionDeducted > 0
                        ? `−${formatInrCurrency(r.referralCommissionDeducted)}`
                        : "₹0"}
                    </td>
                    <td className="py-3 px-2.5 text-right font-black text-[#00f5d4]">
                      {formatInrCurrency(r.finalPlatformFee)}
                    </td>
                    <td className="py-3 px-2.5">
                      <div className="max-w-[150px]">
                        <p className="font-mono text-[11px] text-gray-300 truncate" title={r.winnerId}>
                          {r.winnerId}
                        </p>
                        {r.winnerName && r.winnerName !== "Player" && (
                          <p className="text-[10px] text-gray-500 truncate">{r.winnerName}</p>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-2.5 text-gray-200 whitespace-nowrap font-medium">
                      {r.settledDateDisplay}
                    </td>
                    <td className="py-3 px-2.5 text-gray-400 whitespace-nowrap">
                      {r.settledTimeDisplay}
                    </td>
                    <td className="py-3 pl-2.5 text-right">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold">
                        <CheckCircle2 size={10} /> {r.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile / Tablet Responsive Cards */}
        <div className="lg:hidden space-y-3">
          {filteredRecords.length === 0 ? (
            <div className="py-10 text-center text-gray-500 text-sm">
              No settled platform fee transactions match the current filters.
            </div>
          ) : (
            filteredRecords.map((r) => (
              <div
                key={r.transactionId}
                className="rounded-xl bg-[#0a0a0f] border border-gray-800 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-bold text-white truncate">
                      {r.displayMatchId}
                    </p>
                    <p className="font-mono text-[10px] text-gray-500 truncate">
                      {r.transactionId}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                      r.gameMode === "ONE_KILL"
                        ? "bg-[#9d4edd]/20 border-[#9d4edd]/45 text-[#e0b3ff]"
                        : "bg-[#00f5d4]/10 border-[#00f5d4]/30 text-[#00f5d4]"
                    }`}
                  >
                    {r.gameModeLabel}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-[#14141e] rounded-lg p-2.5 border border-gray-800/80">
                    <p className="text-[10px] text-gray-400">Entry / Original Fee</p>
                    <p className="font-bold text-white mt-0.5">
                      {formatInrCurrency(r.entryAmount)} / {formatInrCurrency(r.originalPlatformFee)}
                    </p>
                  </div>
                  <div className="bg-[#14141e] rounded-lg p-2.5 border border-gray-800/80">
                    <p className="text-[10px] text-gray-400">Referral Deducted</p>
                    <p className="font-bold text-pink-300 mt-0.5">
                      {r.referralCommissionDeducted > 0
                        ? `−${formatInrCurrency(r.referralCommissionDeducted)}`
                        : "₹0"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-gray-800/80">
                  <div>
                    <p className="text-[11px] text-gray-300 font-medium">
                      {r.settledDateDisplay} • {r.settledTimeDisplay}
                    </p>
                    <p className="font-mono text-[10px] text-gray-500 truncate max-w-[200px]">
                      Winner: {r.winnerId}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-gray-400 uppercase font-bold">Final Fee</p>
                    <p className="text-base font-black text-[#00f5d4]">
                      {formatInrCurrency(r.finalPlatformFee)}
                    </p>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
