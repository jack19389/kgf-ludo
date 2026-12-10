"use client";

import { useState, useEffect } from "react";
import { FileClock, Search, UserCog, Database, Settings2, ShieldAlert, CheckCircle, RefreshCw } from "lucide-react";

interface AuditLogItem {
  id: string;
  time: string;
  timestamp: number;
  admin: string;
  action: string;
  target: string;
  details: string;
}

export default function AdminAuditLogsPage() {
  const [search, setSearch] = useState("");
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let unsubscribeAudit: () => void = () => {};
    let unsubscribePaymentActions: () => void = () => {};

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot, query, orderBy, limit }) => {
        if (!db) return;

        const auditQuery = query(collection(db, "auditLogs"), orderBy("timestamp", "desc"), limit(100));
        const paymentQuery = query(collection(db, "paymentActions"), orderBy("timestamp", "desc"), limit(100));

        let auditItems: AuditLogItem[] = [];
        let paymentItems: AuditLogItem[] = [];

        const updateMerged = () => {
          const merged = [...auditItems, ...paymentItems].sort((a, b) => b.timestamp - a.timestamp);
          setLogs(merged);
          setLoading(false);
        };

        unsubscribeAudit = onSnapshot(
          auditQuery,
          (snap) => {
            auditItems = [];
            snap.forEach((doc) => {
              const d = doc.data();
              const ts = typeof d.timestamp === "number" ? d.timestamp : d.timestamp?.seconds ? d.timestamp.seconds * 1000 : Date.now();
              auditItems.push({
                id: doc.id,
                time: new Date(ts).toLocaleString(),
                timestamp: ts,
                admin: d.adminName || d.adminUserId || d.adminEmail || "Admin",
                action: d.action || "SYSTEM_ACTION",
                target: d.target || d.targetUserId || "SYSTEM",
                details: d.details || d.reason || JSON.stringify(d.payload || "")
              });
            });
            updateMerged();
          },
          (err) => {
            console.warn("Audit logs query error (creating fallback):", err);
            setLoading(false);
          }
        );

        unsubscribePaymentActions = onSnapshot(
          paymentQuery,
          (snap) => {
            paymentItems = [];
            snap.forEach((doc) => {
              const d = doc.data();
              const ts = typeof d.timestamp === "number" ? d.timestamp : d.timestamp?.seconds ? d.timestamp.seconds * 1000 : Date.now();
              const isApproval = d.action === "VERIFIED" || d.status === "VERIFIED";
              paymentItems.push({
                id: doc.id,
                time: new Date(ts).toLocaleString(),
                timestamp: ts,
                admin: d.adminId ? `Admin (${d.adminId.slice(0, 6)})` : "Staff / Admin",
                action: isApproval ? "PAYMENT_APPROVED" : "PAYMENT_REJECTED",
                target: d.orderId || doc.id,
                details: isApproval
                  ? `Approved manual deposit. UTR / Reference: ${d.utr || "Verified"} (Coins credited)`
                  : `Rejected deposit request. Reason: ${d.reason || "Invalid transaction details"}`
              });
            });
            updateMerged();
          },
          (err) => {
            console.warn("Payment actions query error:", err);
            setLoading(false);
          }
        );
      });
    });

    return () => {
      unsubscribeAudit();
      unsubscribePaymentActions();
    };
  }, []);

  const getActionIcon = (action: string) => {
    if (action.includes("COIN") || action.includes("USER") || action.includes("WIN") || action.includes("DRAW")) {
      return <UserCog className="text-neon-purple" size={16} />;
    }
    if (action.includes("SYSTEM") || action.includes("SETTING")) {
      return <Settings2 className="text-gray-400" size={16} />;
    }
    if (action.includes("PAYMENT")) {
      return <Database className="text-neon-pink" size={16} />;
    }
    if (action.includes("DISPUTE") || action.includes("CANCEL")) {
      return <ShieldAlert className="text-red-400" size={16} />;
    }
    return <FileClock className="text-gray-400" size={16} />;
  };

  const filteredLogs = logs.filter((log) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      log.admin.toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      log.target.toLowerCase().includes(q) ||
      log.details.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-7xl mx-auto">
      <header className="mb-6 sm:mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
            <FileClock className="text-neon-purple shrink-0" size={28} />
            <span>Master Audit Logs</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Live immutable ledger of administrator actions, dispute rulings, and payment verifications.</p>
        </div>
        <div className="relative w-full lg:w-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search Admin, Action, Target..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2.5 sm:py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-full sm:w-72 text-sm"
          />
        </div>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        {loading ? (
          <div className="flex flex-col items-center justify-center p-16 space-y-3">
            <RefreshCw className="animate-spin text-neon-purple" size={32} />
            <p className="text-gray-400 text-sm">Streaming live audit records...</p>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-16 text-center">
            <CheckCircle className="mx-auto text-gray-500 mb-3" size={40} />
            <h3 className="text-lg font-bold text-white">No Audit Logs Found</h3>
            <p className="text-gray-400 text-sm mt-1">
              {search ? "No logs match your search criteria." : "Logs will appear here as administrative actions occur."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#0f0f13] text-gray-400 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-6 py-4 font-semibold">Time</th>
                  <th className="px-6 py-4 font-semibold">Admin / Actor</th>
                  <th className="px-6 py-4 font-semibold">Action Type</th>
                  <th className="px-6 py-4 font-semibold">Target Ref</th>
                  <th className="px-6 py-4 font-semibold w-1/3">Detailed Reason / Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800 text-gray-300 text-sm">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-800/30 transition-colors">
                    <td className="px-6 py-4 text-gray-400 text-xs font-mono whitespace-nowrap">{log.time}</td>
                    <td className="px-6 py-4 font-semibold text-white">{log.admin}</td>
                    <td className="px-6 py-4">
                      <span className="flex items-center gap-1.5 font-bold font-mono text-xs">
                        {getActionIcon(log.action)}
                        <span
                          className={`px-2 py-0.5 rounded ${
                            log.action.includes("APPROVED") || log.action.includes("WIN")
                              ? "bg-green-500/10 text-green-400"
                              : log.action.includes("REJECTED") || log.action.includes("CANCEL") || log.action.includes("DELETE")
                              ? "bg-red-500/10 text-red-400"
                              : "bg-gray-800 text-gray-300"
                          }`}
                        >
                          {log.action}
                        </span>
                      </span>
                    </td>
                    <td className="px-6 py-4 font-mono text-neon-purple text-xs">{log.target}</td>
                    <td className="px-6 py-4 text-gray-400 text-xs leading-relaxed">{log.details}</td>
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
