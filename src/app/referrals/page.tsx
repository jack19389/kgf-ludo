"use client";

import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { db } from "@/lib/firebase/config";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import {
  Users, Gift, Copy, Check, Share2, Wallet, ArrowDownToLine,
  TrendingUp, Award, Clock, AlertCircle, RefreshCw, Sparkles, MessageCircle, UserCheck
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import toast from "react-hot-toast";
import { ReferralDashboardData } from "@/lib/referral/types";
import { isValidTenDigitPhone, sanitizePhoneInput } from "@/lib/utils/phone";

export default function ReferralsPage() {
  const { user, profile } = useAuth();
  const [data, setData] = useState<ReferralDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Withdrawal modal state
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState<string>("");
  const [withdrawMethod, setWithdrawMethod] = useState<"UPI" | "BANK" | "PHONE">("UPI");
  const [paymentAddress, setPaymentAddress] = useState<string>("");
  const [withdrawSubmitting, setWithdrawSubmitting] = useState(false);

  const fetchDashboardData = useCallback(async (isRefresh = false, silent = false) => {
    if (!user) return;
    if (isRefresh) setRefreshing(true);
    else if (!silent) setLoading(true);

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/referrals/dashboard", {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to load referral details");
      }
      setData(json.data);
    } catch (err: any) {
      console.error(err);
      if (!silent) toast.error(err.message || "Could not fetch referral dashboard");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  // Real-time listeners so newly referred users & earned commissions show immediately
  useEffect(() => {
    if (!user || !db) return;

    let initialReferrals = true;
    let initialWallet = true;
    let initialTx = true;
    let initialWithdrawals = true;

    const unsubReferrals = onSnapshot(
      query(collection(db, "referrals"), where("referrerId", "==", user.uid)),
      () => {
        if (initialReferrals) {
          initialReferrals = false;
          return;
        }
        fetchDashboardData(false, true);
      },
      (err) => console.warn("Real-time referrals listener warning:", err)
    );

    const unsubWallet = onSnapshot(
      doc(db, "referralWallets", user.uid),
      () => {
        if (initialWallet) {
          initialWallet = false;
          return;
        }
        fetchDashboardData(false, true);
      },
      (err) => console.warn("Real-time referral wallet listener warning:", err)
    );

    const unsubTx = onSnapshot(
      query(collection(db, "referralTransactions"), where("referrerUserId", "==", user.uid)),
      () => {
        if (initialTx) {
          initialTx = false;
          return;
        }
        fetchDashboardData(false, true);
      },
      (err) => console.warn("Real-time referral tx listener warning:", err)
    );

    const unsubWithdrawals = onSnapshot(
      query(collection(db, "referralWithdrawals"), where("userId", "==", user.uid)),
      () => {
        if (initialWithdrawals) {
          initialWithdrawals = false;
          return;
        }
        fetchDashboardData(false, true);
      },
      (err) => console.warn("Real-time referral withdrawals listener warning:", err)
    );

    return () => {
      unsubReferrals();
      unsubWallet();
      unsubTx();
      unsubWithdrawals();
    };
  }, [user, fetchDashboardData]);

  const copyToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { }
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const success = document.execCommand("copy");
      document.body.removeChild(textarea);
      return success;
    } catch {
      return false;
    }
  };

  const handleCopyCode = async () => {
    if (!data?.referralCode) return;
    await copyToClipboard(data.referralCode);
    setCopiedCode(true);
    toast.success("Referral code copied!");
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyLink = async () => {
    if (!data?.referralLink) return;
    await copyToClipboard(data.referralLink);
    setCopiedLink(true);
    toast.success("Referral link copied to clipboard!");
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleWhatsAppShare = () => {
    if (!data?.referralLink) return;
    const shareMessage = `🎮 Join me on KGF LUDO! Play real-money Ludo games with instant withdrawals. Sign up using my referral link or code ${data.referralCode}: ${data.referralLink}`;
    const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(shareMessage)}`;
    window.open(url, "_blank");
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(withdrawAmount);
    if (!amountNum || amountNum <= 0) {
      return toast.error("Please enter a valid withdrawal amount");
    }
    if (amountNum > (data?.wallet.availableBalance || 0)) {
      return toast.error("Withdrawal amount exceeds available referral balance");
    }
    if (!paymentAddress.trim()) {
      return toast.error("Please enter your payment address or UPI ID");
    }
    if (withdrawMethod === "PHONE" && !isValidTenDigitPhone(paymentAddress)) {
      return toast.error("Please enter a valid 10-digit Phone Number");
    }

    setWithdrawSubmitting(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch("/api/referrals/withdraw", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          amount: amountNum,
          method: withdrawMethod,
          paymentAddress: paymentAddress.trim()
        })
      });

      const resJson = await res.json();
      if (!res.ok) {
        throw new Error(resJson.error || "Failed to submit withdrawal request");
      }

      toast.success("Withdrawal request submitted! Admin will process it shortly.");
      setShowWithdrawModal(false);
      setWithdrawAmount("");
      setPaymentAddress("");
      fetchDashboardData(true);
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Failed to request withdrawal");
    } finally {
      setWithdrawSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-8 animate-pulse">
        <div className="h-10 bg-white/5 rounded-xl w-64 mb-6"></div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="h-56 bg-white/5 rounded-2xl"></div>
          <div className="h-56 bg-white/5 rounded-2xl md:col-span-2"></div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white/5 rounded-xl"></div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in duration-500 pb-12">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-neon-purple to-neon-pink flex items-center justify-center text-white shadow-[0_0_15px_rgba(157,78,221,0.5)]">
              <Gift size={22} />
            </div>
            <div>
              <h1 className="text-xl sm:text-3xl font-extrabold text-white tracking-tight">
                My Referrals & Earnings
              </h1>
              <p className="text-xs sm:text-sm text-gray-400">
                Earn a lifetime <span className="text-neon-cyan font-bold">{data?.stats.commissionPercentage || 2}% commission</span> on every referred friend's winning profit!
              </p>
            </div>
          </div>
        </div>

        <button
          onClick={() => fetchDashboardData(true)}
          disabled={refreshing}
          className="self-start sm:self-auto flex items-center gap-2 px-4 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-gray-300 text-sm font-medium transition-all"
        >
          <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Top Cards: Referral Wallet & Sharing Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* Separate Referral Wallet Card */}
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="lg:col-span-5 relative rounded-2xl overflow-hidden p-6 text-white shadow-[0_10px_30px_rgba(157,78,221,0.25)] border border-neon-purple/30 bg-gradient-to-br from-[#1b102b] via-[#120f1e] to-[#0a0a0f] flex flex-col justify-between"
        >
          <div className="relative z-10">
            <div className="flex justify-between items-center mb-4">
              <div className="flex items-center gap-2">
                <Wallet className="text-neon-cyan" size={20} />
                <span className="font-bold text-xs uppercase tracking-widest text-gray-300">Referral Wallet</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-green-500/10 text-green-400 border border-green-500/20">
                Lifetime Active
              </span>
            </div>

            <div className="mt-2">
              <p className="text-xs text-gray-400 uppercase tracking-wider">Available Referral Balance</p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl sm:text-5xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-neon-cyan via-white to-neon-purple truncate">
                  🪙 {data?.wallet.availableBalance.toFixed(2) || "0.00"}
                </span>
              </div>
            </div>

            {/* Wallet Balances Breakdown */}
            <div className="grid grid-cols-3 gap-2 mt-6 pt-4 border-t border-white/10">
              <div>
                <p className="text-[10px] text-gray-400 uppercase tracking-wider">Total Earned</p>
                <p className="text-sm font-bold text-white mt-0.5">🪙 {data?.wallet.totalEarned.toFixed(2) || "0.00"}</p>
              </div>
              <div>
                <p className="text-[10px] text-gray-400 uppercase tracking-wider">Pending</p>
                <p className="text-sm font-bold text-yellow-400 mt-0.5">🪙 {data?.wallet.pendingBalance.toFixed(2) || "0.00"}</p>
              </div>
              <div>
                <p className="text-[10px] text-gray-400 uppercase tracking-wider">Withdrawn</p>
                <p className="text-sm font-bold text-gray-300 mt-0.5">🪙 {data?.wallet.withdrawnBalance.toFixed(2) || "0.00"}</p>
              </div>
            </div>
          </div>

          <div className="relative z-10 mt-6 pt-2">
            <button
              onClick={() => setShowWithdrawModal(true)}
              disabled={(data?.wallet.availableBalance || 0) < 100}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold text-sm hover:opacity-90 active:scale-95 transition-all shadow-[0_0_15px_rgba(157,78,221,0.4)] disabled:opacity-50 disabled:pointer-events-none"
            >
              <ArrowDownToLine size={18} />
              <span>Withdraw Referral Earnings</span>
            </button>
            {(data?.wallet.availableBalance || 0) < 100 && (
              <p className="text-[11px] text-center text-gray-400 mt-2">
                Minimum referral cashout is 🪙100.
              </p>
            )}
          </div>
        </motion.div>

        {/* Share & Invite Section */}
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="lg:col-span-7 bg-[#12121c] border border-white/10 rounded-2xl p-6 shadow-xl flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="text-yellow-400" size={18} />
              <h2 className="text-lg font-bold text-white">Invite Friends & Earn Commission</h2>
            </div>
            <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
              When your friend joins using your referral link, you automatically receive <span className="text-neon-cyan font-bold">{data?.stats.commissionPercentage || 2}%</span> of their extra winning profit directly credited from the platform fee whenever they win a match!
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
              {/* Referral Code Box */}
              <div className="bg-black/40 border border-white/10 rounded-xl p-3 flex flex-col justify-between">
                <span className="text-[11px] text-gray-400 font-semibold uppercase tracking-wider">Your Referral Code</span>
                <div className="flex items-center justify-between mt-1 gap-2">
                  <span className="font-mono text-base sm:text-lg font-extrabold text-neon-cyan tracking-wider truncate">{data?.referralCode}</span>
                  <button
                    onClick={handleCopyCode}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 active:scale-90 transition-transform shrink-0"
                    title="Copy Code"
                    aria-label="Copy referral code"
                  >
                    {copiedCode ? <Check size={16} className="text-green-400" /> : <Copy size={16} />}
                  </button>
                </div>
              </div>

              {/* Quick WhatsApp Share Button */}
              <div className="flex items-end">
                <button
                  onClick={handleWhatsAppShare}
                  className="w-full flex items-center justify-center gap-2.5 py-3.5 min-h-[48px] px-4 rounded-xl bg-gradient-to-r from-[#25D366] to-[#128C7E] text-white font-bold text-sm shadow-[0_0_15px_rgba(37,211,102,0.3)] hover:opacity-95 active:scale-95 transition-all"
                >
                  <MessageCircle size={18} />
                  <span>Share on WhatsApp</span>
                </button>
              </div>
            </div>

            {/* Referral Link Box */}
            <div className="mt-4">
              <label className="text-[11px] text-gray-400 font-semibold uppercase tracking-wider block mb-1">Your Personal Referral Link</label>
              <div className="flex items-center gap-2 bg-black/40 border border-white/10 rounded-xl p-2 pr-2.5">
                <input
                  type="text"
                  readOnly
                  value={data?.referralLink || ""}
                  className="bg-transparent text-xs sm:text-sm text-gray-300 font-mono flex-1 min-w-0 outline-none px-2 select-all"
                />
                <button
                  onClick={handleCopyLink}
                  className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg bg-neon-purple/20 hover:bg-neon-purple/30 text-neon-cyan text-xs font-bold active:scale-95 transition-all shrink-0"
                >
                  {copiedLink ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
                  <span>{copiedLink ? "Copied" : "Copy Link"}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5 pt-3 border-t border-white/5 flex items-center justify-between text-xs text-gray-400">
            <span>✓ No limit on referred friends</span>
            <span>✓ Paid directly from platform fees</span>
          </div>
        </motion.div>

      </div>

      {/* Statistics Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.15 }}
          className="bg-[#12121c] border border-white/5 rounded-2xl p-4 sm:p-5"
        >
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-semibold uppercase">Total Referred</span>
            <Users size={18} className="text-neon-purple" />
          </div>
          <p className="text-2xl sm:text-3xl font-black text-white">{data?.stats.totalReferredUsers || 0}</p>
          <p className="text-[11px] text-gray-500 mt-1">Friends joined via code</p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="bg-[#12121c] border border-white/5 rounded-2xl p-4 sm:p-5"
        >
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-semibold uppercase">Active Referrals</span>
            <Award size={18} className="text-neon-cyan" />
          </div>
          <p className="text-2xl sm:text-3xl font-black text-neon-cyan">{data?.stats.activeReferredUsers || 0}</p>
          <p className="text-[11px] text-gray-500 mt-1">Played at least 1 match</p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25 }}
          className="bg-[#12121c] border border-white/5 rounded-2xl p-4 sm:p-5"
        >
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-semibold uppercase">Matches Played</span>
            <TrendingUp size={18} className="text-neon-pink" />
          </div>
          <p className="text-2xl sm:text-3xl font-black text-white">{data?.stats.totalMatchesPlayed || 0}</p>
          <p className="text-[11px] text-gray-500 mt-1">By all referred friends</p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="bg-[#12121c] border border-white/5 rounded-2xl p-4 sm:p-5"
        >
          <div className="flex items-center justify-between text-gray-400 mb-2">
            <span className="text-xs font-semibold uppercase">Friends Profit</span>
            <Sparkles size={18} className="text-yellow-400" />
          </div>
          <p className="text-2xl sm:text-3xl font-black text-white">🪙 {data?.stats.totalWinningProfit || 0}</p>
          <p className="text-[11px] text-gray-500 mt-1">Generated by winning matches</p>
        </motion.div>
      </div>

      {/* Pending Withdrawals (if any) */}
      {data?.pendingWithdrawals && data.pendingWithdrawals.length > 0 && (
        <div className="bg-[#151221] border border-yellow-500/20 rounded-2xl p-5">
          <h3 className="text-sm font-bold text-yellow-400 flex items-center gap-2 mb-3">
            <Clock size={16} /> Pending Referral Withdrawals
          </h3>
          <div className="space-y-2">
            {data.pendingWithdrawals.map((pw) => (
              <div key={pw.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-black/40 rounded-xl text-xs gap-2">
                <div>
                  <span className="font-bold text-white">🪙 {pw.amount}</span> via {pw.method} ({pw.paymentAddress})
                  <span className="text-gray-400 block sm:inline sm:ml-2">ID: {pw.id}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-gray-400">{new Date(pw.createdAt).toLocaleDateString()}</span>
                  <span className="px-2 py-0.5 rounded-full bg-yellow-500/10 text-yellow-400 font-semibold">
                    PENDING REVIEW
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Referred Friends List (Users Who Applied Your Code) */}
      <div className="bg-[#12121c] border border-white/10 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-5 border-b border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UserCheck className="text-neon-cyan shrink-0" size={20} />
            <div>
              <h3 className="text-base sm:text-lg font-bold text-white">Referred Friends</h3>
              <p className="text-xs text-gray-400">Players who joined using your referral code</p>
            </div>
          </div>
          <span className="text-xs text-neon-cyan bg-neon-cyan/10 border border-neon-cyan/20 px-3 py-1 rounded-full font-semibold self-start sm:self-auto">
            {data?.referredUsers?.length || 0} {data?.referredUsers?.length === 1 ? "Player Joined" : "Players Joined"}
          </span>
        </div>

        {(!data?.referredUsers || data.referredUsers.length === 0) ? (
          <div className="p-10 text-center text-gray-400 space-y-2">
            <Users size={32} className="mx-auto text-gray-600 mb-2" />
            <p className="text-sm font-medium">No friends have joined using your code yet.</p>
            <p className="text-xs text-gray-500 max-w-sm mx-auto">
              Share your code <span className="text-neon-cyan font-bold">{data?.referralCode}</span> or link above — every friend who signs up appears here immediately!
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-black/40 text-gray-400 uppercase tracking-wider font-semibold border-b border-white/5">
                <tr>
                  <th className="p-3.5 pl-5">Player</th>
                  <th className="p-3.5">Joined Date</th>
                  <th className="p-3.5">Wins Tracked</th>
                  <th className="p-3.5">Commission Earned</th>
                  <th className="p-3.5 pr-5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-gray-300">
                {data.referredUsers.map((refUser) => (
                  <tr key={refUser.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="p-3.5 pl-5 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-neon-purple/40 to-neon-pink/40 border border-white/10 flex items-center justify-center font-bold text-white text-xs shrink-0">
                          {refUser.referredName?.charAt(0)?.toUpperCase() || "P"}
                        </div>
                        <div>
                          <p className="font-semibold text-white">{refUser.referredName}</p>
                          {refUser.maskedPhone && (
                            <p className="text-[11px] font-mono text-gray-500">{refUser.maskedPhone}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="p-3.5 text-gray-400 whitespace-nowrap">
                      {refUser.createdAt ? new Date(refUser.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : "—"}
                    </td>
                    <td className="p-3.5 whitespace-nowrap font-medium text-white">
                      {refUser.matchesPlayed || 0} {refUser.matchesPlayed === 1 ? "win" : "wins"}
                    </td>
                    <td className="p-3.5 font-bold text-green-400 whitespace-nowrap">
                      +🪙 {(refUser.totalCommissionGenerated || 0).toFixed(2)}
                    </td>
                    <td className="p-3.5 pr-5 text-right whitespace-nowrap">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${refUser.status === 'SUSPENDED'
                        ? "bg-red-500/10 text-red-400 border border-red-500/20"
                        : refUser.matchesPlayed > 0
                          ? "bg-green-500/10 text-green-400 border border-green-500/20"
                          : "bg-neon-cyan/10 text-neon-cyan border border-neon-cyan/20"
                        }`}>
                        {refUser.status === 'SUSPENDED'
                          ? "SUSPENDED"
                          : refUser.matchesPlayed > 0
                            ? "ACTIVE"
                            : "JOINED"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Referral History Table */}
      <div className="bg-[#12121c] border border-white/10 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-5 border-b border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-white">Referral Commission History</h3>
            <p className="text-xs text-gray-400">Detailed breakdown of earnings from each friend's match win</p>
          </div>
          <span className="text-xs text-gray-400 font-medium">
            Showing last {data?.recentHistory.length || 0} transactions
          </span>
        </div>

        {(!data?.recentHistory || data.recentHistory.length === 0) ? (
          <div className="p-12 text-center text-gray-400 space-y-3">
            <Users size={36} className="mx-auto text-gray-600 mb-2" />
            <p className="text-sm font-medium">No referral commissions earned yet.</p>
            <p className="text-xs text-gray-500 max-w-sm mx-auto">
              Share your referral code <span className="text-neon-cyan font-bold">{data?.referralCode}</span> with friends. Once they register and win their first match, your {data?.stats.commissionPercentage || 2}% commission will appear here!
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-black/40 text-gray-400 uppercase tracking-wider font-semibold border-b border-white/5">
                <tr>
                  <th className="p-3.5 pl-5">Date</th>
                  <th className="p-3.5">Referred Player</th>
                  <th className="p-3.5">Match Entry</th>
                  <th className="p-3.5">Winner's Prize</th>
                  <th className="p-3.5">Extra Profit</th>
                  <th className="p-3.5">Comm %</th>
                  <th className="p-3.5">Earned</th>
                  <th className="p-3.5 pr-5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-gray-300">
                {data.recentHistory.map((tx) => (
                  <tr key={tx.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="p-3.5 pl-5 text-gray-400 whitespace-nowrap">
                      {new Date(tx.createdAt).toLocaleDateString()}
                    </td>
                    <td className="p-3.5 font-medium text-white whitespace-nowrap">
                      {tx.referredName || "Player"}
                    </td>
                    <td className="p-3.5 whitespace-nowrap">
                      🪙 {tx.entryAmount}
                    </td>
                    <td className="p-3.5 text-white font-medium whitespace-nowrap">
                      🪙 {tx.totalPrize}
                    </td>
                    <td className="p-3.5 text-neon-cyan font-semibold whitespace-nowrap">
                      🪙 {tx.extraWinningProfit}
                    </td>
                    <td className="p-3.5 whitespace-nowrap">
                      {tx.commissionPercentage}%
                    </td>
                    <td className="p-3.5 font-bold text-green-400 whitespace-nowrap">
                      +🪙 {tx.commissionAmount.toFixed(2)}
                    </td>
                    <td className="p-3.5 pr-5 text-right whitespace-nowrap">
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-green-500/10 text-green-400 border border-green-500/20">
                        {tx.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Withdrawal Modal */}
      <AnimatePresence>
        {showWithdrawModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] bg-black/70 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#14141e] border border-white/10 rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[88dvh] overflow-y-auto shadow-2xl relative"
            >
              <div className="flex justify-between items-center mb-5 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <ArrowDownToLine className="text-neon-purple" size={20} />
                  <h3 className="font-bold text-white text-base">Withdraw Referral Balance</h3>
                </div>
                <button
                  type="button"
                  aria-label="Close referral withdrawal dialog"
                  onClick={() => setShowWithdrawModal(false)}
                  className="text-gray-400 hover:text-white min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleWithdrawSubmit} className="space-y-4">
                <div className="bg-white/5 p-3 rounded-xl flex justify-between items-center text-xs">
                  <span className="text-gray-400">Available Balance:</span>
                  <span className="font-bold text-neon-cyan text-sm">🪙 {data?.wallet.availableBalance.toFixed(2) || "0.00"}</span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1">
                    Withdrawal Amount (Min 🪙100)
                  </label>
                  <input
                    type="number"
                    min="100"
                    step="0.01"
                    required
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder="Enter amount (e.g. 250)"
                    className="w-full bg-black/50 border border-gray-800 rounded-xl p-3 min-h-[46px] text-white focus:outline-none focus:border-neon-purple text-base sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1">
                    Payout Method
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(["UPI", "BANK", "PHONE"] as const).map((m) => (
                      <button
                        type="button"
                        key={m}
                        onClick={() => {
                          setWithdrawMethod(m);
                          setPaymentAddress("");
                        }}
                        className={`py-2.5 min-h-[44px] text-xs font-bold rounded-lg border transition-all ${withdrawMethod === m
                          ? "border-neon-purple bg-neon-purple/20 text-white"
                          : "border-white/5 bg-white/5 text-gray-400 hover:text-white"
                          }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1">
                    {withdrawMethod === "UPI" ? "UPI ID (e.g. user@okhdfcbank)" : withdrawMethod === "PHONE" ? "10-Digit Phone Number" : "Account Number & IFSC"}
                  </label>
                  <input
                    type={withdrawMethod === "PHONE" ? "tel" : "text"}
                    inputMode={withdrawMethod === "PHONE" ? "numeric" : "text"}
                    pattern={withdrawMethod === "PHONE" ? "[0-9]{10}" : undefined}
                    maxLength={withdrawMethod === "PHONE" ? 10 : undefined}
                    required
                    value={paymentAddress}
                    onChange={(e) =>
                      setPaymentAddress(
                        withdrawMethod === "PHONE"
                          ? sanitizePhoneInput(e.target.value)
                          : e.target.value
                      )
                    }
                    placeholder={
                      withdrawMethod === "UPI"
                        ? "yourname@upi"
                        : withdrawMethod === "PHONE"
                          ? "Enter 10-digit Phone Number"
                          : "Enter payment details"
                    }
                    className="w-full bg-black/50 border border-gray-800 rounded-xl p-3 min-h-[46px] text-white focus:outline-none focus:border-neon-purple text-base sm:text-sm"
                  />
                </div>

                <div className="text-[11px] text-gray-400 bg-black/30 p-2.5 rounded-lg border border-white/5 space-y-1">
                  <p>• Verified manually by administrative team.</p>
                  <p>• Processed into your account within 24 hours.</p>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowWithdrawModal(false)}
                    className="flex-1 py-2.5 min-h-[44px] rounded-xl border border-white/10 text-gray-400 hover:text-white text-sm font-semibold transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={withdrawSubmitting}
                    className="flex-1 py-2.5 min-h-[44px] rounded-xl bg-gradient-to-r from-neon-purple to-neon-pink text-white text-sm font-bold shadow-lg hover:opacity-90 disabled:opacity-50 transition-opacity"
                  >
                    {withdrawSubmitting ? "Submitting..." : "Confirm Request"}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

