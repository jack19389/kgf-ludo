"use client";

import { useState } from "react";
import { FileClock, Search, UserCog, Database, Settings2 } from "lucide-react";

export default function AdminAuditLogsPage() {
  const [search, setSearch] = useState("");

  const mockLogs = [
    { id: "LOG_001", admin: "super@ludox.com", action: "COIN_ADJUST_ADD", target: "U_1001", details: "Added 500 coins. Reason: Compensation for server lag in match M_1001", time: "10m ago" },
    { id: "LOG_002", admin: "support1@ludox.com", action: "USER_SUSPEND", target: "U_2003", details: "Suspended account via Fraud Alert F_102", time: "1h ago" },
    { id: "LOG_003", admin: "payments@ludox.com", action: "PAYMENT_REFUND", target: "PP_ORD_99182", details: "Force refunded PhonePe deposit", time: "2h ago" },
    { id: "LOG_004", admin: "super@ludox.com", action: "SYSTEM_SETTINGS", target: "GLOBAL", details: "Changed Commission from 10% to 12%", time: "1d ago" },
  ];

  const getActionIcon = (action: string) => {
    if (action.includes('COIN') || action.includes('USER')) return <UserCog className="text-neon-purple" size={16} />;
    if (action.includes('SYSTEM')) return <Settings2 className="text-gray-400" size={16} />;
    if (action.includes('PAYMENT')) return <Database className="text-neon-pink" size={16} />;
    return <FileClock className="text-gray-400" size={16} />;
  };

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <FileClock className="text-gray-400" size={32} /> 
            Master Audit Logs
          </h2>
          <p className="text-gray-400 mt-1">Immutable record of all admin and system actions.</p>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input 
            type="text" 
            placeholder="Search Admin Email..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-64"
          />
        </div>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">Log ID</th>
                <th className="px-6 py-4 font-medium">Time</th>
                <th className="px-6 py-4 font-medium">Admin / Actor</th>
                <th className="px-6 py-4 font-medium">Action Type</th>
                <th className="px-6 py-4 font-medium">Target</th>
                <th className="px-6 py-4 font-medium w-1/3">Detailed Reason / Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300 text-sm">
              {mockLogs.map((log) => (
                <tr key={log.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4 font-mono text-gray-500">{log.id}</td>
                  <td className="px-6 py-4 text-gray-500">{log.time}</td>
                  <td className="px-6 py-4 font-medium text-white">{log.admin}</td>
                  <td className="px-6 py-4">
                    <span className="flex items-center gap-2 font-bold">
                      {getActionIcon(log.action)}
                      {log.action}
                    </span>
                  </td>
                  <td className="px-6 py-4 font-mono text-neon-purple">{log.target}</td>
                  <td className="px-6 py-4 text-gray-400 leading-relaxed">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
