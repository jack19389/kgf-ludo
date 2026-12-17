"use client";

import { useState, useEffect, useRef } from "react";
import { CreditCard, CheckCircle, XCircle, Search, Clock, Image as ImageIcon, Undo2, Settings, Copy, X, ShieldCheck } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";
import { sanitizeUrl } from "@/lib/utils/sanitize";
import { isDepositRequestExpired, QR_DEPOSIT_MAX_AMOUNT } from "@/lib/payments/depositRules";

export default function AdminPaymentsPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"ALL" | "PENDING" | "AWAITING_ADMIN" | "VERIFIED" | "REJECTED" | "CANCELLED">("AWAITING_ADMIN");
  const [payments, setPayments] = useState<any[]>([]);
  const [usersMap, setUsersMap] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [approveTarget, setApproveTarget] = useState<any | null>(null);
  const [bankVerifiedChecked, setBankVerifiedChecked] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<any | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [previewScreenshotUrl, setPreviewScreenshotUrl] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const expireSweepAttemptedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: () => void = () => { };

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot }) => {
        if (cancelled || !db) return;
        unsubscribe = onSnapshot(collection(db, "users"), (snapshot) => {
          const map: Record<string, any> = {};
          snapshot.forEach((doc) => {
            map[doc.id] = doc.data();
          });
          setUsersMap(map);
        });
      });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Sweep any stale payments older than 15 minutes on load and whenever a row crosses expiresAt
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const triggerSweep = async () => {
      try {
        const token = await user.getIdToken();
        if (cancelled || !token) return;
        await fetch("/api/payments/expire", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ scope: "all" }),
        });
      } catch {
        // Ignore transient network errors
      }
    };

    void triggerSweep();

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    const activeItems = payments.filter(
      (p) => (p.status === "AWAITING_ADMIN" || p.status === "PENDING") && Number(p.expiresAt) > 0
    );
    if (activeItems.length === 0) return;

    const ticker = setInterval(() => {
      const currentNow = Date.now();
      setNowMs(currentNow);

      const newlyExpired = activeItems
        .filter((p) => isDepositRequestExpired(p, currentNow) && !expireSweepAttemptedRef.current.has(p.orderId || p.id))
        .map((p) => p.orderId || p.id);

      if (newlyExpired.length > 0 && user) {
        newlyExpired.forEach((id) => expireSweepAttemptedRef.current.add(id));
        user.getIdToken().then((token) => {
          fetch("/api/payments/expire", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ scope: "all" }),
          }).catch(() => {});
        });
      }
    }, 1000);

    return () => clearInterval(ticker);
  }, [payments, user]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: () => void = () => { };

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, limit, onSnapshot, orderBy, query }) => {
        if (cancelled || !db) return;
        const q = query(collection(db, "paymentRequests"), orderBy("createdAt", "desc"), limit(250));
        unsubscribe = onSnapshot(q, (snapshot) => {
          const reqs: any[] = [];
          snapshot.forEach((doc) => {
            reqs.push({ id: doc.id, ...doc.data() });
          });
          setPayments(reqs);
          setLoading(false);
        }, (error) => {
          console.error("Firestore Error:", error);
          toast.error(`Database Error: ${error.message}`);
          setLoading(false);
        });
      });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Sweep any stale payments older than 15 minutes on load and whenever a row crosses expiresAt
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const triggerSweep = async () => {
      try {
        const token = await user.getIdToken();
        if (cancelled || !token) return;
        await fetch("/api/payments/expire", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ scope: "all" }),
        });
      } catch {
        // Ignore transient network errors
      }
    };

    void triggerSweep();

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    const activeItems = payments.filter(
      (p) => (p.status === "AWAITING_ADMIN" || p.status === "PENDING") && Number(p.expiresAt) > 0
    );
    if (activeItems.length === 0) return;

    const ticker = setInterval(() => {
      const currentNow = Date.now();
      setNowMs(currentNow);

      const newlyExpired = activeItems
        .filter((p) => isDepositRequestExpired(p, currentNow) && !expireSweepAttemptedRef.current.has(p.orderId || p.id))
        .map((p) => p.orderId || p.id);

      if (newlyExpired.length > 0 && user) {
        newlyExpired.forEach((id) => expireSweepAttemptedRef.current.add(id));
        user.getIdToken().then((token) => {
          fetch("/api/payments/expire", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ scope: "all" }),
          }).catch(() => {});
        });
      }
    }, 1000);

    return () => clearInterval(ticker);
  }, [payments, user]);

  const submitAction = async (
    action: 'VERIFY' | 'REJECT' | 'UNDO',
    orderId: string,
    extra: { rejectionReason?: string; verificationConfirmed?: boolean } = {}
  ) => {
    setActionLoading(orderId);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ orderId, action, ...extra })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to process ${action}`);

      toast.success(
        action === 'VERIFY'
          ? 'Deposit verified and coins credited!'
          : action === 'REJECT'
            ? 'Deposit rejected and user notified.'
            : 'Action undone successfully.'
      );
      setApproveTarget(null);
      setBankVerifiedChecked(false);
      setRejectTarget(null);
      setRejectionReason("");
    } catch (error: any) {
      toast.error(error.message || `Failed to process ${action}`);
    } finally {
      setActionLoading(null);
    }
  };

  const handleAction = async (action: 'VERIFY' | 'REJECT' | 'UNDO', payment: any) => {
    if (action === 'VERIFY') {
      setBankVerifiedChecked(false);
      setApproveTarget(payment);
      return;
    }
    if (action === 'REJECT') {
      setRejectionReason("");
      setRejectTarget(payment);
      return;
    }
    if (!window.confirm(`Are you sure you want to UNDO the last action on this payment?`)) return;
    await submitAction('UNDO', payment.orderId);
  };

  const filteredPayments = payments.filter((p) => {
    const currentName = usersMap[p.userId]?.displayName || p.userName;
    const currentPhone = usersMap[p.userId]?.phoneNumber || usersMap[p.userId]?.phone || p.userPhone;

    const matchesSearch =
      p.orderId.toLowerCase().includes(search.toLowerCase()) ||
      currentName?.toLowerCase().includes(search.toLowerCase()) ||
      currentPhone?.toLowerCase().includes(search.toLowerCase()) ||
      (p.upiId && p.upiId.toLowerCase().includes(search.toLowerCase())) ||
      (p.utr && p.utr.toLowerCase().includes(search.toLowerCase()));

    if (!matchesSearch) return false;
    if (filter !== "ALL" && p.status !== filter) return false;
    return true;
  });

  const stats = {
    pending: payments.filter(p => p.status === 'PENDING' && !isDepositRequestExpired(p, nowMs)).length,
    awaiting: payments.filter(p => p.status === 'AWAITING_ADMIN' && !isDepositRequestExpired(p, nowMs)).length,
    verified: payments.filter(p => p.status === 'VERIFIED').length,
    rejected: payments.filter(p => p.status === 'REJECTED').length,
    cancelled: payments.filter(p => p.status === 'CANCELLED').length,
    totalCoins: payments.filter(p => p.status === 'VERIFIED').reduce((acc, p) => acc + (p.creditedCoins || 0), 0)
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500">
      <header className="mb-6 sm:mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
            <CreditCard className="text-neon-purple shrink-0" size={28} />
            <span>PAYMENT VERIFICATION</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Review UTRs/screenshots, verify deposits, and undo mistakes.</p>
          <a href="/admin/payments/settings" className="inline-flex items-center gap-2 mt-3 sm:mt-4 px-4 py-2 bg-gray-800 hover:bg-gray-700 text-white text-sm font-bold rounded-lg transition-colors border border-gray-700">
            <Settings size={16} /> QR Settings
          </a>
        </div>
        <div className="relative w-full lg:w-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search Name, UTR, Order..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2.5 sm:py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-full sm:w-72 text-sm"
          />
        </div>
      </header>

      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 mb-6">
        <div className="bg-[#14141e] p-3.5 sm:p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Pending (No action)</p>
          <p className="text-lg sm:text-xl font-bold text-gray-400">{stats.pending}</p>
        </div>
        <div className="bg-[#14141e] p-3.5 sm:p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Awaiting Verification</p>
          <p className="text-lg sm:text-xl font-bold text-yellow-500">{stats.awaiting}</p>
        </div>
        <div className="bg-[#14141e] p-3.5 sm:p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Verified Payments</p>
          <p className="text-lg sm:text-xl font-bold text-green-400">{stats.verified}</p>
        </div>
        <div className="bg-[#14141e] p-3.5 sm:p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Rejected Payments</p>
          <p className="text-lg sm:text-xl font-bold text-red-500">{stats.rejected}</p>
        </div>
        <div className="col-span-2 sm:col-span-1 bg-[#14141e] p-3.5 sm:p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Total Coins Credited</p>
          <p className="text-lg sm:text-xl font-bold text-neon-purple">🪙 {stats.totalCoins}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex space-x-1 border-b border-gray-800 mb-6 overflow-x-auto no-scrollbar">
        {["AWAITING_ADMIN", "PENDING", "VERIFIED", "REJECTED", "CANCELLED", "ALL"].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f as any)}
            className={`px-4 py-2.5 font-medium text-xs sm:text-sm transition-colors relative flex items-center gap-2 whitespace-nowrap shrink-0 ${filter === f ? "text-neon-purple font-bold" : "text-gray-400 hover:text-white"}`}
          >
            <span>{f.replace('_', ' ')}</span>
            {f === "AWAITING_ADMIN" && stats.awaiting > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-yellow-500/20 text-yellow-400 text-[10px] font-black border border-yellow-500/40">
                {stats.awaiting}
              </span>
            )}
            {f === "CANCELLED" && stats.cancelled > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-gray-700/60 text-gray-300 text-[10px] font-black border border-gray-600/60">
                {stats.cancelled}
              </span>
            )}
            {filter === f && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-neon-purple shadow-[0_0_10px_#8b5cf6]" />}
          </button>
        ))}
      </div>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">User Details</th>
                <th className="px-6 py-4 font-medium">Payment Info</th>
                <th className="px-6 py-4 font-medium">Proof</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {loading ? (
                <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">Loading payments...</td></tr>
              ) : filteredPayments.length === 0 ? (
                <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">No payment requests found.</td></tr>
              ) : filteredPayments.map((p) => (
                <tr key={p.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4">
                    <div className="font-bold text-white">{usersMap[p.userId]?.displayName || p.userName || "Unknown"}</div>
                    <div className="text-xs text-gray-500 mt-0.5">{usersMap[p.userId]?.phoneNumber || usersMap[p.userId]?.phone || p.userPhone}</div>
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="text-[11px] text-gray-400 font-mono bg-black/40 px-1.5 py-0.5 rounded border border-gray-800 select-all" title="User UID">
                        UID: {p.userId}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(p.userId);
                          toast.success("User UID copied!");
                        }}
                        className="text-gray-500 hover:text-neon-cyan p-0.5 transition-colors"
                        title="Copy UID"
                      >
                        <Copy size={11} />
                      </button>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${p.depositMethod === 'UPI_ID_MANUAL' || Number(p.requestedCoins || 0) > QR_DEPOSIT_MAX_AMOUNT
                          ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                          : "bg-cyan-500/15 text-neon-cyan border-cyan-500/40"
                          }`}
                      >
                        {p.depositMethod === 'UPI_ID_MANUAL' || Number(p.requestedCoins || 0) > QR_DEPOSIT_MAX_AMOUNT
                          ? "UPI ID (> ₹2,000)"
                          : "QR Only (≤ ₹2,000)"}
                      </span>
                    </div>
                    <div className="text-sm mt-1.5">Deposit: <span className="font-bold text-white">₹{Number(p.requestedCoins || 0).toLocaleString("en-IN")}</span> <span className="text-xs text-gray-400">(🪙 {p.requestedCoins})</span></div>
                    <div className="text-sm mt-0.5">Payable: <span className="font-bold font-mono text-neon-purple">₹{p.paymentAmount}</span></div>
                    {p.upiId && (
                      <div className="text-xs text-gray-300 mt-1">
                        Admin UPI: <span className="font-mono text-neon-cyan select-all">{p.upiId}</span>
                      </div>
                    )}
                    <div className="text-xs text-gray-500 mt-1 font-mono">{p.orderId}</div>
                    <div className="text-xs text-gray-600 mt-1 text-nowrap">Created: {new Date(p.createdAt).toLocaleString()}</div>
                    {(p.submittedAt || p.userSubmittedAt) && (
                      <div className="text-xs text-yellow-500 mt-0.5 text-nowrap">
                        Submitted: {new Date(p.submittedAt || p.userSubmittedAt).toLocaleString()}
                      </div>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    {p.utr ? (
                      <div className="flex items-center gap-1.5 w-max">
                        <div className="text-sm font-mono bg-gray-900 px-2.5 py-1 rounded border border-gray-700 text-green-400 select-all">
                          UTR: {p.utr}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(p.utr);
                            toast.success("UTR copied!");
                          }}
                          className="text-gray-400 hover:text-white p-1"
                          title="Copy UTR"
                        >
                          <Copy size={13} />
                        </button>
                      </div>
                    ) : (
                      <div className="text-xs text-gray-500">No UTR</div>
                    )}
                    {p.screenshotUrl && (
                      <div className="flex items-center gap-2 mt-2">
                        <button
                          type="button"
                          onClick={() => setPreviewScreenshotUrl(sanitizeUrl(p.screenshotUrl))}
                          className="flex items-center gap-1 text-xs font-bold text-blue-400 hover:text-blue-300 underline"
                        >
                          <ImageIcon size={14} /> View Screenshot
                        </button>
                      </div>
                    )}
                    {p.rejectionReason && p.status === 'REJECTED' && (
                      <div className="text-xs text-red-400 mt-2 max-w-[220px] break-words">
                        Reason: {p.rejectionReason}
                      </div>
                    )}
                    {p.cancellationReason && p.status === 'CANCELLED' && (
                      <div className="text-xs text-gray-400 mt-2 max-w-[220px] break-words">
                        {p.cancellationReason}
                      </div>
                    )}
                    {(p.status === 'AWAITING_ADMIN' || p.status === 'PENDING') && Number(p.expiresAt) > 0 && (
                      isDepositRequestExpired(p, nowMs) ? (
                        <div className="text-xs text-red-500 mt-2 font-bold">
                          Expired (Auto-cancelling...)
                        </div>
                      ) : (
                        <div className="text-xs text-amber-300 mt-2 font-mono font-semibold">
                          Auto-cancels in {Math.floor((Number(p.expiresAt) - nowMs) / 60000)}:{Math.floor(((Number(p.expiresAt) - nowMs) % 60000) / 1000).toString().padStart(2, '0')}
                        </div>
                      )
                    )}
                  </td>
                  <td className="px-6 py-4">
                    {p.status === 'PENDING' && <span className="px-2 py-1 bg-gray-800 text-gray-400 rounded text-xs font-bold flex items-center gap-1 w-max"><Clock size={12} /> Pending</span>}
                    {p.status === 'AWAITING_ADMIN' && <span className="px-2 py-1 bg-yellow-500/10 text-yellow-500 rounded text-xs font-bold flex items-center gap-1 w-max"><Clock size={12} /> Awaiting Admin</span>}
                    {p.status === 'VERIFIED' && <span className="px-2 py-1 bg-green-500/10 text-green-400 rounded text-xs font-bold flex items-center gap-1 w-max"><CheckCircle size={12} /> Verified</span>}
                    {p.status === 'REJECTED' && <span className="px-2 py-1 bg-red-500/10 text-red-500 rounded text-xs font-bold flex items-center gap-1 w-max"><XCircle size={12} /> Rejected</span>}
                    {p.status === 'CANCELLED' && <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold flex items-center gap-1 w-max"><XCircle size={12} /> {p.autoCancelled ? 'Auto-Cancelled' : 'Cancelled'}</span>}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2 flex-wrap w-max ml-auto">
                      {(p.status === 'PENDING' || p.status === 'AWAITING_ADMIN') && !isDepositRequestExpired(p, nowMs) && (
                        <>
                          <button
                            disabled={actionLoading === p.orderId}
                            onClick={() => handleAction("VERIFY", p)}
                            className="px-3 py-1.5 bg-green-500 text-white hover:bg-green-600 rounded text-xs font-bold transition-colors disabled:opacity-50 shadow-[0_0_10px_rgba(34,197,94,0.3)]"
                          >
                            APPROVE
                          </button>
                          <button
                            disabled={actionLoading === p.orderId}
                            onClick={() => handleAction("REJECT", p)}
                            className="px-3 py-1.5 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded text-xs font-bold transition-colors disabled:opacity-50"
                          >
                            REJECT
                          </button>
                        </>
                      )}
                      {p.undoAvailable && (
                        <button
                          disabled={actionLoading === p.orderId}
                          onClick={() => handleAction("UNDO", p)}
                          className="px-3 py-1.5 bg-gray-800 text-gray-300 hover:bg-gray-700 hover:text-white border border-gray-600 rounded text-xs font-bold transition-colors disabled:opacity-50 flex items-center gap-1"
                        >
                          <Undo2 size={12} /> UNDO
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Screenshot Lightbox Modal */}
      {previewScreenshotUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewScreenshotUrl(null)}
        >
          <div
            className="bg-[#14141e] border border-gray-700 rounded-2xl max-w-2xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <ImageIcon size={16} className="text-blue-400" /> Payment Screenshot
              </h3>
              <div className="flex items-center gap-3">
                <a
                  href={previewScreenshotUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-blue-400 hover:underline font-semibold"
                >
                  Open Full Tab
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewScreenshotUrl(null)}
                  className="p-1.5 rounded-lg bg-gray-800 text-gray-300 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="bg-black rounded-xl overflow-hidden max-h-[75vh] flex items-center justify-center border border-gray-800">
              <img
                src={previewScreenshotUrl}
                alt="Deposit proof"
                className="max-h-[72vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Approve Deposit Modal */}
      {approveTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#14141e] border border-emerald-500/40 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <ShieldCheck size={20} className="text-emerald-400" /> Verify & Approve Deposit
              </h3>
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="p-1.5 rounded-lg bg-gray-800 text-gray-300 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-[#0d0d14] border border-gray-800 rounded-xl p-3.5 text-xs space-y-1.5 text-gray-300">
              <div className="flex justify-between">
                <span className="text-gray-500">User:</span>
                <span className="font-bold text-white">{usersMap[approveTarget.userId]?.displayName || approveTarget.userName || "Unknown"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Coins to Credit:</span>
                <span className="font-extrabold text-emerald-400">₹{Number(approveTarget.requestedCoins || 0).toLocaleString("en-IN")} (🪙 {approveTarget.requestedCoins})</span>
              </div>
              {approveTarget.upiId && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Admin UPI ID:</span>
                  <span className="font-mono text-neon-cyan">{approveTarget.upiId}</span>
                </div>
              )}
              {approveTarget.utr && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Submitted UTR:</span>
                  <span className="font-mono text-green-400">{approveTarget.utr}</span>
                </div>
              )}
            </div>

            {approveTarget.screenshotUrl && (
              <button
                type="button"
                onClick={() => setPreviewScreenshotUrl(sanitizeUrl(approveTarget.screenshotUrl))}
                className="w-full py-2 px-3 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <ImageIcon size={14} /> View Submitted Screenshot
              </button>
            )}

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 cursor-pointer text-xs text-gray-200 leading-relaxed">
              <input
                type="checkbox"
                checked={bankVerifiedChecked}
                onChange={(e) => setBankVerifiedChecked(e.target.checked)}
                className="mt-0.5 rounded border-gray-600 accent-emerald-500"
              />
              <span>
                I have verified bank / UPI transaction records confirming exact payment of{" "}
                <strong>₹{approveTarget.paymentAmount}</strong> is settled and successful (not pending, failed, or reversed).
              </span>
            </label>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="flex-1 py-2.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!bankVerifiedChecked || actionLoading === approveTarget.orderId}
                onClick={() =>
                  submitAction("VERIFY", approveTarget.orderId, {
                    verificationConfirmed: bankVerifiedChecked,
                  })
                }
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-50"
              >
                {actionLoading === approveTarget.orderId ? "Crediting..." : "Confirm & Credit"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Deposit Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#14141e] border border-red-500/40 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <XCircle size={20} className="text-red-400" /> Reject Deposit Request
              </h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1.5 rounded-lg bg-gray-800 text-gray-300 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-[#0d0d14] border border-gray-800 rounded-xl p-3 text-xs space-y-1 text-gray-300">
              <p>User: <strong className="text-white">{usersMap[rejectTarget.userId]?.displayName || rejectTarget.userName || "Unknown"}</strong></p>
              <p>Amount: <strong className="text-white">₹{Number(rejectTarget.requestedCoins || 0).toLocaleString("en-IN")}</strong></p>
              {rejectTarget.utr && <p>UTR: <span className="font-mono text-yellow-400">{rejectTarget.utr}</span></p>}
            </div>

            <div className="space-y-2">
              <label htmlFor="admin-reject-reason" className="block text-xs font-bold text-gray-200">
                Rejection Reason <span className="text-red-400">*</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  "UTR not found in bank statement",
                  "Amount mismatch",
                  "Payment pending/failed",
                  "Invalid or edited screenshot",
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRejectionReason(preset)}
                    className="px-2 py-1 rounded-md bg-gray-800 hover:bg-gray-700 text-[11px] text-gray-300 border border-gray-700"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <textarea
                id="admin-reject-reason"
                rows={3}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Enter reason for rejecting this deposit..."
                className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-3 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-red-500"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="flex-1 py-2.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!rejectionReason.trim() || actionLoading === rejectTarget.orderId}
                onClick={() =>
                  submitAction("REJECT", rejectTarget.orderId, {
                    rejectionReason: rejectionReason.trim(),
                  })
                }
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold disabled:opacity-50"
              >
                {actionLoading === rejectTarget.orderId ? "Rejecting..." : "Reject Deposit"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
