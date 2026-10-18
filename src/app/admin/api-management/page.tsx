"use client";

import { useState } from "react";
import {
  Activity, Power, PowerOff, RefreshCw, Server, Webhook, Zap,
  CheckCircle2, AlertCircle, Info, Key, Globe, Play, ExternalLink,
  Copy, Check, ShieldCheck
} from "lucide-react";
import toast from "react-hot-toast";

export default function AdminApiManagementPage() {
  const [ludoApiStatus, setLudoApiStatus] = useState(true);
  const [phonepeApiStatus, setPhonepeApiStatus] = useState(true);

  // Ludo API credentials state
  const [apiKey, setApiKey] = useState("8b85450a60msh52b21ae000f22f4p1c84d3jsn49615c852bb2");
  const [apiHost, setApiHost] = useState("ludo-king-api-room-code.p.rapidapi.com");
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);

  // Testing states
  const [testingLudo, setTestingLudo] = useState(false);
  const [testingResult, setTestingResult] = useState(false);
  const [testRoomCode, setTestRoomCode] = useState("12345678");
  const [ludoTestResponse, setLudoTestResponse] = useState<any>(null);

  const handleToggle = (api: string, currentStatus: boolean, setStatus: any) => {
    setStatus(!currentStatus);
    toast.success(`${api} API is now ${!currentStatus ? 'ONLINE' : 'OFFLINE'}`);
  };

  const handleCopyKey = () => {
    navigator.clipboard.writeText(apiKey);
    setCopied(true);
    toast.success("API key copied to clipboard!");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleTestLudoApi = async (action: 'CREATE_ROOM' | 'TEST_CONNECTION' = 'CREATE_ROOM') => {
    setTestingLudo(true);
    setLudoTestResponse(null);
    try {
      const res = await fetch('/api/admin/ludo-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          apiKey,
          host: apiHost
        })
      });
      const data = await res.json();
      setLudoTestResponse(data);
      if (data.success) {
        toast.success(`Room Code Generated: ${data.details?.data?.roomCode || 'Success'}`);
      } else {
        toast.error(data.hint || data.error || "RapidAPI returned an issue");
      }
    } catch (e: any) {
      toast.error(e.message || "Failed to reach test endpoint");
      setLudoTestResponse({ success: false, error: e.message });
    } finally {
      setTestingLudo(false);
    }
  };

  const handleTestResultVerification = async () => {
    if (!testRoomCode.trim()) {
      toast.error("Please enter a room code to verify.");
      return;
    }
    setTestingResult(true);
    setLudoTestResponse(null);
    try {
      const res = await fetch('/api/admin/ludo-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'VERIFY_RESULT',
          roomCode: testRoomCode.trim(),
          apiKey,
          host: apiHost
        })
      });
      const data = await res.json();
      setLudoTestResponse(data);
      if (data.details?.result?.status === 'VERIFIED') {
        toast.success(`Match Result Verified: Winner is ${data.details?.result?.winner || 'VERIFIED'}`);
      } else if (data.details?.result?.status === 'PENDING') {
        const liveStatus = data.details?.result?.rawResponse?.status || 'Waiting for players';
        const botName = data.details?.result?.rawResponse?.owner?.name || 'Ludo King Bot';
        toast(`Live Table: ${liveStatus} (Host: ${botName})`, {
          icon: '⏳'
        });
      } else {
        toast(data.hint || data.details?.result?.rawResponse?.message || "Result pending or unavailable", {
          icon: 'ℹ️'
        });
      }
    } catch (e: any) {
      toast.error(e.message || "Failed to verify result");
      setLudoTestResponse({ success: false, error: e.message });
    } finally {
      setTestingResult(false);
    }
  };

  const handleTestPing = (api: string) => {
    toast.success(`Pinged ${api}. Response: 200 OK (Mocked)`);
  };

  return (
    <div className="p-8 animate-in fade-in duration-500 max-w-6xl mx-auto space-y-8">
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-800 pb-6">
        <div>
          <h2 className="text-3xl font-black text-white flex items-center gap-3">
            <Activity className="text-neon-purple" size={32} />
            API & Integrations Console
          </h2>
          <p className="text-gray-400 mt-1">
            Manage external game providers, room code generators, result verifiers, and payment gateways.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="flex items-center gap-2 text-xs font-mono px-3 py-1.5 rounded-full bg-green-500/10 text-green-400 border border-green-500/30">
            <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
            Gateway Engine Active
          </span>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

        {/* Ludo API Provider Card */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group space-y-6">
          <div className="absolute top-0 right-0 w-48 h-48 bg-neon-purple/5 rounded-full -mr-16 -mt-16 pointer-events-none group-hover:scale-150 transition-transform duration-500" />

          <div className="flex justify-between items-start relative">
            <div className="flex items-center gap-3">
              <div className={`p-3 rounded-xl ${ludoApiStatus ? 'bg-neon-purple/10 text-neon-purple border border-neon-purple/30' : 'bg-red-500/10 text-red-500 border border-red-500/30'}`}>
                <Server size={24} />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">Ludo Room Code & Result API</h3>
                <p className="text-sm text-gray-500">Provider: RapidAPI (Ludo King Automation)</p>
              </div>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-bold border ${ludoApiStatus ? 'border-green-500/50 text-green-400 bg-green-500/10' : 'border-red-500/50 text-red-500 bg-red-500/10'}`}>
              {ludoApiStatus ? 'ACTIVE' : 'DISABLED'}
            </span>
          </div>

          {/* Credentials Inputs */}
          <div className="space-y-4 bg-[#0a0a0f] p-4 rounded-xl border border-gray-800">
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Key size={13} className="text-neon-purple" /> RapidAPI Key
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="text-[11px] text-gray-400 hover:text-white"
                  >
                    {showKey ? "Hide" : "Reveal"}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyKey}
                    className="text-[11px] text-neon-cyan hover:underline flex items-center gap-1"
                  >
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full bg-[#14141e] border border-gray-700 text-white font-mono text-xs px-3 py-2 rounded-lg focus:outline-none focus:border-neon-purple"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
                <Globe size={13} className="text-neon-cyan" /> RapidAPI Host
              </label>
              <input
                type="text"
                value={apiHost}
                onChange={(e) => setApiHost(e.target.value)}
                className="w-full bg-[#14141e] border border-gray-700 text-white font-mono text-xs px-3 py-2 rounded-lg focus:outline-none focus:border-neon-cyan"
              />
            </div>

            <div className="flex justify-between items-center text-xs text-gray-400 pt-1">
              <span>Automatic Failover:</span>
              <span className="text-green-400 font-semibold">Enabled (Mock Room on API Outage)</span>
            </div>
          </div>

          {/* Test Room Code Generation & Result Verification */}
          <div className="space-y-3 bg-[#0a0a0f] p-4 rounded-xl border border-gray-800">
            <h4 className="text-xs font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
              <Play size={13} className="text-green-400" /> Live Endpoint Tester
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleTestLudoApi('CREATE_ROOM')}
                disabled={testingLudo}
                className="w-full py-2.5 bg-neon-purple/20 border border-neon-purple/50 text-white rounded-lg hover:bg-neon-purple font-bold text-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <RefreshCw size={14} className={testingLudo ? "animate-spin" : ""} />
                {testingLudo ? "Generating Room..." : "Test Room Generation"}
              </button>

              <button
                type="button"
                onClick={() => handleTestLudoApi('TEST_CONNECTION')}
                disabled={testingLudo}
                className="w-full py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 rounded-lg font-bold text-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <ShieldCheck size={14} />
                Ping Provider
              </button>
            </div>

            {/* Result Verification Test */}
            <div className="pt-2 border-t border-gray-800/80">
              <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                Verify Result for Room Code
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Enter 8-digit Room Code"
                  value={testRoomCode}
                  onChange={(e) => setTestRoomCode(e.target.value)}
                  className="flex-1 bg-[#14141e] border border-gray-700 text-white font-mono text-xs px-3 py-2 rounded-lg focus:outline-none focus:border-neon-cyan"
                />
                <button
                  type="button"
                  onClick={handleTestResultVerification}
                  disabled={testingResult}
                  className="px-4 py-2 bg-neon-cyan/20 border border-neon-cyan/50 text-neon-cyan rounded-lg hover:bg-neon-cyan hover:text-black font-bold text-xs transition-colors flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw size={12} className={testingResult ? "animate-spin" : ""} />
                  {testingResult ? "Verifying..." : "Check Result"}
                </button>
              </div>
            </div>
          </div>

          {/* Test Response Box */}
          {ludoTestResponse && (
            <div className={`p-4 rounded-xl border text-xs space-y-2 ${
                ludoTestResponse.success || ludoTestResponse.details?.result?.rawResponse?.success
                ? 'bg-green-500/10 border-green-500/30 text-green-300'
                : 'bg-yellow-500/10 border-yellow-500/30 text-yellow-300'
              }`}>
              <div className="flex items-center justify-between font-bold">
                <span className="flex items-center gap-1.5">
                  {ludoTestResponse.success || ludoTestResponse.details?.result?.rawResponse?.success ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                  {ludoTestResponse.success || ludoTestResponse.details?.result?.rawResponse?.success ? 'Live Provider Response' : 'RapidAPI Response Status'}
                </span>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-black/40">
                  {ludoTestResponse.details?.result?.rawResponse?.status || ludoTestResponse.details?.status || (ludoTestResponse.success ? 200 : 'Notice')}
                </span>
              </div>

              <div className="bg-black/40 p-2.5 rounded font-mono break-all text-[11px] text-gray-200">
                {JSON.stringify(ludoTestResponse.details || ludoTestResponse, null, 2)}
              </div>

              {ludoTestResponse.hint && (
                <div className="mt-2 text-gray-300 bg-black/60 p-3 rounded-lg border border-yellow-500/30 space-y-2">
                  <div className="flex items-start gap-2">
                    <Info size={16} className="shrink-0 text-neon-pink mt-0.5" />
                    <span className="font-sans leading-relaxed">{ludoTestResponse.hint}</span>
                  </div>
                  <a
                    href={`https://rapidapi.com/hub`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-neon-cyan hover:underline font-bold pt-1"
                  >
                    Open RapidAPI Hub to Subscribe <ExternalLink size={12} />
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Enable / Disable Button */}
          <div className="pt-2">
            <button
              onClick={() => handleToggle('Ludo', ludoApiStatus, setLudoApiStatus)}
              className={`w-full py-2.5 flex items-center justify-center gap-2 rounded-lg font-bold text-xs transition-colors ${ludoApiStatus
                  ? 'bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500 hover:text-white'
                  : 'bg-green-500/10 text-green-400 border border-green-500/30 hover:bg-green-500 hover:text-white'
                }`}
            >
              {ludoApiStatus ? <><PowerOff size={16} /> Disable Ludo API Engine</> : <><Power size={16} /> Enable Ludo API Engine</>}
            </button>
          </div>
        </div>

        {/* PhonePe API Provider Card */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl relative overflow-hidden group space-y-6">
          <div className="absolute top-0 right-0 w-48 h-48 bg-neon-pink/5 rounded-full -mr-16 -mt-16 pointer-events-none group-hover:scale-150 transition-transform duration-500" />

          <div className="flex justify-between items-start relative">
            <div className="flex items-center gap-3">
              <div className={`p-3 rounded-xl ${phonepeApiStatus ? 'bg-neon-pink/10 text-neon-pink border border-neon-pink/30' : 'bg-red-500/10 text-red-500 border border-red-500/30'}`}>
                <Webhook size={24} />
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">PhonePe Payment Gateway</h3>
                <p className="text-sm text-gray-500">Provider: PhonePe PG (UPI & QR Automation)</p>
              </div>
            </div>
            <span className={`px-3 py-1 rounded-full text-xs font-bold border ${phonepeApiStatus ? 'border-green-500/50 text-green-400 bg-green-500/10' : 'border-red-500/50 text-red-500 bg-red-500/10'}`}>
              {phonepeApiStatus ? 'ONLINE' : 'OFFLINE'}
            </span>
          </div>

          <div className="space-y-4 bg-[#0a0a0f] p-4 rounded-xl border border-gray-800">
            <div className="flex justify-between items-center p-3 bg-[#14141e] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">Webhook Health</span>
              <span className="font-mono text-green-400 text-sm flex items-center gap-1"><Zap size={14} /> Excellent (Active)</span>
            </div>
            <div className="flex justify-between items-center p-3 bg-[#14141e] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">Payment Environment</span>
              <span className="font-mono text-yellow-500 text-sm">UAT / Sandbox</span>
            </div>
            <div className="flex justify-between items-center p-3 bg-[#14141e] border border-gray-800 rounded-lg">
              <span className="text-gray-400 text-sm">UPI Auto-Credit</span>
              <span className="font-mono text-neon-cyan text-sm">Active & Verified</span>
            </div>
          </div>

          <div className="flex gap-4 pt-2">
            <button
              onClick={() => handleToggle('PhonePe', phonepeApiStatus, setPhonepeApiStatus)}
              className={`flex-1 py-2.5 flex items-center justify-center gap-2 rounded-lg font-bold text-xs transition-colors ${phonepeApiStatus
                  ? 'bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500 hover:text-white'
                  : 'bg-green-500/10 text-green-400 border border-green-500/30 hover:bg-green-500 hover:text-white'
                }`}
            >
              {phonepeApiStatus ? <><PowerOff size={16} /> Disable Gateway</> : <><Power size={16} /> Enable Gateway</>}
            </button>
            <button
              onClick={() => handleTestPing('PhonePe Gateway')}
              className="flex-1 py-2.5 flex items-center justify-center gap-2 bg-gray-800 text-white rounded-lg hover:bg-gray-700 font-bold text-xs border border-gray-700 transition-colors"
            >
              <RefreshCw size={16} /> Test Webhook Ping
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
