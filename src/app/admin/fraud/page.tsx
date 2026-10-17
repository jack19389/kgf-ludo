"use client";

import { ShieldAlert, AlertTriangle, UserX, Search, Flag, UserCheck } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminFraudPage() {
  const mockAlerts = [
    { id: "F_101", user: "U_1005", reason: "Multiple accounts same IP", severity: "HIGH", date: "10m ago" },
    { id: "F_102", user: "U_2003", reason: "Suspiciously high win rate (95%)", severity: "MEDIUM", date: "1h ago" },
    { id: "F_103", user: "U_4001", reason: "Rapid withdrawal attempts", severity: "LOW", date: "2h ago" },
  ];

  const handleAction = (action: string, id: string) => {
    toast.success(`${action} applied to user ${id} (Mocked)`);
  };

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <ShieldAlert className="text-red-500" size={32} /> 
            Fraud & Risk Monitoring
          </h2>
          <p className="text-gray-400 mt-1">Automated flagging for suspicious behavior.</p>
        </div>
      </header>

      <div className="bg-[#14141e] border border-red-500/20 rounded-xl overflow-hidden shadow-2xl">
        <div className="p-4 border-b border-gray-800 bg-[#0f0f13] flex justify-between items-center">
          <h3 className="text-white font-bold flex items-center gap-2"><Flag className="text-red-400" size={18}/> Active Alerts</h3>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input 
              type="text" 
              placeholder="Search User ID..." 
              className="bg-[#1a1a24] border border-gray-800 text-white pl-9 pr-4 py-1.5 rounded-lg focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 text-sm"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">Alert ID</th>
                <th className="px-6 py-4 font-medium">User ID</th>
                <th className="px-6 py-4 font-medium">Flag Reason</th>
                <th className="px-6 py-4 font-medium">Severity</th>
                <th className="px-6 py-4 font-medium">Time</th>
                <th className="px-6 py-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {mockAlerts.map((alert) => (
                <tr key={alert.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4 font-mono text-gray-500">{alert.id}</td>
                  <td className="px-6 py-4 font-mono text-neon-purple">{alert.user}</td>
                  <td className="px-6 py-4 text-sm font-medium">{alert.reason}</td>
                  <td className="px-6 py-4">
                    <span className={`px-2 py-1 rounded text-xs font-bold ${
                      alert.severity === 'HIGH' ? 'bg-red-500/10 text-red-500' :
                      alert.severity === 'MEDIUM' ? 'bg-orange-500/10 text-orange-400' :
                      'bg-yellow-500/10 text-yellow-500'
                    }`}>
                      {alert.severity}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-500">{alert.date}</td>
                  <td className="px-6 py-4">
                    <div className="flex justify-end gap-2">
                      <button 
                        onClick={() => handleAction("Dismiss Alert", alert.user)}
                        className="p-2 bg-gray-800 text-gray-400 hover:text-white rounded-lg transition-colors"
                        title="Dismiss False Alarm"
                      >
                        <UserCheck size={16} />
                      </button>
                      <button 
                        onClick={() => handleAction("Suspend User", alert.user)}
                        className="p-2 bg-orange-500/10 text-orange-400 hover:bg-orange-500 hover:text-white rounded-lg transition-colors"
                        title="Suspend Account"
                      >
                        <AlertTriangle size={16} />
                      </button>
                      <button 
                        onClick={() => handleAction("Block User", alert.user)}
                        className="p-2 bg-red-500/10 text-red-400 hover:bg-red-500 hover:text-white rounded-lg transition-colors"
                        title="Permanently Block"
                      >
                        <UserX size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
