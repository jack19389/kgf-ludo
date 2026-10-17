"use client";

import { HardDrive, Server, Database, AlertCircle, CheckCircle, DownloadCloud } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminHealthPage() {
  const handleBackup = () => {
    toast.success("Initiating secure database backup to cold storage... (Mocked)");
  };

  return (
    <div className="p-8 animate-in fade-in duration-500 max-w-6xl mx-auto">
      <header className="mb-8 flex justify-between items-end">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <HardDrive className="text-blue-400" size={32} /> 
            System Health & DB
          </h2>
          <p className="text-gray-400 mt-1">Monitor Firestore read/writes, storage limits, and error logs.</p>
        </div>
        <button 
          onClick={handleBackup}
          className="px-6 py-2 bg-blue-500/10 hover:bg-blue-500 text-blue-400 hover:text-white font-bold rounded-lg transition-colors flex items-center gap-2"
        >
          <DownloadCloud size={18} /> Trigger Manual Backup
        </button>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        {/* Firestore Stats */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
            <Database size={64} className="text-neon-purple" />
          </div>
          <h3 className="text-gray-400 font-bold mb-4 flex items-center gap-2">
            <Database size={16} className="text-neon-purple"/> Firestore Usage (Daily)
          </h3>
          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-400">Document Reads</span>
                <span className="text-white font-mono">12.4k / 50k (Free)</span>
              </div>
              <div className="w-full bg-gray-800 rounded-full h-2">
                <div className="bg-neon-purple h-2 rounded-full" style={{ width: '25%' }}></div>
              </div>
            </div>
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-400">Document Writes</span>
                <span className="text-white font-mono">4.2k / 20k (Free)</span>
              </div>
              <div className="w-full bg-gray-800 rounded-full h-2">
                <div className="bg-neon-pink h-2 rounded-full" style={{ width: '21%' }}></div>
              </div>
            </div>
          </div>
        </div>

        {/* Storage Stats */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
            <HardDrive size={64} className="text-blue-400" />
          </div>
          <h3 className="text-gray-400 font-bold mb-4 flex items-center gap-2">
            <HardDrive size={16} className="text-blue-400"/> Cloud Storage (Screenshots)
          </h3>
          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-400">Total Size</span>
                <span className="text-white font-mono">1.2 GB / 5 GB</span>
              </div>
              <div className="w-full bg-gray-800 rounded-full h-2">
                <div className="bg-blue-400 h-2 rounded-full" style={{ width: '24%' }}></div>
              </div>
            </div>
            <p className="text-xs text-gray-500">Auto-delete screenshots older than 30 days is <span className="text-green-400 font-bold">ACTIVE</span>.</p>
          </div>
        </div>

        {/* System Uptime */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
            <Server size={64} className="text-green-400" />
          </div>
          <h3 className="text-gray-400 font-bold mb-4 flex items-center gap-2">
            <Server size={16} className="text-green-400"/> Vercel Server Health
          </h3>
          <div className="flex items-end gap-3 mb-2">
            <span className="text-4xl font-black text-green-400 font-mono">99.9%</span>
            <span className="text-gray-500 mb-1">uptime (30d)</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-gray-400 mt-4">
            <CheckCircle size={16} className="text-green-400" /> All systems operational
          </div>
        </div>
      </div>

      {/* Error Logs */}
      <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
        <h3 className="text-xl font-bold text-white mb-6 border-b border-gray-800 pb-4 flex items-center gap-2">
          <AlertCircle className="text-red-500" /> Recent System Errors (Unhandled Exceptions)
        </h3>
        <div className="space-y-3">
          <div className="bg-[#0a0a0f] p-4 rounded-lg border border-red-500/20 flex gap-4 items-start">
            <AlertCircle className="text-red-500 shrink-0 mt-1" size={18} />
            <div>
              <p className="font-mono text-sm text-red-400 font-bold">PhonePe Webhook Timeout</p>
              <p className="text-xs text-gray-400 mt-1">Failed to acknowledge PhonePe webhook for transaction T_88921. Retried successfully.</p>
              <p className="text-xs text-gray-600 mt-2">2 hours ago</p>
            </div>
          </div>
          <div className="bg-[#0a0a0f] p-4 rounded-lg border border-yellow-500/20 flex gap-4 items-start">
            <AlertCircle className="text-yellow-500 shrink-0 mt-1" size={18} />
            <div>
              <p className="font-mono text-sm text-yellow-400 font-bold">API Rate Limit Warning</p>
              <p className="text-xs text-gray-400 mt-1">Ludo Room API (GameServer.io) returned 429 Too Many Requests. Fallback logic engaged.</p>
              <p className="text-xs text-gray-600 mt-2">1 day ago</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
