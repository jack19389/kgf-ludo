"use client";

import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { db } from "@/lib/firebase/config";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { 
  History, 
  ArrowDownLeft, 
  ArrowUpRight, 
  Trophy, 
  Swords, 
  RotateCcw, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  Copy, 
  Check, 
  RefreshCw, 
  Sparkles, 
  AlertCircle 
} from "lucide-react";
import toast from "react-hot-toast";

export interface TransactionItem {
  id: string;
  type: string;
  amount: number;
  status: string;
  referenceId?: string;
  description?: string;
  createdAt: number;
  balanceBefore?: number | null;
  balanceAfter?: number | null;
}

export default function TransactionHistory({ onDepositClick }: { onDepositClick?: () => void }) {
  const { user } = useAuth();
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<"ALL" | "DEPOSITS" | "WITHDRAWALS" | "MATCHES">("ALL");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchTransactions = useCallback(async (isManualRefresh = false) => {
    if (!user) return;
    try {
      if (isManualRefresh) setRefreshing(true);
      const token = await user.getIdToken();
      const res = await fetch("/api/wallet/transactions", {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.transactions)) {
        setTransactions(data.transactions);
      }
    } catch (err) {
      console.error("Error fetching transactions:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  // Real-time listener for new coin transactions
  useEffect(() => {
    if (!user || !db) return;

    const q = query(
      collection(db, "coinTransactions"),
      where("userId", "==", user.uid)
    );

    const unsubscribe = onSnapshot(
      q,
      () => {
        // When any transaction updates, re-sync through the unified API
        fetchTransactions();
      },
      (error) => {
        console.warn("Real-time transactions subscription warning:", error);
      }
    );

    return () => unsubscribe();
  }, [user, fetchTransactions]);

  const getSafeReferenceId = (ref?: string, fallbackId?: string) => {
    const raw = ref || fallbackId || "";
    if (!raw || raw.toLowerCase().includes("admin") || raw.toLowerCase().includes("user")) {
      return `TXN_${(fallbackId || raw || "000000").slice(-8).toUpperCase()}`;
    }
    return raw;
  };

  const getSafeDescription = (desc?: string) => {
    if (!desc) return "Wallet Transaction";
    return desc
      .replace(/ADMIN_[A-Za-z0-9_-]+/gi, "Wallet Adjustment")
      .replace(/dev-admin[A-Za-z0-9_-]*/gi, "")
      .replace(/by Admin/gi, "")
      .replace(/Admin /gi, "")
      .replace(/\(\s*\)/g, "")
      .trim();
  };

  const handleCopyId = (rawId: string, fallbackId?: string) => {
    const safeId = getSafeReferenceId(rawId, fallbackId);
    navigator.clipboard.writeText(safeId);
    setCopiedId(safeId);
    toast.success("Transaction ID copied!");
    setTimeout(() => setCopiedId(null), 2000);
  };

  const filteredTransactions = transactions.filter((tx) => {
    if (filter === "DEPOSITS") return tx.type === "DEPOSIT" || tx.type === "ADMIN_ADD" || tx.type === "BONUS";
    if (filter === "WITHDRAWALS") return tx.type === "WITHDRAW" || tx.type === "ADMIN_DEDUCT" || tx.type === "ADMIN_REVERSAL" || tx.type === "ADJUSTMENT" || tx.type === "REVERSAL";
    if (filter === "MATCHES") return tx.type.startsWith("MATCH_");
    return true;
  });

  const getTransactionBadge = (tx: TransactionItem) => {
    const isCompleted = tx.status === "COMPLETED" || tx.status === "SUCCESS" || tx.status === "APPROVED";
    const isPending = tx.status === "PENDING" || tx.status === "AWAITING_ADMIN";
    const isRejected = tx.status === "REJECTED" || tx.status === "FAILED";
    const isRefunded = tx.type === "MATCH_REFUND" || tx.status === "REFUNDED";

    if (isCompleted) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
          <CheckCircle2 size={12} /> Success
        </span>
      );
    }
    if (isPending) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-yellow-500/10 text-yellow-400 border border-yellow-500/30 animate-pulse">
          <Clock size={12} /> {tx.status === "AWAITING_ADMIN" ? "Under Review" : "Pending"}
        </span>
      );
    }
    if (isRefunded) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/10 text-amber-400 border border-amber-500/30">
          <RotateCcw size={12} /> Refunded
        </span>
      );
    }
    if (isRejected) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/10 text-rose-400 border border-rose-500/30">
          <XCircle size={12} /> Rejected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-500/10 text-gray-400 border border-gray-500/30">
        {tx.status}
      </span>
    );
  };

  const getTransactionIcon = (type: string) => {
    switch (type) {
      case "DEPOSIT":
        return (
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <ArrowDownLeft size={20} />
          </div>
        );
      case "WITHDRAW":
        return (
          <div className="w-10 h-10 rounded-xl bg-pink-500/10 border border-pink-500/30 flex items-center justify-center text-pink-400 shrink-0">
            <ArrowUpRight size={20} />
          </div>
        );
      case "MATCH_WIN":
        return (
          <div className="w-10 h-10 rounded-xl bg-yellow-500/10 border border-yellow-500/30 flex items-center justify-center text-yellow-400 shrink-0 shadow-[0_0_12px_rgba(234,179,8,0.25)]">
            <Trophy size={20} />
          </div>
        );
      case "MATCH_JOIN_LOCK":
        return (
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <Swords size={20} />
          </div>
        );
      case "MATCH_REFUND":
        return (
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <RotateCcw size={20} />
          </div>
        );
      case "ADMIN_ADD":
      case "BONUS":
        return (
          <div className="w-10 h-10 rounded-xl bg-neon-purple/10 border border-neon-purple/30 flex items-center justify-center text-neon-purple shrink-0">
            <Sparkles size={20} />
          </div>
        );
      case "ADMIN_DEDUCT":
      case "ADMIN_REVERSAL":
      case "ADJUSTMENT":
      case "REVERSAL":
        return (
          <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
            <AlertCircle size={20} />
          </div>
        );
      default:
        return (
          <div className="w-10 h-10 rounded-xl bg-gray-500/10 border border-gray-500/30 flex items-center justify-center text-gray-400 shrink-0">
            <History size={20} />
          </div>
        );
    }
  };

  const getTransactionTitle = (tx: TransactionItem) => {
    switch (tx.type) {
      case "DEPOSIT":
        return "Coin Deposit (QR)";
      case "WITHDRAW":
        return "Wallet Withdrawal";
      case "MATCH_WIN":
        return "Match Victory Prize";
      case "MATCH_JOIN_LOCK":
        return "Match Entry Fee";
      case "MATCH_REFUND":
        return "Match Fee Refund";
      case "ADMIN_ADD":
      case "BONUS":
        return "Bonus Credit";
      case "ADMIN_DEDUCT":
      case "ADJUSTMENT":
        return "Wallet Adjustment";
      case "ADMIN_REVERSAL":
      case "REVERSAL":
        return "Wallet Reversal";
      default:
        return tx.type.replace(/_/g, " ");
    }
  };

  const renderAmount = (tx: TransactionItem) => {
    const isCredit =
      tx.type === "DEPOSIT" ||
      tx.type === "MATCH_WIN" ||
      tx.type === "MATCH_REFUND" ||
      tx.type === "ADMIN_ADD" ||
      tx.type === "BONUS";

    const isDebit =
      tx.type === "WITHDRAW" ||
      tx.type === "MATCH_JOIN_LOCK" ||
      tx.type === "ADMIN_DEDUCT" ||
      tx.type === "ADMIN_REVERSAL" ||
      tx.type === "ADJUSTMENT" ||
      tx.type === "REVERSAL";

    const absAmount = Math.abs(tx.amount);

    if (tx.status === "PENDING" || tx.status === "AWAITING_ADMIN") {
      return (
        <span className="font-mono font-bold text-yellow-400 text-base">
          {isDebit ? "- " : "+ "}🪙 {absAmount}
        </span>
      );
    }

    if (isCredit) {
      return (
        <span className="font-mono font-bold text-emerald-400 text-base">
          + 🪙 {absAmount}
        </span>
      );
    }

    if (isDebit) {
      return (
        <span className="font-mono font-bold text-rose-400 text-base">
          - 🪙 {absAmount}
        </span>
      );
    }

    return (
      <span className="font-mono font-bold text-white text-base">
        🪙 {absAmount}
      </span>
    );
  };

  return (
    <div className="mt-8 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h3 className="text-xl font-bold flex items-center gap-2 text-white">
          <History className="text-neon-purple" size={22} /> Transaction History
        </h3>

        <div className="flex items-center gap-2">
          {/* Refresh Button */}
          <button
            onClick={() => fetchTransactions(true)}
            disabled={refreshing}
            className="p-2 bg-gray-800/80 hover:bg-gray-700 text-gray-300 hover:text-white rounded-lg border border-gray-700 transition-colors disabled:opacity-50"
            title="Refresh Transactions"
          >
            <RefreshCw size={16} className={refreshing ? "animate-spin text-neon-purple" : ""} />
          </button>

          {/* Filter Pills */}
          <div className="flex bg-[#0d0d14] p-1 rounded-xl border border-gray-800 text-xs">
            <button
              onClick={() => setFilter("ALL")}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                filter === "ALL"
                  ? "bg-neon-purple text-white shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              All
            </button>
            <button
              onClick={() => setFilter("DEPOSITS")}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                filter === "DEPOSITS"
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Deposits
            </button>
            <button
              onClick={() => setFilter("WITHDRAWALS")}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                filter === "WITHDRAWALS"
                  ? "bg-pink-600 text-white shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Withdrawals
            </button>
            <button
              onClick={() => setFilter("MATCHES")}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                filter === "MATCHES"
                  ? "bg-cyan-600 text-white shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Matches
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="glass-card p-12 text-center border border-gray-800/80 rounded-2xl flex flex-col items-center justify-center space-y-3">
          <RefreshCw className="animate-spin text-neon-purple" size={32} />
          <p className="text-gray-400 text-sm">Loading your wallet transactions...</p>
        </div>
      ) : filteredTransactions.length === 0 ? (
        <div className="glass-card p-12 text-center border-dashed border-2 border-gray-800 rounded-2xl space-y-4">
          <div className="w-16 h-16 rounded-full bg-gray-900 border border-gray-800 flex items-center justify-center text-gray-500 mx-auto">
            <History size={32} />
          </div>
          <div>
            <h4 className="text-lg font-bold text-white">No transactions found</h4>
            <p className="text-sm text-gray-500 max-w-sm mx-auto mt-1">
              {filter === "ALL"
                ? "You haven't made any deposits, withdrawals, or match games yet."
                : `No ${filter.toLowerCase()} transactions found.`}
            </p>
          </div>
          {onDepositClick && filter === "ALL" && (
            <button
              onClick={onDepositClick}
              className="px-5 py-2.5 bg-gradient-to-r from-neon-purple to-neon-pink text-white rounded-xl text-sm font-bold shadow-lg shadow-neon-purple/20 hover:opacity-90 transition-opacity"
            >
              Add Money Now
            </button>
          )}
        </div>
      ) : (
        <div className="glass-card overflow-hidden rounded-2xl border border-gray-800 shadow-xl bg-[#14141e]/80">
          <div className="divide-y divide-gray-800/60">
            {filteredTransactions.map((tx) => (
              <div
                key={tx.id}
                className="p-4 hover:bg-white/[0.02] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                {/* Left: Icon & Details */}
                <div className="flex items-start sm:items-center gap-3.5">
                  {getTransactionIcon(tx.type)}
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-white text-sm sm:text-base">
                        {getTransactionTitle(tx)}
                      </span>
                      {getTransactionBadge(tx)}
                    </div>

                    <p className="text-xs text-gray-400 mt-0.5 line-clamp-1">
                      {getSafeDescription(tx.description)}
                    </p>

                    <div className="flex items-center gap-3 text-[11px] text-gray-500 mt-1">
                      <span>{new Date(tx.createdAt).toLocaleString(undefined, {
                        dateStyle: 'medium',
                        timeStyle: 'short'
                      })}</span>

                      {tx.referenceId && (
                        <button
                          onClick={() => handleCopyId(tx.referenceId, tx.id)}
                          className="flex items-center gap-1 hover:text-gray-300 font-mono transition-colors"
                          title="Copy Transaction ID"
                        >
                          <span>Txn #{getSafeReferenceId(tx.referenceId, tx.id).slice(-8)}</span>
                          {copiedId === getSafeReferenceId(tx.referenceId, tx.id) ? (
                            <Check size={11} className="text-emerald-400" />
                          ) : (
                            <Copy size={11} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Amount & Balance */}
                <div className="text-right sm:self-center shrink-0 flex sm:flex-col items-center sm:items-end justify-between sm:justify-center border-t sm:border-t-0 border-gray-800/40 pt-2 sm:pt-0">
                  <div className="sm:text-right">
                    {renderAmount(tx)}
                  </div>
                  {tx.balanceAfter !== null && tx.balanceAfter !== undefined && (
                    <span className="text-[11px] text-gray-500 font-mono">
                      Balance: 🪙 {tx.balanceAfter}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
