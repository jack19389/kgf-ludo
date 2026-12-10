"use client";

import { useState, useEffect, useMemo } from "react";
import {
  Search,
  Download,
  ArrowUpRight,
  ArrowDownLeft,
  RefreshCcw,
  Coins,
  History,
  Trophy,
  Swords,
  RotateCcw,
  Sparkles,
  Filter,
  CheckCircle2,
  Clock,
  XCircle,
  Copy,
  Check
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";
import { db } from "@/lib/firebase/config";
import { collection, query, orderBy, limit, onSnapshot } from "firebase/firestore";
import { Flame } from "lucide-react";
import { GAME_MODES, getVerifiedGameMode } from "@/lib/matches/constants";

export interface LedgerItem {
  id: string;
  userId: string;
  userName?: string;
  userPhone?: string;
  type: string;
  amount: number;
  balanceBefore?: number | null;
  balanceAfter?: number | null;
  debtRecovered?: number | null;
  referenceId?: string;
  gameMode?: string | null;
  description?: string;
  status: string;
  createdAt: number;
}

export default function AdminLedgerPage() {
  const { profile } = useAuth();
  const [transactions, setTransactions] = useState<LedgerItem[]>([]);
  const [usersMap, setUsersMap] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "DEPOSIT" | "WITHDRAW" | "MATCHES" | "ADMIN">("ALL");
  const [modeFilter, setModeFilter] = useState<"ALL" | "CLASSIC" | "ONE_KILL">("ALL");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // 1. Listen to users for name mapping
  useEffect(() => {
    if (!db) return;
    const unsub = onSnapshot(collection(db, "users"), (snapshot) => {
      const map: Record<string, any> = {};
      snapshot.forEach((doc) => {
        map[doc.id] = doc.data();
      });
      setUsersMap(map);
    });
    return () => unsub();
  }, []);

  // 2. Real-time listener for coin ledger transactions
  useEffect(() => {
    if (!db) return;
    setLoading(true);

    const q = query(
      collection(db, "coinTransactions"),
      orderBy("createdAt", "desc"),
      limit(300)
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items: LedgerItem[] = [];
        snapshot.forEach((doc) => {
          const data = doc.data();
          const rawCreated = data.createdAt;
          let createdAt = Date.now();
          if (rawCreated && typeof rawCreated === "object" && "toMillis" in rawCreated) {
            createdAt = rawCreated.toMillis();
          } else if (typeof rawCreated === "number") {
            createdAt = rawCreated;
          }

          items.push({
            id: data.id || doc.id,
            userId: data.userId || "Unknown",
            type: data.type || "UNKNOWN",
            amount: Number(data.amount || 0),
            balanceBefore: data.balanceBefore ?? null,
            balanceAfter: data.balanceAfter ?? null,
            debtRecovered: data.debtRecovered ?? null,
            referenceId: data.referenceId || "",
            gameMode: getVerifiedGameMode(data.gameMode) || null,
            description: data.description || "",
            status: data.status || "COMPLETED",
            createdAt
          });
        });

        setTransactions(items);
        setLoading(false);
      },
      (error) => {
        console.error("Ledger snapshot error:", error);
        toast.error(`Database Error: ${error.message}`);
        setLoading(false);
      }
    );

    return () => unsub();
  }, []);

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(text);
    toast.success("Copied to clipboard!");
    setTimeout(() => setCopiedId(null), 2000);
  };

  const getTxnIcon = (type: string) => {
    switch (type) {
      case "DEPOSIT":
        return <ArrowDownLeft className="text-emerald-400" size={16} />;
      case "WITHDRAW":
        return <ArrowUpRight className="text-pink-400" size={16} />;
      case "MATCH_WIN":
        return <Trophy className="text-yellow-400" size={16} />;
      case "MATCH_JOIN_LOCK":
        return <Swords className="text-cyan-400" size={16} />;
      case "MATCH_REFUND":
      case "ONE_KILL_DISPUTE_REFUND":
        return <RotateCcw className="text-amber-400" size={16} />;
      case "ADMIN_ADD":
      case "BONUS":
        return <Sparkles className="text-neon-purple" size={16} />;
      case "ADMIN_DEDUCT":
      case "ADMIN_PENALTY":
      case "ADMIN_REVERSAL":
      case "PENALTY_ONE_KILL_WRONG_MODE":
      case "ADJUSTMENT":
      case "REVERSAL":
        return <ArrowUpRight className="text-rose-400" size={16} />;
      default:
        return <Coins className="text-gray-400" size={16} />;
    }
  };

  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
      // Type filtering
      if (typeFilter === "DEPOSIT" && t.type !== "DEPOSIT" && t.type !== "ADMIN_ADD" && t.type !== "BONUS") return false;
      if (typeFilter === "WITHDRAW" && t.type !== "WITHDRAW" && t.type !== "ADMIN_DEDUCT") return false;
      if (
        typeFilter === "MATCHES" &&
        !t.type.startsWith("MATCH_") &&
        t.type !== "ONE_KILL_DISPUTE_REFUND" &&
        t.type !== "PENALTY_ONE_KILL_WRONG_MODE"
      )
        return false;
      if (
        typeFilter === "ADMIN" &&
        !t.type.startsWith("ADMIN_") &&
        t.type !== "BONUS" &&
        t.type !== "ADJUSTMENT" &&
        t.type !== "PENALTY_ONE_KILL_WRONG_MODE" &&
        t.type !== "ONE_KILL_DISPUTE_REFUND"
      )
        return false;

      if (modeFilter === "CLASSIC" && t.gameMode !== GAME_MODES.CLASSIC) return false;
      if (modeFilter === "ONE_KILL" && t.gameMode !== GAME_MODES.ONE_KILL) return false;

      // Search filtering
      if (search.trim()) {
        const s = search.toLowerCase();
        const userName = usersMap[t.userId]?.displayName?.toLowerCase() || "";
        const userPhone = usersMap[t.userId]?.phoneNumber || usersMap[t.userId]?.phone || "";
        const matchesSearch =
          t.id.toLowerCase().includes(s) ||
          t.userId.toLowerCase().includes(s) ||
          userName.includes(s) ||
          userPhone.includes(s) ||
          (t.referenceId && t.referenceId.toLowerCase().includes(s)) ||
          (t.description && t.description.toLowerCase().includes(s));

        if (!matchesSearch) return false;
      }

      return true;
    });
  }, [transactions, typeFilter, modeFilter, search, usersMap]);

  // Real CSV Export
  const handleExportCSV = () => {
    if (filteredTransactions.length === 0) {
      toast.error("No transactions to export");
      return;
    }

    const headers = ["Txn ID", "Date (IST)", "User ID", "User Name", "Type", "Game Mode", "Amount", "Balance Before", "Balance After", "Reference ID", "Description", "Status"];
    const rows = filteredTransactions.map((tx) => [
      tx.id,
      new Date(tx.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      tx.userId,
      usersMap[tx.userId]?.displayName || "Unknown",
      tx.type,
      tx.gameMode || "",
      tx.amount,
      tx.balanceBefore ?? "",
      tx.balanceAfter ?? "",
      tx.referenceId || "",
      `"${(tx.description || "").replace(/"/g, '""')}"`,
      tx.status
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `ludox_ledger_${new Date().toISOString().slice(0, 10)}.csv`);
    link.setAttribute("download", `kgf_ludo_ledger_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredTransactions.length} records to CSV!`);
  };

  // Aggregated Stats
  const stats = useMemo(() => {
    let depositSum = 0;
    let withdrawSum = 0;
    let matchPrizesSum = 0;

    transactions.forEach((t) => {
      if (t.type === "DEPOSIT" || t.type === "ADMIN_ADD") depositSum += Math.abs(t.amount);
      if (t.type === "WITHDRAW" || t.type === "ADMIN_DEDUCT") withdrawSum += Math.abs(t.amount);
      if (t.type === "MATCH_WIN") matchPrizesSum += Math.abs(t.amount);
    });

    return {
      count: transactions.length,
      deposits: depositSum,
      withdrawals: withdrawSum,
      matchPrizes: matchPrizesSum
    };
  }, [transactions]);

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-7xl mx-auto space-y-5 sm:space-y-6">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-800 pb-5 sm:pb-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white flex items-center gap-2.5 sm:gap-3">
            <History className="text-neon-cyan shrink-0" size={28} />
            <span>Transaction Ledger</span>
          </h2>
          <p className="text-gray-400 mt-1 text-xs sm:text-sm">
            Live, real-time audit ledger of all coin flows, deposits, withdrawals, and game settlements.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 w-full md:w-auto">
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input
              type="text"
              placeholder="Search User, Phone, Order, Txn..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-[#14141e] border border-gray-800 text-white pl-9 pr-4 py-2.5 sm:py-2 rounded-xl text-sm focus:outline-none focus:border-neon-cyan w-full sm:w-64 md:w-80"
            />
          </div>

          <button
            onClick={handleExportCSV}
            className="flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 bg-gradient-to-r from-cyan-500 to-teal-500 hover:from-cyan-400 hover:to-teal-400 text-black font-bold rounded-xl text-sm transition-all shadow-lg shadow-cyan-500/20"
          >
            <Download size={16} /> Export CSV
          </button>
        </div>
      </header>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#14141e] border border-gray-800 rounded-2xl p-4 shadow-lg">
          <p className="text-xs text-gray-400 uppercase tracking-wider font-semibold">Total Ledger Entries</p>
          <p className="text-2xl font-black text-white mt-1">{stats.count}</p>
          <p className="text-[11px] text-gray-500 mt-0.5">Live records in ledger</p>
        </div>

        <div className="bg-[#14141e] border border-emerald-900/40 rounded-2xl p-4 shadow-lg">
          <p className="text-xs text-emerald-400 uppercase tracking-wider font-semibold">Total Deposits</p>
          <p className="text-2xl font-black text-emerald-400 mt-1">🪙 {stats.deposits.toLocaleString()}</p>
          <p className="text-[11px] text-gray-500 mt-0.5">Credited to players</p>
        </div>

        <div className="bg-[#14141e] border border-pink-900/40 rounded-2xl p-4 shadow-lg">
          <p className="text-xs text-pink-400 uppercase tracking-wider font-semibold">Total Withdrawals</p>
          <p className="text-2xl font-black text-pink-400 mt-1">🪙 {stats.withdrawals.toLocaleString()}</p>
          <p className="text-[11px] text-gray-500 mt-0.5">Paid out to players</p>
        </div>

        <div className="bg-[#14141e] border border-yellow-900/40 rounded-2xl p-4 shadow-lg">
          <p className="text-xs text-yellow-400 uppercase tracking-wider font-semibold">Match Prizes Won</p>
          <p className="text-2xl font-black text-yellow-400 mt-1">🪙 {stats.matchPrizes.toLocaleString()}</p>
          <p className="text-[11px] text-gray-500 mt-0.5">Won in gameplay</p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#14141e] border border-gray-800 p-2 rounded-2xl">
        <div className="flex flex-wrap gap-1.5 text-xs">
          {[
            { id: "ALL", label: "All Transactions" },
            { id: "DEPOSIT", label: "Deposits" },
            { id: "WITHDRAW", label: "Withdrawals" },
            { id: "MATCHES", label: "Match Fees & Wins" },
            { id: "ADMIN", label: "Admin Adjustments" },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setTypeFilter(tab.id as any)}
              className={`px-3.5 py-1.5 rounded-xl font-bold transition-all ${typeFilter === tab.id
                ? "bg-neon-cyan text-black shadow-md shadow-cyan-500/20"
                : "text-gray-400 hover:text-white hover:bg-gray-800/60"
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-black/30 p-1 rounded-xl border border-gray-800 text-xs">
            {[
              { id: "ALL", label: "All Modes" },
              { id: "CLASSIC", label: "Classic" },
              { id: "ONE_KILL", label: "1 Kill" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setModeFilter(m.id as any)}
                className={`px-2.5 py-1 rounded-lg font-bold transition-colors ${modeFilter === m.id
                  ? m.id === "ONE_KILL"
                    ? "bg-[#7E22CE] text-white"
                    : "bg-neon-cyan/20 text-neon-cyan"
                  : "text-gray-400 hover:text-white"
                  }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="text-xs text-gray-400 px-3">
            Showing <strong className="text-white">{filteredTransactions.length}</strong> entries
          </div>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-[#14141e] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#0f0f13] text-gray-400 text-xs uppercase tracking-wider border-b border-gray-800">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Txn ID</th>
                <th className="px-5 py-3.5 font-semibold">Date (IST)</th>
                <th className="px-5 py-3.5 font-semibold">Player</th>
                <th className="px-5 py-3.5 font-semibold">Type</th>
                <th className="px-5 py-3.5 font-semibold">Mode</th>
                <th className="px-5 py-3.5 font-semibold text-right">Amount</th>
                <th className="px-5 py-3.5 font-semibold text-right">Before</th>
                <th className="px-5 py-3.5 font-semibold text-right">After</th>
                <th className="px-5 py-3.5 font-semibold">Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60 text-gray-300">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-gray-400">
                    <RefreshCcw className="animate-spin text-neon-cyan mx-auto mb-2" size={24} />
                    Loading live ledger transactions...
                  </td>
                </tr>
              ) : filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-gray-500">
                    No transactions match the selected criteria.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((txn) => {
                  const isCredit = txn.amount > 0;
                  const absAmount = Math.abs(txn.amount);
                  const user = usersMap[txn.userId];
                  const userName = user?.displayName || user?.name || "Player";
                  const userPhone = user?.phoneNumber || user?.phone || "";

                  return (
                    <tr key={txn.id} className="hover:bg-white/[0.02] transition-colors">
                      {/* Txn ID */}
                      <td className="px-5 py-3.5">
                        <button
                          onClick={() => handleCopy(txn.id)}
                          className="font-mono text-xs text-gray-400 hover:text-white flex items-center gap-1 group"
                          title="Click to copy full ID"
                        >
                          <span>{txn.id.slice(0, 10)}...</span>
                          {copiedId === txn.id ? (
                            <Check size={12} className="text-emerald-400" />
                          ) : (
                            <Copy size={12} className="opacity-0 group-hover:opacity-100 text-gray-500" />
                          )}
                        </button>
                      </td>

                      {/* Date */}
                      <td className="px-5 py-3.5 text-xs text-gray-400 whitespace-nowrap">
                        {new Date(txn.createdAt).toLocaleString("en-IN", {
                          dateStyle: "short",
                          timeStyle: "short",
                          timeZone: "Asia/Kolkata"
                        })}
                      </td>

                      {/* User */}
                      <td className="px-5 py-3.5">
                        <div className="text-xs">
                          <p className="font-bold text-white leading-tight">{userName}</p>
                          <p className="font-mono text-[11px] text-gray-500">{userPhone || txn.userId.slice(0, 8)}</p>
                        </div>
                      </td>

                      {/* Type */}
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-gray-900 border border-gray-800">
                          {getTxnIcon(txn.type)}
                          <span className="capitalize">{txn.type.toLowerCase().replace(/_/g, " ")}</span>
                        </span>
                      </td>

                      {/* Mode */}
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        {txn.gameMode === GAME_MODES.ONE_KILL ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded bg-[#191124] text-[#E0B3FF] border border-[#B76CFF]/60">
                            <Flame size={10} className="text-[#B76CFF]" /> 1 KILL
                          </span>
                        ) : txn.gameMode === GAME_MODES.CLASSIC ? (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/30">
                            CLASSIC
                          </span>
                        ) : (
                          <span className="text-xs text-gray-600">—</span>
                        )}
                      </td>

                      {/* Amount */}
                      <td className={`px-5 py-3.5 text-right font-mono font-bold whitespace-nowrap ${isCredit ? "text-emerald-400" : "text-rose-400"
                        }`}>
                        {isCredit ? `+ 🪙 ${absAmount}` : `- 🪙 ${absAmount}`}
                      </td>

                      {/* Before */}
                      <td className={`px-5 py-3.5 text-right font-mono text-xs whitespace-nowrap ${typeof txn.balanceBefore === "number" && txn.balanceBefore < 0 ? "text-rose-400" : "text-gray-500"}`}>
                        {txn.balanceBefore !== null && txn.balanceBefore !== undefined
                          ? `🪙 ${txn.balanceBefore}`
                          : "—"}
                      </td>

                      {/* After */}
                      <td className={`px-5 py-3.5 text-right font-mono text-xs font-bold whitespace-nowrap ${typeof txn.balanceAfter === "number" && txn.balanceAfter < 0 ? "text-rose-400" : "text-white"}`}>
                        {txn.balanceAfter !== null && txn.balanceAfter !== undefined
                          ? `🪙 ${txn.balanceAfter}`
                          : "—"}
                      </td>

                      {/* Reference */}
                      <td className="px-5 py-3.5 text-xs">
                        <div className="max-w-xs truncate font-mono text-gray-400" title={txn.description || txn.referenceId}>
                          {txn.referenceId || txn.description || "—"}
                        </div>
                        {typeof txn.debtRecovered === "number" && txn.debtRecovered > 0 && (
                          <span className="text-[10px] font-bold text-amber-300 block">
                            Debt recovered: 🪙 {txn.debtRecovered}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
