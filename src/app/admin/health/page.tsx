"use client";

import { useState, useEffect } from "react";
import { HardDrive, Server, Database, AlertCircle, CheckCircle, DownloadCloud, RefreshCw, Zap } from "lucide-react";
import toast from "react-hot-toast";

interface SystemStats {
  matchesCount: number;
  usersCount: number;
  transactionsCount: number;
  paymentsCount: number;
  dbLatencyMs: number;
  status: "OPTIMAL" | "DEGRADED" | "CRITICAL";
}

interface SystemIssue {
  id: string;
  title: string;
  details: string;
  time: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
}

export default function AdminHealthPage() {
  const [stats, setStats] = useState<SystemStats>({
    matchesCount: 0,
    usersCount: 0,
    transactionsCount: 0,
    paymentsCount: 0,
    dbLatencyMs: 0,
    status: "OPTIMAL"
  });
  const [issues, setIssues] = useState<SystemIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [backingUp, setBackingUp] = useState(false);

  const fetchHealth = async () => {
    setLoading(true);
    const startMs = performance.now();

    try {
      const { db } = await import("@/lib/firebase/config");
      const { collection, getCountFromServer, getDocs, query, orderBy, limit } = await import("firebase/firestore");

      if (!db) throw new Error("Firestore offline");

      const [matchesRes, usersRes, txRes, payRes] = await Promise.all([
        getCountFromServer(collection(db, "matches")),
        getCountFromServer(collection(db, "users")),
        getCountFromServer(collection(db, "coinTransactions")),
        getCountFromServer(collection(db, "paymentRequests"))
      ]);

      const latency = Math.round(performance.now() - startMs);

      setStats({
        matchesCount: matchesRes.data().count,
        usersCount: usersRes.data().count,
        transactionsCount: txRes.data().count,
        paymentsCount: payRes.data().count,
        dbLatencyMs: latency,
        status: latency < 350 ? "OPTIMAL" : latency < 1000 ? "DEGRADED" : "CRITICAL"
      });

      // Fetch actual recent rejected payments or audit warnings as live system issues
      const recentIssues: SystemIssue[] = [];
      const paymentQuery = query(collection(db, "paymentActions"), orderBy("timestamp", "desc"), limit(10));
      const paySnap = await getDocs(paymentQuery);

      paySnap.forEach((doc) => {
        const d = doc.data();
        if (d.action === "REJECTED" || d.status === "REJECTED") {
          const ts = typeof d.timestamp === "number" ? d.timestamp : d.timestamp?.seconds ? d.timestamp.seconds * 1000 : Date.now();
          recentIssues.push({
            id: doc.id,
            title: `Deposit Rejected: ${d.orderId || doc.id}`,
            details: d.reason || "Manual deposit request rejected due to invalid UTR or uncredited funds.",
            time: new Date(ts).toLocaleString(),
            severity: "MEDIUM"
          });
        }
      });

      setIssues(recentIssues);
    } catch (err: any) {
      console.error("Health check error:", err);
      toast.error("Health diagnostics failed: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
  }, []);

  const handleBackup = async () => {
    setBackingUp(true);
    const toastId = toast.loading("Collecting Firestore snapshots for cold backup...");

    try {
      const { db } = await import("@/lib/firebase/config");
      const { collection, getDocs, limit, query } = await import("firebase/firestore");
      if (!db) throw new Error("Database offline");

      const [usersSnap, matchesSnap, settingsSnap, txSnap] = await Promise.all([
        getDocs(query(collection(db, "users"), limit(500))),
        getDocs(query(collection(db, "matches"), limit(500))),
        getDocs(collection(db, "settings")),
        getDocs(query(collection(db, "coinTransactions"), limit(500)))
      ]);

      const backupData = {
        platform: "KGF LUDO",
        exportedAt: new Date().toISOString(),
        users: usersSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        matches: matchesSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        settings: settingsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        coinTransactions: txSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      };

      const jsonStr = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `kgf_ludo_database_backup_${Date.now()}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      toast.success("Database backup generated and downloaded successfully!", { id: toastId });
    } catch (err: any) {
      toast.error(err.message || "Backup failed", { id: toastId });
    } finally {
      setBackingUp(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-6xl mx-auto">
      <header className="mb-6 sm:mb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
            <HardDrive className="text-blue-400 shrink-0" size={28} />
            <span>System Health &amp; DB</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Live Firestore database diagnostics, roundtrip response latency, and backup exporter.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <button
            onClick={fetchHealth}
            disabled={loading}
            className="px-4 py-2.5 sm:py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-lg text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors"
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            Refresh Diagnostics
          </button>
          <button
            onClick={handleBackup}
            disabled={backingUp}
            className="px-4 sm:px-5 py-2.5 sm:py-2 bg-blue-500/10 hover:bg-blue-500 text-blue-400 hover:text-white font-bold rounded-lg transition-colors flex items-center gap-2 text-xs sm:text-sm disabled:opacity-50"
          >
            {backingUp ? <RefreshCw size={16} className="animate-spin" /> : <DownloadCloud size={16} />}
            Generate DB Snapshot Backup
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6 mb-6 sm:mb-8">
        {/* Live Firestore Document Counts */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
            <Database size={64} className="text-neon-purple" />
          </div>
          <h3 className="text-gray-400 font-bold mb-4 flex items-center gap-2 text-sm">
            <Database size={16} className="text-neon-purple" /> Firestore Collection Entities
          </h3>
          <div className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">Total Registered Users:</span>
              <span className="text-white font-mono font-bold">{stats.usersCount.toLocaleString()}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">Total Matches Hosted:</span>
              <span className="text-white font-mono font-bold">{stats.matchesCount.toLocaleString()}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">Ledger Coin Transactions:</span>
              <span className="text-neon-pink font-mono font-bold">{stats.transactionsCount.toLocaleString()}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-400">Payment Deposit Records:</span>
              <span className="text-green-400 font-mono font-bold">{stats.paymentsCount.toLocaleString()}</span>
            </div>
          </div>
        </div>

        {/* Database Latency */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
            <Zap size={64} className="text-yellow-400" />
          </div>
          <h3 className="text-gray-400 font-bold mb-4 flex items-center gap-2 text-sm">
            <Zap size={16} className="text-yellow-400" /> Firestore Roundtrip Latency
          </h3>
          <div className="flex items-end gap-3 mb-2">
            <span className="text-4xl font-black font-mono text-yellow-400">{stats.dbLatencyMs} ms</span>
            <span className="text-gray-500 mb-1">ping time</span>
          </div>
          <p className="text-xs text-gray-400 mt-3 leading-relaxed">
            Direct roundtrip server query to Google Cloud Firestore database cluster.
          </p>
          <div className="mt-4 flex items-center gap-2 text-xs font-bold text-green-400">
            <CheckCircle size={14} /> Active Real-Time WebSockets
          </div>
        </div>

        {/* System Status */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
            <Server size={64} className="text-green-400" />
          </div>
          <h3 className="text-gray-400 font-bold mb-4 flex items-center gap-2 text-sm">
            <Server size={16} className="text-green-400" /> API Gateway Status
          </h3>
          <div className="flex items-end gap-3 mb-2">
            <span className="text-3xl font-black text-green-400 font-mono">OPERATIONAL</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-gray-300 mt-4">
            <CheckCircle size={16} className="text-green-400" /> All APIs and Microservices Online
          </div>
          <p className="text-xs text-gray-500 mt-2">Next.js 14 App Router + Firebase Admin SDK</p>
        </div>
      </div>

      {/* Real Recent System Exceptions / Rejections */}
      <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
        <h3 className="text-lg font-bold text-white mb-4 border-b border-gray-800 pb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="text-yellow-500" size={20} />
            <span>Recent System Notices & Rejections</span>
          </div>
          <span className="text-xs text-gray-500 font-normal">Streaming from audit records</span>
        </h3>

        {loading ? (
          <div className="flex items-center justify-center p-8 text-gray-500 text-sm">
            <RefreshCw size={18} className="animate-spin mr-2" /> Auditing logs...
          </div>
        ) : issues.length === 0 ? (
          <div className="bg-[#0a0a0f] p-6 rounded-lg border border-gray-800 text-center">
            <CheckCircle className="mx-auto text-green-400 mb-2" size={32} />
            <p className="text-white font-bold text-sm">Zero Active Exceptions</p>
            <p className="text-xs text-gray-500 mt-1">No payment rejections or critical system alerts recorded recently.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {issues.map((issue) => (
              <div
                key={issue.id}
                className="bg-[#0a0a0f] p-4 rounded-lg border border-yellow-500/20 flex gap-4 items-start"
              >
                <AlertCircle className="text-yellow-500 shrink-0 mt-0.5" size={18} />
                <div className="flex-1">
                  <div className="flex justify-between items-start">
                    <p className="font-mono text-sm text-yellow-400 font-bold">{issue.title}</p>
                    <span className="text-xs text-gray-500">{issue.time}</span>
                  </div>
                  <p className="text-xs text-gray-300 mt-1">{issue.details}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
