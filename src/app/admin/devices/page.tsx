"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ShieldAlert,
  Laptop,
  Monitor,
  Smartphone,
  Tablet,
  RefreshCw,
  LogOut,
  History,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Users,
  Activity,
  Lock,
  MapPin,
  Globe,
  Search,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";
import {
  AdminLoginEventType,
  AdminLoginHistoryRecord,
  AdminSessionRecord,
  isSuperAdminAccount,
} from "@/lib/admin/sessions";
import { getStoredAdminSessionId } from "@/lib/admin/clientSession";

interface DeviceDashboardStats {
  totalAdminAccounts: number;
  activeSessions: number;
  loggedInDevices: number;
  recentLoginAttempts: number;
  failedLoginAttempts: number;
}

type SessionRow = AdminSessionRecord & { isCurrentSession?: boolean };

export default function AdminDevicesPage() {
  const { user, profile } = useAuth();
  const isSuperAdmin = isSuperAdminAccount({
    role: profile?.role,
    email: profile?.email || user?.email || null,
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stats, setStats] = useState<DeviceDashboardStats>({
    totalAdminAccounts: 0,
    activeSessions: 0,
    loggedInDevices: 0,
    recentLoginAttempts: 0,
    failedLoginAttempts: 0,
  });
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [history, setHistory] = useState<AdminLoginHistoryRecord[]>([]);
  const [sessionFilter, setSessionFilter] = useState<"ACTIVE" | "ALL">("ACTIVE");

  // Login History filters
  const [emailFilter, setEmailFilter] = useState("");
  const [deviceFilter, setDeviceFilter] = useState<"ALL" | "Desktop" | "Laptop" | "Tablet" | "Mobile">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | AdminLoginEventType>("ALL");
  const [dateRangeFilter, setDateRangeFilter] = useState<"24h" | "7d" | "30d" | "ALL">("7d");

  // Remote logout confirmation modal
  const [confirmModal, setConfirmModal] = useState<
    | { type: "ONE"; session: SessionRow }
    | { type: "ALL_OTHER"; count: number }
    | null
  >(null);
  const [revoking, setRevoking] = useState(false);

  // Clear history confirmation modal (Super Admin only)
  const [clearHistoryOpen, setClearHistoryOpen] = useState(false);
  const [includeEndedSessions, setIncludeEndedSessions] = useState(true);
  const [clearingHistory, setClearingHistory] = useState(false);

  const fetchDevicesData = useCallback(
    async (silent: boolean = false) => {
      if (!user || !isSuperAdmin) {
        setLoading(false);
        return;
      }
      if (!silent) setRefreshing(true);
      try {
        const token = await user.getIdToken();
        const storedSid = getStoredAdminSessionId();
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
        };
        if (storedSid) {
          headers["x-admin-session-id"] = storedSid;
        }
        const res = await fetch("/api/admin/devices", { headers });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to load admin device sessions");
        }
        setStats(
          data.stats || {
            totalAdminAccounts: 0,
            activeSessions: 0,
            loggedInDevices: 0,
            recentLoginAttempts: 0,
            failedLoginAttempts: 0,
          }
        );
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
        setHistory(Array.isArray(data.history) ? data.history : []);
      } catch (err: any) {
        if (!silent) {
          toast.error(err.message || "Error loading device management data");
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user, isSuperAdmin]
  );

  useEffect(() => {
    fetchDevicesData(false);
  }, [fetchDevicesData]);

  // Real-time listeners to keep device list & login history fresh automatically
  useEffect(() => {
    if (!isSuperAdmin) return;
    let unsubSessions: () => void = () => {};
    let unsubHistory: () => void = () => {};
    let active = true;

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot, query, orderBy, limit }) => {
        if (!db || !active) return;

        unsubSessions = onSnapshot(
          query(collection(db, "adminSessions"), orderBy("lastActiveAt", "desc"), limit(100)),
          () => {
            fetchDevicesData(true);
          },
          () => {}
        );
        unsubHistory = onSnapshot(
          query(collection(db, "adminLoginHistory"), orderBy("timestamp", "desc"), limit(50)),
          () => {
            fetchDevicesData(true);
          },
          () => {}
        );
      });
    });

    return () => {
      active = false;
      unsubSessions();
      unsubHistory();
    };
  }, [isSuperAdmin, fetchDevicesData]);

  const handleConfirmRevoke = async () => {
    if (!confirmModal || !user) return;
    setRevoking(true);
    try {
      const token = await user.getIdToken();
      const storedSid = getStoredAdminSessionId();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      };
      if (storedSid) {
        headers["x-admin-session-id"] = storedSid;
      }

      const payload =
        confirmModal.type === "ONE"
          ? { action: "REVOKE_ONE", sessionId: confirmModal.session.sessionId }
          : { action: "REVOKE_ALL_OTHER" };

      const res = await fetch("/api/admin/devices/revoke", {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to revoke session");
      }

      toast.success(
        confirmModal.type === "ALL_OTHER"
          ? `Logged out ${data.revokedCount || 0} other active session(s).`
          : "Device session logged out remotely."
      );
      setConfirmModal(null);
      await fetchDevicesData(true);
    } catch (err: any) {
      toast.error(err.message || "Failed to revoke device session");
    } finally {
      setRevoking(false);
    }
  };

  const handleConfirmClearHistory = async () => {
    if (!user || !isSuperAdmin) return;
    setClearingHistory(true);
    try {
      const token = await user.getIdToken();
      const storedSid = getStoredAdminSessionId();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      };
      if (storedSid) {
        headers["x-admin-session-id"] = storedSid;
      }

      const res = await fetch("/api/admin/devices/history", {
        method: "DELETE",
        headers,
        body: JSON.stringify({ includeEndedSessions }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to clear admin login history");
      }

      toast.success(
        `Cleared ${data.deletedHistoryCount || 0} history record(s)${
          data.deletedEndedSessionsCount
            ? ` and ${data.deletedEndedSessionsCount} ended session(s)`
            : ""
        }.`
      );
      setClearHistoryOpen(false);
      await fetchDevicesData(true);
    } catch (err: any) {
      toast.error(err.message || "Failed to clear admin login history");
    } finally {
      setClearingHistory(false);
    }
  };

  const otherActiveSessionsCount = useMemo(
    () => sessions.filter((s) => s.status === "ACTIVE" && !s.isCurrentSession).length,
    [sessions]
  );

  const endedSessionsCount = useMemo(
    () => sessions.filter((s) => s.status !== "ACTIVE").length,
    [sessions]
  );

  const visibleSessions = useMemo(() => {
    if (sessionFilter === "ACTIVE") {
      return sessions.filter((s) => s.status === "ACTIVE");
    }
    return sessions;
  }, [sessions, sessionFilter]);

  const filteredHistory = useMemo(() => {
    const now = Date.now();
    const cutoff =
      dateRangeFilter === "24h"
        ? now - 24 * 60 * 60 * 1000
        : dateRangeFilter === "7d"
          ? now - 7 * 24 * 60 * 60 * 1000
          : dateRangeFilter === "30d"
            ? now - 30 * 24 * 60 * 60 * 1000
            : 0;

    const emailQ = emailFilter.trim().toLowerCase();

    return history.filter((item) => {
      if (cutoff > 0 && Number(item.timestamp || 0) < cutoff) return false;
      if (deviceFilter !== "ALL" && item.deviceType !== deviceFilter) return false;
      if (statusFilter !== "ALL" && item.eventType !== statusFilter) return false;
      if (emailQ && !String(item.adminEmail || "").toLowerCase().includes(emailQ)) {
        return false;
      }
      return true;
    });
  }, [history, emailFilter, deviceFilter, statusFilter, dateRangeFilter]);

  const getDeviceIcon = (deviceType?: string) => {
    switch (deviceType) {
      case "Mobile":
        return <Smartphone size={16} className="text-neon-cyan shrink-0" />;
      case "Tablet":
        return <Tablet size={16} className="text-amber-400 shrink-0" />;
      case "Laptop":
        return <Laptop size={16} className="text-neon-purple shrink-0" />;
      default:
        return <Monitor size={16} className="text-blue-400 shrink-0" />;
    }
  };

  const renderSessionStatusBadge = (status: string) => {
    if (status === "ACTIVE") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          <CheckCircle2 size={11} /> ACTIVE
        </span>
      );
    }
    if (status === "REVOKED") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-500/15 text-red-400 border border-red-500/30">
          <XCircle size={11} /> REVOKED
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-gray-700/40 text-gray-300 border border-gray-700">
        <Clock size={11} /> EXPIRED
      </span>
    );
  };

  const renderHistoryBadge = (eventType: AdminLoginEventType) => {
    switch (eventType) {
      case "LOGIN_SUCCESS":
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            LOGIN SUCCESS
          </span>
        );
      case "LOGIN_FAILED":
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-red-500/15 text-red-400 border border-red-500/30">
            FAILED LOGIN
          </span>
        );
      case "REMOTE_LOGOUT":
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
            REMOTE LOGOUT
          </span>
        );
      case "LOGOUT":
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-500/15 text-blue-300 border border-blue-500/30">
            LOGOUT
          </span>
        );
      case "SESSION_EXPIRED":
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            EXPIRED
          </span>
        );
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="p-6 md:p-10 max-w-3xl mx-auto">
        <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-6 text-center space-y-3">
          <ShieldAlert className="mx-auto text-red-400" size={40} />
          <h1 className="text-xl font-black text-white">Super Admin Access Required</h1>
          <p className="text-sm text-gray-300">
            Only an authorized Super Admin can view Admin Login &amp; Devices, revoke sessions, or inspect login history.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-8 animate-in fade-in duration-500">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-3">
            <Lock className="text-neon-purple shrink-0" size={28} />
            <span>🔐 Admin Login &amp; Devices</span>
          </h1>
          <p className="text-gray-400 text-sm mt-1">
            Monitor active admin device sessions, detect failed attempts, and remotely revoke access in real time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => fetchDevicesData(false)}
            disabled={refreshing}
            className="px-4 py-2.5 rounded-xl bg-[#14141e] border border-gray-800 hover:border-gray-700 text-gray-200 text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            Refresh
          </button>
          <button
            type="button"
            disabled={otherActiveSessionsCount === 0}
            onClick={() => setConfirmModal({ type: "ALL_OTHER", count: otherActiveSessionsCount })}
            className="px-4 py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500 text-red-300 hover:text-white border border-red-500/40 text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <LogOut size={15} />
            Logout All Other Devices ({otherActiveSessionsCount})
          </button>
        </div>
      </div>

      {/* Top Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Admin Accounts</span>
            <Users size={15} className="text-neon-purple" />
          </div>
          <div className="text-2xl font-black text-white mt-2">{stats.totalAdminAccounts}</div>
        </div>

        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Active Sessions</span>
            <Activity size={15} className="text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-400 mt-2">{stats.activeSessions}</div>
        </div>

        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Logged-In Devices</span>
            <Laptop size={15} className="text-neon-cyan" />
          </div>
          <div className="text-2xl font-black text-neon-cyan mt-2">{stats.loggedInDevices}</div>
        </div>

        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Logins (24h)</span>
            <History size={15} className="text-blue-400" />
          </div>
          <div className="text-2xl font-black text-white mt-2">{stats.recentLoginAttempts}</div>
        </div>

        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-4 col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between text-xs text-gray-400">
            <span>Failed / Suspicious (24h)</span>
            <AlertTriangle size={15} className="text-red-400" />
          </div>
          <div className={`text-2xl font-black mt-2 ${stats.failedLoginAttempts > 0 ? "text-red-400" : "text-gray-300"}`}>
            {stats.failedLoginAttempts}
          </div>
        </div>
      </div>

      {/* Active Devices & Sessions */}
      <section className="bg-[#14141e] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="p-4 sm:p-6 border-b border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Monitor className="text-neon-cyan" size={20} />
              Active Devices &amp; Sessions
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Location is approximate based on network IP headers (not GPS). Revoking a device blocks backend access immediately.
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-[#0a0a0f] border border-gray-800 p-1 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setSessionFilter("ACTIVE")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                sessionFilter === "ACTIVE" ? "bg-neon-purple text-white" : "text-gray-400 hover:text-white"
              }`}
            >
              Active Only ({sessions.filter((s) => s.status === "ACTIVE").length})
            </button>
            <button
              type="button"
              onClick={() => setSessionFilter("ALL")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                sessionFilter === "ALL" ? "bg-neon-purple text-white" : "text-gray-400 hover:text-white"
              }`}
            >
              All Recent ({sessions.length})
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-gray-400 text-sm">Loading active device sessions...</div>
        ) : visibleSessions.length === 0 ? (
          <div className="p-8 text-center text-gray-500 text-sm">No matching device sessions found.</div>
        ) : (
          <>
            {/* Mobile / Tablet Cards */}
            <div className="grid grid-cols-1 gap-3 p-4 lg:hidden">
              {visibleSessions.map((s) => (
                <div
                  key={s.sessionId}
                  className={`rounded-xl border p-4 space-y-3 ${
                    s.isCurrentSession
                      ? "bg-neon-purple/10 border-neon-purple/40"
                      : "bg-[#0a0a0f] border-gray-800"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-white text-sm truncate">{s.adminName}</span>
                        {s.isCurrentSession && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-neon-purple text-white">
                            THIS DEVICE
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-400 truncate">{s.adminEmail}</p>
                    </div>
                    {renderSessionStatusBadge(s.status)}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs text-gray-300">
                    <div className="flex items-center gap-1.5">
                      {getDeviceIcon(s.deviceType)}
                      <span>{s.deviceType} • {s.os}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Globe size={13} className="text-gray-400 shrink-0" />
                      <span>{s.browser}</span>
                    </div>
                    <div className="col-span-2 flex items-center gap-1.5 text-gray-400">
                      <MapPin size={13} className="text-neon-pink shrink-0" />
                      <span className="truncate">
                        IP: {s.ipAddress} • Approx: {s.approximateLocation}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500 block text-[10px]">Login Time</span>
                      <span>{new Date(s.loginAt).toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-gray-500 block text-[10px]">Last Active</span>
                      <span>{new Date(s.lastActiveAt).toLocaleString()}</span>
                    </div>
                  </div>

                  {s.status === "ACTIVE" && (
                    <button
                      type="button"
                      onClick={() => setConfirmModal({ type: "ONE", session: s })}
                      className="w-full py-2.5 rounded-lg bg-red-500/15 hover:bg-red-500 text-red-300 hover:text-white border border-red-500/40 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      🔴 Logout This Device
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#0a0a0f] border-b border-gray-800 text-[11px] uppercase tracking-wider text-gray-400">
                    <th className="px-4 py-3">Admin</th>
                    <th className="px-4 py-3">Device / OS / Browser</th>
                    <th className="px-4 py-3">IP &amp; Approx. Location</th>
                    <th className="px-4 py-3">Login &amp; Activity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/70 text-sm">
                  {visibleSessions.map((s) => (
                    <tr
                      key={s.sessionId}
                      className={s.isCurrentSession ? "bg-neon-purple/5" : "hover:bg-white/[0.02]"}
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white">{s.adminName}</span>
                          {s.isCurrentSession && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-neon-purple text-white">
                              THIS DEVICE
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-400">{s.adminEmail}</div>
                        <div className="text-[10px] text-gray-500 uppercase mt-0.5">{s.adminRole}</div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2 text-white font-semibold text-xs">
                          {getDeviceIcon(s.deviceType)}
                          <span>{s.deviceType}</span>
                          <span className="text-gray-500">•</span>
                          <span>{s.os}</span>
                        </div>
                        <div className="text-xs text-gray-400 mt-0.5">{s.browser}</div>
                      </td>

                      <td className="px-4 py-3.5 text-xs">
                        <div className="font-mono text-gray-200">{s.ipAddress}</div>
                        <div className="text-gray-400 mt-0.5">Approx: {s.approximateLocation}</div>
                      </td>

                      <td className="px-4 py-3.5 text-xs text-gray-300 space-y-0.5">
                        <div>
                          <span className="text-gray-500">Login:</span> {new Date(s.loginAt).toLocaleString()}
                        </div>
                        <div>
                          <span className="text-gray-500">Active:</span> {new Date(s.lastActiveAt).toLocaleString()}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">{renderSessionStatusBadge(s.status)}</td>

                      <td className="px-4 py-3.5 text-right">
                        {s.status === "ACTIVE" ? (
                          <button
                            type="button"
                            onClick={() => setConfirmModal({ type: "ONE", session: s })}
                            className="px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500 text-red-300 hover:text-white border border-red-500/40 text-xs font-bold transition-colors whitespace-nowrap"
                          >
                            🔴 Logout This Device
                          </button>
                        ) : (
                          <span className="text-xs text-gray-500">
                            {s.revokedByEmail ? `By ${s.revokedByEmail}` : "Ended"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Login History Section */}
      <section className="bg-[#14141e] border border-gray-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="p-4 sm:p-6 border-b border-gray-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <History className="text-neon-pink" size={20} />
                Admin Login History (Immutable Audit Trail)
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Preserves successful logins, failed attempts, user logouts, remote logouts by Super Admin, and session expirations.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-gray-400">Showing {filteredHistory.length} event(s)</span>
              {isSuperAdmin && (
                <button
                  type="button"
                  disabled={history.length === 0 && endedSessionsCount === 0}
                  onClick={() => setClearHistoryOpen(true)}
                  className="px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500 text-red-300 hover:text-white border border-red-500/40 text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Trash2 size={13} />
                  Clear History
                </button>
              )}
            </div>
          </div>

          {/* Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
              <input
                type="text"
                placeholder="Filter by admin email..."
                value={emailFilter}
                onChange={(e) => setEmailFilter(e.target.value)}
                className="w-full bg-[#0a0a0f] border border-gray-800 rounded-lg pl-8 pr-3 py-2 text-xs text-white focus:outline-none focus:border-neon-purple"
              />
            </div>

            <select
              value={deviceFilter}
              onChange={(e) => setDeviceFilter(e.target.value as any)}
              className="bg-[#0a0a0f] border border-gray-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-neon-purple"
            >
              <option value="ALL">All Device Types</option>
              <option value="Desktop">Desktop</option>
              <option value="Laptop">Laptop</option>
              <option value="Tablet">Tablet</option>
              <option value="Mobile">Mobile</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="bg-[#0a0a0f] border border-gray-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-neon-purple"
            >
              <option value="ALL">All Login Statuses</option>
              <option value="LOGIN_SUCCESS">Successful Login</option>
              <option value="LOGIN_FAILED">Failed Login</option>
              <option value="LOGOUT">Logout</option>
              <option value="REMOTE_LOGOUT">Remote Logout (Super Admin)</option>
              <option value="SESSION_EXPIRED">Session Expired</option>
            </select>

            <select
              value={dateRangeFilter}
              onChange={(e) => setDateRangeFilter(e.target.value as any)}
              className="bg-[#0a0a0f] border border-gray-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-neon-purple"
            >
              <option value="24h">Last 24 Hours</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="ALL">All Time</option>
            </select>
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="p-8 text-center text-gray-500 text-sm">No login history matches your filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#0a0a0f] border-b border-gray-800 text-[11px] uppercase tracking-wider text-gray-400">
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Admin Email</th>
                  <th className="px-4 py-3">Device &amp; Browser</th>
                  <th className="px-4 py-3">IP &amp; Approx. Location</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/70 text-xs">
                {filteredHistory.map((h) => (
                  <tr key={h.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 text-gray-300 whitespace-nowrap">
                      {new Date(h.timestamp).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{renderHistoryBadge(h.eventType)}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{h.adminEmail}</div>
                      {h.adminName && <div className="text-gray-400">{h.adminName}</div>}
                    </td>
                    <td className="px-4 py-3 text-gray-300">
                      <div className="flex items-center gap-1.5">
                        {getDeviceIcon(h.deviceType)}
                        <span>{h.deviceType} • {h.os} • {h.browser}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-gray-200">{h.ipAddress}</div>
                      <div className="text-gray-400">{h.approximateLocation}</div>
                    </td>
                    <td className="px-4 py-3 text-gray-400 max-w-xs">
                      {h.details || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#14141e] border border-red-500/40 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="text-red-400" size={22} />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">
                  {confirmModal.type === "ONE" ? "Confirm Remote Logout" : "Logout All Other Devices"}
                </h3>
                <p className="text-xs text-gray-400">Immediate Server Session Revocation</p>
              </div>
            </div>

            {confirmModal.type === "ONE" ? (
              <>
                <p className="text-sm text-gray-200">
                  Are you sure you want to log out this device? The admin will immediately lose access to the Admin Panel.
                </p>
                <div className="bg-[#0a0a0f] border border-gray-800 rounded-xl p-3 text-xs space-y-1">
                  <div className="text-white font-bold">{confirmModal.session.adminEmail}</div>
                  <div className="text-gray-400">
                    {confirmModal.session.deviceType} • {confirmModal.session.os} • {confirmModal.session.browser}
                  </div>
                  <div className="text-gray-400">
                    IP: {confirmModal.session.ipAddress} ({confirmModal.session.approximateLocation})
                  </div>
                  {confirmModal.session.isCurrentSession && (
                    <div className="text-amber-300 font-semibold pt-1">
                      Warning: This is your current device. Revoking it will log you out immediately.
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-gray-200">
                Are you sure you want to remotely log out all <strong>{confirmModal.count}</strong> other active admin device session(s)? Your current Super Admin session will remain active.
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={revoking}
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-bold transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={revoking}
                onClick={handleConfirmRevoke}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition-colors disabled:opacity-50"
              >
                {revoking ? "Revoking..." : "Confirm Remote Logout"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear Login History Confirmation Modal (Super Admin Only) */}
      {clearHistoryOpen && isSuperAdmin && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#14141e] border border-red-500/40 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
                <Trash2 className="text-red-400" size={20} />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">Clear Admin Login History</h3>
                <p className="text-xs text-gray-400">Super Admin Action</p>
              </div>
            </div>

            <p className="text-sm text-gray-200">
              Are you sure you want to delete all <strong>{history.length}</strong> admin login history record(s)? Active admin device sessions will remain active, and this cleanup will be logged in Master Audit Logs.
            </p>

            <label className="flex items-start gap-2.5 bg-[#0a0a0f] border border-gray-800 rounded-xl p-3 text-xs text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeEndedSessions}
                onChange={(e) => setIncludeEndedSessions(e.target.checked)}
                className="mt-0.5 accent-neon-purple"
              />
              <span>
                Also clear ended (EXPIRED / REVOKED) session rows ({endedSessionsCount}) from the All Recent list
              </span>
            </label>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={clearingHistory}
                onClick={() => setClearHistoryOpen(false)}
                className="px-4 py-2 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 text-xs font-bold transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingHistory}
                onClick={handleConfirmClearHistory}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition-colors disabled:opacity-50"
              >
                {clearingHistory ? "Clearing..." : "Clear History"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
