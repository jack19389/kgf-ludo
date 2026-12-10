"use client";

import { useState, useEffect, useMemo } from "react";
import { ShieldAlert, AlertTriangle, UserX, Search, Flag, UserCheck, RefreshCw, CheckCircle, ShieldCheck } from "lucide-react";
import toast from "react-hot-toast";

interface FraudAlert {
  id: string;
  userId: string;
  userName?: string;
  userPhone?: string;
  currentStatus?: string;
  reason: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  date: string;
  timestamp: number;
}

export default function AdminFraudPage() {
  const [search, setSearch] = useState("");
  const [alerts, setAlerts] = useState<FraudAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  // Load dismissed alert IDs from local storage or Firestore
  useEffect(() => {
    try {
      const stored = localStorage.getItem("admin_dismissed_fraud_alerts");
      if (stored) {
        setDismissedIds(JSON.parse(stored));
      }
    } catch { }
  }, []);

  const fetchFraudSignals = async () => {
    setLoading(true);
    try {
      const { db } = await import("@/lib/firebase/config");
      const { collection, getDocs, query, limit } = await import("firebase/firestore");

      if (!db) return;

      const [usersSnap, paymentsSnap, matchesSnap] = await Promise.all([
        getDocs(query(collection(db, "users"), limit(100))),
        getDocs(query(collection(db, "paymentRequests"), limit(100))),
        getDocs(query(collection(db, "matches"), limit(100)))
      ]);

      const detectedAlerts: FraudAlert[] = [];

      // 1. Analyze rejected payment requests per user
      const rejectedCounts: Record<string, number> = {};
      paymentsSnap.forEach((doc) => {
        const d = doc.data();
        if (d.status === "REJECTED" && d.userId) {
          rejectedCounts[d.userId] = (rejectedCounts[d.userId] || 0) + 1;
        }
      });

      // 2. Analyze disputed matches per user
      const disputedCounts: Record<string, number> = {};
      matchesSnap.forEach((doc) => {
        const d = doc.data();
        if (d.status === "DISPUTED") {
          if (d.playerA) disputedCounts[d.playerA] = (disputedCounts[d.playerA] || 0) + 1;
          if (d.playerB) disputedCounts[d.playerB] = (disputedCounts[d.playerB] || 0) + 1;
        }
      });

      // 3. Scan users
      usersSnap.forEach((doc) => {
        const u = doc.data();
        const uid = doc.id;
        const name = u.displayName || u.fullName || "User";
        const phone = u.phone || u.phoneNumber || "No phone";
        const status = u.status || "ACTIVE";
        const balance = Number(u.balance || 0);

        // Signal A: Explicitly banned or suspended accounts
        if (status === "BLOCKED" || u.isBanned) {
          detectedAlerts.push({
            id: `FLAG_BAN_${uid}`,
            userId: uid,
            userName: name,
            userPhone: phone,
            currentStatus: "BLOCKED",
            reason: "Account is permanently blocked for policy violation",
            severity: "HIGH",
            date: "Active",
            timestamp: Date.now()
          });
        } else if (status === "SUSPENDED" || u.isSuspended) {
          detectedAlerts.push({
            id: `FLAG_SUSP_${uid}`,
            userId: uid,
            userName: name,
            userPhone: phone,
            currentStatus: "SUSPENDED",
            reason: "Account temporarily suspended for security review",
            severity: "MEDIUM",
            date: "Active",
            timestamp: Date.now()
          });
        }

        // Signal B: Repeated rejected deposits (Fake UTR / Spam)
        const rejections = rejectedCounts[uid] || 0;
        if (rejections >= 2) {
          detectedAlerts.push({
            id: `FLAG_REJ_${uid}`,
            userId: uid,
            userName: name,
            userPhone: phone,
            currentStatus: status,
            reason: `${rejections} Rejected Deposit Attempts (Suspected invalid/fake UTR submissions)`,
            severity: "HIGH",
            date: "Recent",
            timestamp: Date.now()
          });
        }

        // Signal C: Disputed matches frequency
        const disputes = disputedCounts[uid] || 0;
        if (disputes >= 1) {
          detectedAlerts.push({
            id: `FLAG_DISP_${uid}`,
            userId: uid,
            userName: name,
            userPhone: phone,
            currentStatus: status,
            reason: `Involved in contested match dispute (#${disputes} active disputes)`,
            severity: disputes >= 2 ? "HIGH" : "MEDIUM",
            date: "Recent",
            timestamp: Date.now()
          });
        }

        // Signal D: Unusually high wallet balance (> 100,000 coins)
        if (balance >= 100000 && !u.role?.includes("ADMIN")) {
          detectedAlerts.push({
            id: `FLAG_BAL_${uid}`,
            userId: uid,
            userName: name,
            userPhone: phone,
            currentStatus: status,
            reason: `Abnormally high coin balance (🪙${balance.toLocaleString()})`,
            severity: "LOW",
            date: "Active",
            timestamp: Date.now()
          });
        }
      });

      setAlerts(detectedAlerts);
    } catch (err: any) {
      console.error("Fraud monitoring fetch error:", err);
      toast.error("Failed to scan fraud database: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFraudSignals();
  }, []);

  const handleStatusChange = async (userId: string, newStatus: "ACTIVE" | "SUSPENDED" | "BLOCKED") => {
    try {
      setActionLoading(`${userId}_${newStatus}`);
      const loadingToast = toast.loading(`Updating user status to ${newStatus}...`);

      const { auth } = await import("@/lib/firebase/config");
      const token = await auth.currentUser?.getIdToken();

      if (!token) {
        toast.error("Not authenticated as admin", { id: loadingToast });
        return;
      }

      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ targetUserId: userId, status: newStatus })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update status");

      toast.success(`User ${userId} status set to ${newStatus}`, { id: loadingToast });
      fetchFraudSignals();
    } catch (err: any) {
      toast.error(err.message || "Action failed");
    } finally {
      setActionLoading(null);
    }
  };

  const handleDismiss = (alertId: string) => {
    const updated = [...dismissedIds, alertId];
    setDismissedIds(updated);
    try {
      localStorage.setItem("admin_dismissed_fraud_alerts", JSON.stringify(updated));
    } catch { }
    toast.success("Alert dismissed.");
  };

  const filteredAlerts = useMemo(() => {
    return alerts.filter((alert) => {
      if (dismissedIds.includes(alert.id)) return false;
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        alert.userId.toLowerCase().includes(q) ||
        alert.reason.toLowerCase().includes(q) ||
        alert.userName?.toLowerCase().includes(q) ||
        alert.userPhone?.toLowerCase().includes(q)
      );
    });
  }, [alerts, dismissedIds, search]);

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-7xl mx-auto">
      <header className="mb-6 sm:mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
            <ShieldAlert className="text-red-500 shrink-0" size={28} />
            <span>Fraud &amp; Risk Monitoring</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Live heuristic risk detection scanning deposit spammers, dispute frequency, and suspended accounts.</p>
        </div>
        <button
          onClick={fetchFraudSignals}
          disabled={loading}
          className="px-4 py-2.5 sm:py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-lg text-sm font-bold flex items-center justify-center gap-2 transition-colors self-start sm:self-auto"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          Rescan System
        </button>
      </header>

      <div className="bg-[#14141e] border border-red-500/20 rounded-xl overflow-hidden shadow-2xl">
        <div className="p-4 border-b border-gray-800 bg-[#0f0f13] flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <h3 className="text-white font-bold flex items-center gap-2">
            <Flag className="text-red-400 shrink-0" size={18} />
            <span>Active Risk Signals ({filteredAlerts.length})</span>
          </h3>
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search User ID, Name, Phone..."
              className="bg-[#1a1a24] border border-gray-800 text-white pl-9 pr-4 py-2 sm:py-1.5 rounded-lg focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 text-sm w-full sm:w-64"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center p-16 space-y-3">
            <RefreshCw className="animate-spin text-red-500" size={32} />
            <p className="text-gray-400 text-sm">Auditing transaction patterns & user risk scores...</p>
          </div>
        ) : filteredAlerts.length === 0 ? (
          <div className="p-16 text-center">
            <ShieldCheck className="mx-auto text-green-400 mb-3" size={48} />
            <h3 className="text-xl font-bold text-white">System Risk Low</h3>
            <p className="text-gray-400 text-sm mt-1 max-w-md mx-auto">
              No suspicious fake UTR submissions, unverified high balances, or unhandled account suspensions detected.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#0f0f13] text-gray-400 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-6 py-4 font-semibold">User</th>
                  <th className="px-6 py-4 font-semibold">Flag Reason</th>
                  <th className="px-6 py-4 font-semibold">Severity</th>
                  <th className="px-6 py-4 font-semibold">Account State</th>
                  <th className="px-6 py-4 font-semibold text-right">Intervention</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800 text-gray-300 text-sm">
                {filteredAlerts.map((alert) => (
                  <tr key={alert.id} className="hover:bg-gray-800/30 transition-colors">
                    <td className="px-6 py-4">
                      <p className="font-bold text-white">{alert.userName}</p>
                      <p className="font-mono text-xs text-neon-purple mt-0.5">{alert.userId}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{alert.userPhone}</p>
                    </td>
                    <td className="px-6 py-4 font-medium max-w-md">
                      <p className="text-gray-200">{alert.reason}</p>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`px-2.5 py-1 rounded text-xs font-bold inline-block ${alert.severity === "HIGH"
                          ? "bg-red-500/10 text-red-400 border border-red-500/30"
                          : alert.severity === "MEDIUM"
                            ? "bg-orange-500/10 text-orange-400 border border-orange-500/30"
                            : "bg-yellow-500/10 text-yellow-400 border border-yellow-500/30"
                          }`}
                      >
                        {alert.severity}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-bold ${alert.currentStatus === "BLOCKED"
                          ? "bg-red-900/40 text-red-400 border border-red-700/50"
                          : alert.currentStatus === "SUSPENDED"
                            ? "bg-orange-900/40 text-orange-400 border border-orange-700/50"
                            : "bg-green-500/10 text-green-400"
                          }`}
                      >
                        {alert.currentStatus || "ACTIVE"}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex justify-end items-center gap-2">
                        {alert.currentStatus === "BLOCKED" || alert.currentStatus === "SUSPENDED" ? (
                          <button
                            onClick={() => handleStatusChange(alert.userId, "ACTIVE")}
                            disabled={actionLoading !== null}
                            className="px-3 py-1.5 bg-green-500/20 text-green-400 hover:bg-green-500 hover:text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5"
                            title="Reactivate Account"
                          >
                            <UserCheck size={14} /> Restore
                          </button>
                        ) : (
                          <>
                            <button
                              onClick={() => handleStatusChange(alert.userId, "SUSPENDED")}
                              disabled={actionLoading !== null}
                              className="px-2.5 py-1.5 bg-orange-500/10 text-orange-400 hover:bg-orange-500 hover:text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1"
                              title="Suspend Account"
                            >
                              <AlertTriangle size={14} /> Suspend
                            </button>
                            <button
                              onClick={() => handleStatusChange(alert.userId, "BLOCKED")}
                              disabled={actionLoading !== null}
                              className="px-2.5 py-1.5 bg-red-500/10 text-red-400 hover:bg-red-500 hover:text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1"
                              title="Permanently Block"
                            >
                              <UserX size={14} /> Block
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => handleDismiss(alert.id)}
                          className="p-1.5 bg-gray-800 text-gray-400 hover:text-white rounded-lg transition-colors text-xs"
                          title="Dismiss False Alarm"
                        >
                          <CheckCircle size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
