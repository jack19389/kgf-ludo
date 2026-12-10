"use client";

import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { 
  Users, Share2, Wallet, ArrowDownToLine, TrendingUp, Settings, 
  Search, ShieldAlert, CheckCircle, XCircle, RefreshCw, Download, 
  AlertTriangle, PlusCircle, MinusCircle, Clock, Sparkles
} from "lucide-react";
import toast from "react-hot-toast";

export default function AdminReferralsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<"USERS" | "TRANSACTIONS" | "WITHDRAWALS" | "SETTINGS" | "ADJUST">("USERS");

  // Stats & Settings
  const [stats, setStats] = useState<any>(null);
  const [settings, setSettings] = useState<any>({
    enabled: true,
    commissionPercentage: 2,
    minWithdrawal: 100,
    maxBudget: null
  });

  // Users tab
  const [usersList, setUsersList] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [usersLoading, setUsersLoading] = useState(false);

  // Transactions tab
  const [transactions, setTransactions] = useState<any[]>([]);
  const [txLoading, setTxLoading] = useState(false);

  // Withdrawals tab
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [withdrawalsLoading, setWithdrawalsLoading] = useState(false);
  const [actionReason, setActionReason] = useState("");
  const [processingWithdrawalId, setProcessingWithdrawalId] = useState<string | null>(null);

  // Adjust Wallet Tab
  const [adjustUserId, setAdjustUserId] = useState("");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustType, setAdjustType] = useState<"CREDIT" | "DEBIT">("CREDIT");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);

  // Settings form saving
  const [settingsSubmitting, setSettingsSubmitting] = useState(false);

  const fetchStats = useCallback(async () => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/referrals/stats", {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) {
        setStats(data.stats);
        if (data.settings) setSettings(data.settings);
      }
    } catch (err) {
      console.error(err);
    }
  }, [user]);

  const fetchUsers = useCallback(async (q = "") => {
    if (!user) return;
    setUsersLoading(true);
    try {
      const token = await user.getIdToken();
      const url = q ? `/api/admin/referrals/users?q=${encodeURIComponent(q)}` : "/api/admin/referrals/users";
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) setUsersList(data.users || []);
    } catch (err) {
      console.error(err);
    } finally {
      setUsersLoading(false);
    }
  }, [user]);

  const fetchTransactions = useCallback(async () => {
    if (!user) return;
    setTxLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/referrals/transactions?limit=200", {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) setTransactions(data.transactions || []);
    } catch (err) {
      console.error(err);
    } finally {
      setTxLoading(false);
    }
  }, [user]);

  const fetchWithdrawals = useCallback(async () => {
    if (!user) return;
    setWithdrawalsLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/referrals/withdrawals", {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok) setWithdrawals(data.withdrawals || []);
    } catch (err) {
      console.error(err);
    } finally {
      setWithdrawalsLoading(false);
    }
  }, [user]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    await Promise.all([fetchStats(), fetchUsers(), fetchWithdrawals()]);
    setLoading(false);
  }, [fetchStats, fetchUsers, fetchWithdrawals]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (activeTab === "TRANSACTIONS" && transactions.length === 0) {
      fetchTransactions();
    }
  }, [activeTab, transactions.length, fetchTransactions]);

  const handleToggleUserStatus = async (targetUserId: string, currentStatus: string) => {
    const newStatus = currentStatus === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    const promptReason = window.prompt(`Reason for setting status to ${newStatus}:`, "Administrative decision");
    if (promptReason === null) return;

    try {
      const token = await user?.getIdToken();
      const res = await fetch("/api/admin/referrals/toggle-user", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ targetUserId, status: newStatus, reason: promptReason })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed");
      toast.success(data.message || `User status changed to ${newStatus}`);
      fetchUsers(searchQuery);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleWithdrawalAction = async (withdrawalId: string, action: "APPROVE" | "REJECT") => {
    let note = actionReason;
    if (action === "REJECT" && !note) {
      const promptNote = window.prompt("Mandatory rejection reason (user will see this and coins refunded):");
      if (!promptNote) return toast.error("Rejection reason required");
      note = promptNote;
    }

    setProcessingWithdrawalId(withdrawalId);
    try {
      const token = await user?.getIdToken();
      const res = await fetch("/api/admin/referrals/withdrawals", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ withdrawalId, action, reason: note })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed");
      toast.success(data.message || `Withdrawal ${action.toLowerCase()}d!`);
      setActionReason("");
      fetchWithdrawals();
      fetchStats();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setProcessingWithdrawalId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSubmitting(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch("/api/admin/referrals/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          enabled: settings.enabled,
          commissionPercentage: parseFloat(settings.commissionPercentage),
          minWithdrawal: parseFloat(settings.minWithdrawal),
          maxBudget: settings.maxBudget ? parseFloat(settings.maxBudget) : null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save settings");
      toast.success("Referral settings updated successfully!");
      fetchStats();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSettingsSubmitting(false);
    }
  };

  const handleAdjustBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(adjustAmount);
    if (!amountNum || amountNum <= 0) return toast.error("Invalid adjustment amount");
    if (!adjustReason || adjustReason.trim().length < 3) return toast.error("Mandatory reason required");

    setAdjustSubmitting(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch("/api/admin/referrals/adjust-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          targetUserId: adjustUserId.trim(),
          amount: amountNum,
          type: adjustType,
          reason: adjustReason.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Adjustment failed");
      toast.success(data.message || "Referral balance adjusted!");
      setAdjustAmount("");
      setAdjustReason("");
      fetchStats();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setAdjustSubmitting(false);
    }
  };

  const handleExportCSV = () => {
    if (!transactions || transactions.length === 0) {
      return toast.error("No transactions to export");
    }

    const headers = [
      "Transaction ID",
      "Match ID",
      "Date",
      "Referrer User ID",
      "Referred Winner ID",
      "Winner Name",
      "Match Entry Amount",
      "Winner Prize",
      "Extra Winning Profit",
      "Commission Rate %",
      "Commission Amount",
      "Total Platform Fee",
      "Net Platform Revenue",
      "Status"
    ];

    const rows = transactions.map((t) => [
      t.transactionId || t.id,
      t.matchId,
      new Date(t.createdAt).toISOString(),
      t.referrerUserId,
      t.referredUserId,
      `"${t.referredName || ''}"`,
      t.entryAmount,
      t.totalPrize,
      t.extraWinningProfit,
      t.commissionPercentage,
      t.commissionAmount,
      t.platformFee,
      t.platformRevenueAfterCommission,
      t.status
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `KGF_Ludo_Referral_Transactions_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("CSV report exported!");
  };

  if (loading) {
    return <div className="p-8 text-white">Loading Referral System Management...</div>;
  }

  return (
    <div className="p-6 md:p-8 space-y-8 animate-in fade-in duration-300">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black text-white flex items-center gap-3">
            <Share2 className="text-neon-pink" size={32} /> Referral Program Management
          </h2>
          <p className="text-gray-400 text-sm mt-1">
            Real-time tracking of user referrals, profit-based commissions (default 2%), withdrawals, and policies.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-200 border border-white/10 text-sm font-semibold transition-all active:scale-95"
          >
            <Download size={16} /> Export CSV
          </button>
          <button
            onClick={() => { setRefreshing(true); loadAll().then(() => setRefreshing(false)); }}
            disabled={refreshing}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-neon-purple/20 hover:bg-neon-purple/30 text-neon-cyan border border-neon-purple/30 text-sm font-semibold transition-all"
          >
            <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 sm:gap-4">
        <div className="bg-[#14141e] border border-white/5 rounded-xl p-3.5">
          <p className="text-[11px] font-bold text-gray-400 uppercase">Total Referrals</p>
          <p className="text-xl sm:text-2xl font-black text-white mt-1">{stats?.totalReferrals || 0}</p>
        </div>

        <div className="bg-[#14141e] border border-white/5 rounded-xl p-3.5">
          <p className="text-[11px] font-bold text-gray-400 uppercase">Active Players</p>
          <p className="text-xl sm:text-2xl font-black text-neon-cyan mt-1">{stats?.activeReferrals || 0}</p>
        </div>

        <div className="bg-[#14141e] border border-white/5 rounded-xl p-3.5">
          <p className="text-[11px] font-bold text-gray-400 uppercase">Commissions Issued</p>
          <p className="text-xl sm:text-2xl font-black text-green-400 mt-1">🪙 {stats?.totalCommissionIssued || "0.00"}</p>
        </div>

        <div className="bg-[#14141e] border border-white/5 rounded-xl p-3.5">
          <p className="text-[11px] font-bold text-gray-400 uppercase">Pending Cashouts</p>
          <p className="text-xl sm:text-2xl font-black text-yellow-400 mt-1">🪙 {stats?.pendingWithdrawalsAmount || "0.00"}</p>
        </div>

        <div className="bg-[#14141e] border border-white/5 rounded-xl p-3.5">
          <p className="text-[11px] font-bold text-gray-400 uppercase">Paid Out</p>
          <p className="text-xl sm:text-2xl font-black text-white mt-1">🪙 {stats?.totalPaidCommissions || "0.00"}</p>
        </div>

        <div className="bg-[#14141e] border border-white/5 rounded-xl p-3.5">
          <p className="text-[11px] font-bold text-gray-400 uppercase">Referred Profit</p>
          <p className="text-xl sm:text-2xl font-black text-neon-purple mt-1">🪙 {stats?.totalReferredProfit || "0.00"}</p>
        </div>

        <div className="bg-[#14141e] border border-white/5 rounded-xl p-3.5">
          <p className="text-[11px] font-bold text-gray-400 uppercase">Fee Deductions</p>
          <p className="text-xl sm:text-2xl font-black text-pink-400 mt-1">🪙 {stats?.totalPlatformFeeDeducted || "0.00"}</p>
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="flex border-b border-gray-800 gap-2 overflow-x-auto pb-1 text-sm font-semibold">
        {[
          { key: "USERS", label: `Referred Users (${usersList.length})` },
          { key: "TRANSACTIONS", label: `Commission Ledger (${transactions.length})` },
          { key: "WITHDRAWALS", label: `Withdrawal Queue (${withdrawals.filter(w => w.status === 'PENDING').length})` },
          { key: "SETTINGS", label: "Program Settings & Budget" },
          { key: "ADJUST", label: "Manual Wallet Adjustment" },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as any)}
            className={`px-4 py-2.5 rounded-t-lg transition-colors whitespace-nowrap ${
              activeTab === tab.key
                ? "bg-neon-purple/20 text-neon-cyan border-b-2 border-neon-cyan font-bold"
                : "text-gray-400 hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: USERS */}
      {activeTab === "USERS" && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 bg-[#14141e] border border-white/5 rounded-xl px-4 py-2.5 max-w-md">
            <Search size={18} className="text-gray-400" />
            <input
              type="text"
              placeholder="Search by username, phone, or referral code..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                fetchUsers(e.target.value);
              }}
              className="bg-transparent text-sm text-white outline-none w-full"
            />
          </div>

          <div className="bg-[#14141e] border border-white/5 rounded-xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-black/50 text-gray-400 uppercase font-semibold border-b border-white/5">
                  <tr>
                    <th className="p-3.5 pl-5">Referred User</th>
                    <th className="p-3.5">Mobile</th>
                    <th className="p-3.5">Referrer</th>
                    <th className="p-3.5">Referral Code</th>
                    <th className="p-3.5">Matches</th>
                    <th className="p-3.5">Winnings Profit</th>
                    <th className="p-3.5">Commission Paid</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-gray-300">
                  {usersList.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-gray-500">
                        {usersLoading ? "Loading users..." : "No referred users found."}
                      </td>
                    </tr>
                  ) : (
                    usersList.map((u) => (
                      <tr key={u.id} className="hover:bg-white/[0.02]">
                        <td className="p-3.5 pl-5 font-bold text-white whitespace-nowrap">
                          {u.referredName}
                          <span className="text-[10px] block font-mono text-gray-500 font-normal">{u.referredUserId}</span>
                        </td>
                        <td className="p-3.5 whitespace-nowrap text-gray-400">{u.referredPhone || "—"}</td>
                        <td className="p-3.5 whitespace-nowrap">
                          <span className="font-medium text-white">{u.referrerName}</span>
                          <span className="text-[10px] block font-mono text-gray-500">{u.referrerId}</span>
                        </td>
                        <td className="p-3.5 font-mono text-neon-cyan font-bold whitespace-nowrap">{u.referrerCode}</td>
                        <td className="p-3.5">{u.matchesPlayed || 0}</td>
                        <td className="p-3.5 font-semibold text-white">🪙 {u.totalWinningsProfit || 0}</td>
                        <td className="p-3.5 font-bold text-green-400">🪙 {u.totalCommissionGenerated?.toFixed(2) || "0.00"}</td>
                        <td className="p-3.5 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            u.status === "ACTIVE" 
                              ? "bg-green-500/10 text-green-400 border border-green-500/20" 
                              : "bg-red-500/10 text-red-400 border border-red-500/20"
                          }`}>
                            {u.status || "ACTIVE"}
                          </span>
                        </td>
                        <td className="p-3.5 pr-5 text-right whitespace-nowrap">
                          <button
                            onClick={() => handleToggleUserStatus(u.referredUserId, u.status || "ACTIVE")}
                            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                              u.status === "ACTIVE"
                                ? "bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20"
                                : "bg-green-500/10 text-green-400 hover:bg-green-500/20 border border-green-500/20"
                            }`}
                          >
                            {u.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TRANSACTIONS */}
      {activeTab === "TRANSACTIONS" && (
        <div className="bg-[#14141e] border border-white/5 rounded-xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-black/50 text-gray-400 uppercase font-semibold border-b border-white/5">
                <tr>
                  <th className="p-3.5 pl-5">Date</th>
                  <th className="p-3.5">Match ID</th>
                  <th className="p-3.5">Referrer</th>
                  <th className="p-3.5">Winner</th>
                  <th className="p-3.5">Entry</th>
                  <th className="p-3.5">Prize</th>
                  <th className="p-3.5">Extra Profit</th>
                  <th className="p-3.5">Comm %</th>
                  <th className="p-3.5">Commission</th>
                  <th className="p-3.5">Platform Fee</th>
                  <th className="p-3.5 pr-5">Net Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-gray-300">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="p-8 text-center text-gray-500">
                      {txLoading ? "Loading ledger..." : "No commission transactions recorded yet."}
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-white/[0.02]">
                      <td className="p-3.5 pl-5 text-gray-400 whitespace-nowrap">
                        {new Date(tx.createdAt).toLocaleDateString()}
                      </td>
                      <td className="p-3.5 font-mono text-gray-300 whitespace-nowrap">{tx.matchId}</td>
                      <td className="p-3.5 font-mono text-[11px] text-gray-400 whitespace-nowrap">{tx.referrerUserId}</td>
                      <td className="p-3.5 font-medium text-white whitespace-nowrap">{tx.referredName || tx.referredUserId}</td>
                      <td className="p-3.5">🪙 {tx.entryAmount}</td>
                      <td className="p-3.5 font-medium text-white">🪙 {tx.totalPrize}</td>
                      <td className="p-3.5 font-bold text-neon-cyan">🪙 {tx.extraWinningProfit}</td>
                      <td className="p-3.5">{tx.commissionPercentage}%</td>
                      <td className="p-3.5 font-bold text-green-400">🪙 {tx.commissionAmount?.toFixed(2)}</td>
                      <td className="p-3.5">🪙 {tx.platformFee?.toFixed(2)}</td>
                      <td className="p-3.5 pr-5 font-bold text-white">🪙 {tx.platformRevenueAfterCommission?.toFixed(2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: WITHDRAWALS */}
      {activeTab === "WITHDRAWALS" && (
        <div className="bg-[#14141e] border border-white/5 rounded-xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-black/50 text-gray-400 uppercase font-semibold border-b border-white/5">
                <tr>
                  <th className="p-3.5 pl-5">Date</th>
                  <th className="p-3.5">Request ID</th>
                  <th className="p-3.5">User</th>
                  <th className="p-3.5">Mobile</th>
                  <th className="p-3.5">Amount</th>
                  <th className="p-3.5">Method</th>
                  <th className="p-3.5">Payment Details</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 pr-5 text-right">Review Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-gray-300">
                {withdrawals.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-gray-500">
                      {withdrawalsLoading ? "Loading withdrawals..." : "No referral withdrawal requests found."}
                    </td>
                  </tr>
                ) : (
                  withdrawals.map((w) => (
                    <tr key={w.id} className="hover:bg-white/[0.02]">
                      <td className="p-3.5 pl-5 text-gray-400 whitespace-nowrap">
                        {new Date(w.createdAt).toLocaleDateString()}
                      </td>
                      <td className="p-3.5 font-mono text-gray-400 whitespace-nowrap">{w.id}</td>
                      <td className="p-3.5 font-medium text-white whitespace-nowrap">{w.userName}</td>
                      <td className="p-3.5 text-gray-400 whitespace-nowrap">{w.userPhone || "—"}</td>
                      <td className="p-3.5 font-bold text-neon-cyan whitespace-nowrap">🪙 {w.amount}</td>
                      <td className="p-3.5 whitespace-nowrap">{w.method}</td>
                      <td className="p-3.5 font-mono text-white select-all whitespace-nowrap">{w.paymentAddress}</td>
                      <td className="p-3.5 whitespace-nowrap">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                          w.status === "APPROVED"
                            ? "bg-green-500/10 text-green-400 border border-green-500/20"
                            : w.status === "REJECTED"
                            ? "bg-red-500/10 text-red-400 border border-red-500/20"
                            : "bg-yellow-500/10 text-yellow-400 border border-yellow-500/20"
                        }`}>
                          {w.status}
                        </span>
                      </td>
                      <td className="p-3.5 pr-5 text-right whitespace-nowrap">
                        {w.status === "PENDING" ? (
                          <div className="flex justify-end gap-2">
                            <button
                              disabled={processingWithdrawalId === w.id}
                              onClick={() => handleWithdrawalAction(w.id, "APPROVE")}
                              className="px-3 py-1 rounded-lg bg-green-500/20 hover:bg-green-500/30 text-green-400 font-bold border border-green-500/30 text-xs disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              disabled={processingWithdrawalId === w.id}
                              onClick={() => handleWithdrawalAction(w.id, "REJECT")}
                              className="px-3 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-400 font-bold border border-red-500/30 text-xs disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-gray-500">Processed</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: SETTINGS & BUDGET */}
      {activeTab === "SETTINGS" && (
        <div className="bg-[#14141e] border border-white/5 rounded-2xl p-6 max-w-2xl shadow-xl">
          <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <Settings size={20} className="text-neon-purple" /> Global Referral Program Configuration
          </h3>

          <form onSubmit={handleSaveSettings} className="space-y-5">
            {/* Enabled / Disabled Toggle */}
            <div className="flex items-center justify-between p-4 bg-black/40 rounded-xl border border-white/5">
              <div>
                <p className="font-bold text-white text-sm">Enable Referral System</p>
                <p className="text-xs text-gray-400">Controls whether new referral commissions are awarded on match wins</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-gray-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-neon-purple"></div>
              </label>
            </div>

            {/* Commission % */}
            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase mb-1">
                Referral Commission Percentage (Default: 2%)
              </label>
              <p className="text-[11px] text-gray-500 mb-2">
                Calculated on Winner's Extra Profit (Winner Final Prize - Winner Entry Fee). Paid from Platform Fee.
              </p>
              <div className="relative">
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="50"
                  required
                  value={settings.commissionPercentage}
                  onChange={(e) => setSettings({ ...settings, commissionPercentage: e.target.value })}
                  className="w-full bg-black/50 border border-gray-800 rounded-xl p-3 text-white focus:outline-none focus:border-neon-purple text-sm"
                />
                <span className="absolute right-4 top-3 text-gray-400 font-bold text-sm">%</span>
              </div>
            </div>

            {/* Minimum Referral Withdrawal */}
            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase mb-1">
                Minimum Referral Withdrawal Amount (Coins)
              </label>
              <input
                type="number"
                min="10"
                required
                value={settings.minWithdrawal}
                onChange={(e) => setSettings({ ...settings, minWithdrawal: e.target.value })}
                className="w-full bg-black/50 border border-gray-800 rounded-xl p-3 text-white focus:outline-none focus:border-neon-purple text-sm"
              />
            </div>

            {/* Max Budget Cap */}
            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase mb-1">
                Maximum Commission Budget Cap (Optional)
              </label>
              <input
                type="number"
                min="0"
                placeholder="Unlimited (Leave empty)"
                value={settings.maxBudget || ""}
                onChange={(e) => setSettings({ ...settings, maxBudget: e.target.value })}
                className="w-full bg-black/50 border border-gray-800 rounded-xl p-3 text-white focus:outline-none focus:border-neon-purple text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={settingsSubmitting}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold text-sm hover:opacity-90 active:scale-95 transition-all disabled:opacity-50 shadow-lg"
            >
              {settingsSubmitting ? "Saving..." : "Save Referral Settings"}
            </button>
          </form>
        </div>
      )}

      {/* TAB 5: MANUAL WALLET ADJUSTMENT */}
      {activeTab === "ADJUST" && (
        <div className="bg-[#14141e] border border-white/5 rounded-2xl p-6 max-w-2xl shadow-xl">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle className="text-yellow-400" size={20} />
            <h3 className="text-xl font-bold text-white">Manual Referral Wallet Balance Adjustment</h3>
          </div>
          <p className="text-xs text-gray-400 mb-6">
            Credit or debit a user's separate referral wallet with audit logging. All manual adjustments are recorded with your Admin UID and timestamp.
          </p>

          <form onSubmit={handleAdjustBalance} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase mb-1">Target User ID</label>
              <input
                type="text"
                required
                placeholder="Enter Firebase Auth User UID"
                value={adjustUserId}
                onChange={(e) => setAdjustUserId(e.target.value)}
                className="w-full bg-black/50 border border-gray-800 rounded-xl p-3 text-white font-mono text-sm focus:outline-none focus:border-neon-purple"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-300 uppercase mb-1">Action Type</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustType("CREDIT")}
                    className={`flex-1 py-2.5 rounded-xl font-bold text-xs border transition-all flex items-center justify-center gap-1.5 ${
                      adjustType === "CREDIT"
                        ? "bg-green-500/20 text-green-400 border-green-500/40"
                        : "bg-white/5 text-gray-400 border-white/5"
                    }`}
                  >
                    <PlusCircle size={16} /> Credit
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustType("DEBIT")}
                    className={`flex-1 py-2.5 rounded-xl font-bold text-xs border transition-all flex items-center justify-center gap-1.5 ${
                      adjustType === "DEBIT"
                        ? "bg-red-500/20 text-red-400 border-red-500/40"
                        : "bg-white/5 text-gray-400 border-white/5"
                    }`}
                  >
                    <MinusCircle size={16} /> Debit
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-300 uppercase mb-1">Amount (Coins)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="e.g. 50"
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  className="w-full bg-black/50 border border-gray-800 rounded-xl p-2.5 text-white text-sm focus:outline-none focus:border-neon-purple"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-300 uppercase mb-1">
                Mandatory Reason (Audit Logging)
              </label>
              <textarea
                required
                rows={3}
                placeholder="Explain why this adjustment is being made..."
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="w-full bg-black/50 border border-gray-800 rounded-xl p-3 text-white text-sm focus:outline-none focus:border-neon-purple"
              />
            </div>

            <button
              type="submit"
              disabled={adjustSubmitting}
              className="px-6 py-3 rounded-xl bg-neon-purple text-white font-bold text-sm hover:opacity-90 active:scale-95 transition-all disabled:opacity-50"
            >
              {adjustSubmitting ? "Processing..." : `Execute ${adjustType}`}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

