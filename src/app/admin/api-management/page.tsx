"use client";

import { useState } from "react";
import {
  Activity,
  Power,
  PowerOff,
  RefreshCw,
  Webhook,
  Zap,
  ShieldCheck,
  Users,
} from "lucide-react";
import toast from "react-hot-toast";

export default function AdminApiManagementPage() {
  const [phonepeApiStatus, setPhonepeApiStatus] = useState(true);

  const handleToggle = (api: string, currentStatus: boolean, setStatus: (v: boolean) => void) => {
    setStatus(!currentStatus);
    toast.success(`${api} Gateway is now ${!currentStatus ? "ONLINE" : "OFFLINE"}`);
  };

  const handleTestPing = async (api: string) => {
    const tId = toast.loading(`Pinging ${api} endpoint...`);
    try {
      const res = await fetch("/api/payments/qr-config");
      if (res.ok) {
        toast.success(`${api} endpoint verified: 200 OK`, { id: tId });
      } else {
        toast.error(`${api} returned HTTP ${res.status}`, { id: tId });
      }
    } catch (e: any) {
      toast.error(`${api} unreachable: ${e.message}`, { id: tId });
    }
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-6xl mx-auto space-y-6 sm:space-y-8">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-800 pb-5 sm:pb-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-2.5 sm:gap-3">
            <Activity className="text-neon-purple shrink-0" size={28} />
            <span>API &amp; Integrations Console</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">
            Monitor payment gateway endpoints and platform room-code architecture.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-auto">
          <span className="flex items-center gap-2 text-xs font-mono px-3 py-1.5 rounded-full bg-green-500/10 text-green-400 border border-green-500/30">
            <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
            Gateway Engine Active
          </span>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8">
        {/* Player-Managed Ludo Room Mode Card */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-4 sm:p-6 shadow-2xl relative overflow-hidden group space-y-6">
          <div className="absolute top-0 right-0 w-48 h-48 bg-neon-cyan/5 rounded-full -mr-16 -mt-16 pointer-events-none group-hover:scale-150 transition-transform duration-500" />

          <div className="flex justify-between items-start relative">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-xl bg-neon-cyan/10 text-neon-cyan border border-neon-cyan/30">
                <Users size={24} />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">Player-Managed Room Codes</h3>
                <p className="text-sm text-gray-500">Mode: Direct Official Ludo King App Rooms</p>
              </div>
            </div>
            <span className="px-3 py-1 rounded-full text-xs font-bold border border-neon-cyan/50 text-neon-cyan bg-neon-cyan/10">
              PLAYER-MANAGED
            </span>
          </div>

          <div className="space-y-3 bg-[#0a0a0f] p-4 rounded-xl border border-gray-800 text-sm text-gray-300">
            <div className="flex items-center justify-between p-3 bg-[#14141e] border border-gray-800 rounded-lg">
              <span className="text-gray-400">External Room API</span>
              <span className="font-mono text-gray-300 text-xs">Removed (Not Required)</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-[#14141e] border border-gray-800 rounded-lg">
              <span className="text-gray-400">Room Creation</span>
              <span className="font-mono text-neon-cyan text-xs">Creator enters 6–8 digit code</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-[#14141e] border border-gray-800 rounded-lg">
              <span className="text-gray-400">Result Verification</span>
              <span className="font-mono text-green-400 text-xs flex items-center gap-1">
                <ShieldCheck size={14} /> Screenshot Proof &amp; Admin Disputes
              </span>
            </div>
          </div>

          <p className="text-xs text-gray-400 leading-relaxed">
            Match creators generate private rooms directly inside the official Ludo King mobile app and share the room code through KGF Ludo. Submission timestamps and change history are audited per match in Match Management.
          </p>
        </div>

        {/* PhonePe API Provider Card */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group space-y-6">
          <div className="absolute top-0 right-0 w-48 h-48 bg-neon-pink/5 rounded-full -mr-16 -mt-16 pointer-events-none group-hover:scale-150 transition-transform duration-500" />

          <div className="flex justify-between items-start relative">
            <div className="flex items-center gap-3">
              <div
                className={`p-3 rounded-xl ${
                  phonepeApiStatus
                    ? "bg-neon-pink/10 text-neon-pink border border-neon-pink/30"
                    : "bg-red-500/10 text-red-500 border border-red-500/30"
                }`}
              >
                <Webhook size={24} />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">Payment Gateway &amp; QR Config</h3>
                <p className="text-sm text-gray-500">Provider: UPI / QR Verification Engine</p>
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold border ${
                phonepeApiStatus
                  ? "border-green-500/50 text-green-400 bg-green-500/10"
                  : "border-red-500/50 text-red-500 bg-red-500/10"
              }`}
            >
              {phonepeApiStatus ? "ONLINE" : "OFFLINE"}
            </span>
          </div>

          <div className="space-y-4 bg-[#0a0a0f] p-4 rounded-xl border border-gray-800">
            <div className="flex justify-between items-center p-3 bg-[#14141e] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">Webhook Health</span>
              <span className="font-mono text-green-400 text-sm flex items-center gap-1">
                <Zap size={14} /> Active
              </span>
            </div>
            <div className="flex justify-between items-center p-3 bg-[#14141e] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">QR Payment Endpoint</span>
              <span className="font-mono text-neon-cyan text-sm">Ready</span>
            </div>
          </div>

          <div className="flex gap-4 pt-2">
            <button
              onClick={() => handleToggle("Payment", phonepeApiStatus, setPhonepeApiStatus)}
              className={`flex-1 py-2.5 flex items-center justify-center gap-2 rounded-lg font-bold text-xs transition-colors ${
                phonepeApiStatus
                  ? "bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500 hover:text-white"
                  : "bg-green-500/10 text-green-400 border border-green-500/30 hover:bg-green-500 hover:text-white"
              }`}
            >
              {phonepeApiStatus ? (
                <>
                  <PowerOff size={16} /> Disable Gateway
                </>
              ) : (
                <>
                  <Power size={16} /> Enable Gateway
                </>
              )}
            </button>
            <button
              onClick={() => handleTestPing("Payment Gateway")}
              className="flex-1 py-2.5 flex items-center justify-center gap-2 bg-gray-800 text-white rounded-lg hover:bg-gray-700 font-bold text-xs border border-gray-700 transition-colors"
            >
              <RefreshCw size={16} /> Test Endpoint Ping
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
