"use client";

import { useState } from "react";
import { Activity, Power, PowerOff, RefreshCw, Server, Webhook, Zap, CheckCircle2, AlertCircle, Info } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminApiManagementPage() {
  const [ludoApiStatus, setLudoApiStatus] = useState(true);
  const [phonepeApiStatus, setPhonepeApiStatus] = useState(true);
  const [testingLudo, setTestingLudo] = useState(false);
  const [ludoTestResponse, setLudoTestResponse] = useState<any>(null);

  const handleToggle = (api: string, currentStatus: boolean, setStatus: any) => {
    setStatus(!currentStatus);
    toast.success(`${api} API is now ${!currentStatus ? 'ONLINE' : 'OFFLINE'}`);
  };

  const handleTestLudoApi = async () => {
    setTestingLudo(true);
    setLudoTestResponse(null);
    try {
      const res = await fetch('/api/admin/ludo-test');
      const data = await res.json();
      setLudoTestResponse(data);
      if (data.success) {
        toast.success("Ludo API Connection Successful!");
      } else {
        toast.error(data.hint || data.error || "Ludo API returned an error");
      }
    } catch (e: any) {
      toast.error(e.message || "Failed to reach test endpoint");
      setLudoTestResponse({ success: false, error: e.message });
    } finally {
      setTestingLudo(false);
    }
  };

  const handleTestPing = (api: string) => {
    toast.success(`Pinged ${api}. Response: 200 OK (Mocked)`);
  };

  return (
    <div className="p-8 animate-in fade-in duration-500 max-w-5xl mx-auto">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <Activity className="text-neon-purple" size={32} /> 
          API & Integrations
        </h2>
        <p className="text-gray-400 mt-1">Manage external provider connections, room code generators, and webhook health.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        
        {/* Ludo API Provider */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-neon-purple/5 rounded-full -mr-10 -mt-10 pointer-events-none group-hover:scale-150 transition-transform duration-500" />
          
          <div className="flex justify-between items-start mb-6 relative">
            <div className="flex items-center gap-3">
              <div className={`p-3 rounded-lg ${ludoApiStatus ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-500'}`}>
                <Server size={24} />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">Ludo Room & Result API</h3>
                <p className="text-sm text-gray-500">Provider: RapidAPI (Ludo King)</p>
              </div>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-bold border ${ludoApiStatus ? 'border-green-500/50 text-green-400 bg-green-500/10' : 'border-red-500/50 text-red-500 bg-red-500/10'}`}>
              {ludoApiStatus ? 'ACTIVE' : 'DISABLED'}
            </span>
          </div>

          <div className="space-y-3 relative">
            <div className="flex justify-between items-center p-3 bg-[#0a0a0f] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">Mode</span>
              <span className="font-mono text-neon-purple font-bold text-sm uppercase">RapidAPI</span>
            </div>
            <div className="flex justify-between items-center p-3 bg-[#0a0a0f] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">Target Host</span>
              <span className="font-mono text-gray-300 text-xs">ludo-king-room-code-api.p.rapidapi.com</span>
            </div>
            <div className="flex justify-between items-center p-3 bg-[#0a0a0f] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">Fallback Mode</span>
              <span className="font-mono text-green-400 text-xs font-semibold">Enabled (Mock on API outage)</span>
            </div>
          </div>

          {/* Test Result Display */}
          {ludoTestResponse && (
            <div className={`mt-4 p-3 rounded-lg border text-xs ${ludoTestResponse.success ? 'bg-green-500/10 border-green-500/30 text-green-300' : 'bg-yellow-500/10 border-yellow-500/30 text-yellow-300'}`}>
              <div className="flex items-center gap-2 font-bold mb-1">
                {ludoTestResponse.success ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                <span>{ludoTestResponse.success ? 'API Responded Successfully' : 'Notice / RapidAPI Feedback'}</span>
              </div>
              <p className="font-mono opacity-90 break-all">
                {ludoTestResponse.details?.message || ludoTestResponse.error || JSON.stringify(ludoTestResponse.details)}
              </p>
              {ludoTestResponse.hint && (
                <div className="mt-2 text-gray-300 bg-black/40 p-2 rounded flex items-start gap-1.5">
                  <Info size={14} className="shrink-0 text-neon-pink mt-0.5" />
                  <span>{ludoTestResponse.hint}</span>
                </div>
              )}
            </div>
          )}

          <div className="flex gap-4 mt-6 relative">
            <button 
              onClick={() => handleToggle('Ludo', ludoApiStatus, setLudoApiStatus)}
              className={`flex-1 py-2 flex items-center justify-center gap-2 rounded-lg font-bold transition-colors ${ludoApiStatus ? 'bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white' : 'bg-green-500/10 text-green-400 hover:bg-green-500 hover:text-white'}`}
            >
              {ludoApiStatus ? <><PowerOff size={18}/> Disable API</> : <><Power size={18}/> Enable API</>}
            </button>
            <button 
              onClick={handleTestLudoApi}
              disabled={testingLudo}
              className="flex-1 py-2 flex items-center justify-center gap-2 bg-neon-purple/20 border border-neon-purple/50 text-white rounded-lg hover:bg-neon-purple font-bold transition-colors disabled:opacity-50"
            >
              <RefreshCw size={18} className={testingLudo ? "animate-spin" : ""} /> {testingLudo ? "Testing..." : "Test Connection"}
            </button>
          </div>
        </div>

        {/* PhonePe API Provider */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-neon-pink/5 rounded-full -mr-10 -mt-10 pointer-events-none group-hover:scale-150 transition-transform duration-500" />
          
          <div className="flex justify-between items-start mb-6 relative">
            <div className="flex items-center gap-3">
              <div className={`p-3 rounded-lg ${phonepeApiStatus ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-500'}`}>
                <Webhook size={24} />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">PhonePe Gateway</h3>
                <p className="text-sm text-gray-500">Provider: PhonePe PG</p>
              </div>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-bold border ${phonepeApiStatus ? 'border-green-500/50 text-green-400 bg-green-500/10' : 'border-red-500/50 text-red-500 bg-red-500/10'}`}>
              {phonepeApiStatus ? 'ONLINE' : 'OFFLINE'}
            </span>
          </div>

          <div className="space-y-4 relative">
            <div className="flex justify-between items-center p-3 bg-[#0a0a0f] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">Webhook Health</span>
              <span className="font-mono text-green-400 text-sm flex items-center gap-1"><Zap size={14}/> Excellent</span>
            </div>
            <div className="flex justify-between items-center p-3 bg-[#0a0a0f] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">Payment Mode</span>
              <span className="font-mono text-yellow-500 text-sm">Mock / UAT</span>
            </div>
          </div>

          <div className="flex gap-4 mt-6 relative">
            <button 
              onClick={() => handleToggle('PhonePe', phonepeApiStatus, setPhonepeApiStatus)}
              className={`flex-1 py-2 flex items-center justify-center gap-2 rounded-lg font-bold transition-colors ${phonepeApiStatus ? 'bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white' : 'bg-green-500/10 text-green-400 hover:bg-green-500 hover:text-white'}`}
            >
              {phonepeApiStatus ? <><PowerOff size={18}/> Disable Gateway</> : <><Power size={18}/> Enable Gateway</>}
            </button>
            <button 
              onClick={() => handleTestPing('PhonePe Gateway')}
              className="flex-1 py-2 flex items-center justify-center gap-2 bg-gray-800 text-white rounded-lg hover:bg-gray-700 font-bold transition-colors"
            >
              <RefreshCw size={18} /> Test Webhook
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
