"use client";

import { useState, useEffect } from "react";
import { CreditCard, Save, History, CheckCircle, AlertTriangle } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";

export default function DynamicQRSettingsPage() {
  const { user } = useAuth();
  const [config, setConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  
  const [qrApiUrl, setQrApiUrl] = useState("");

  const fetchConfig = async () => {
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/qr-config', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load config");
      
      setConfig(data);
      setQrApiUrl(data.qrApiUrl);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) fetchConfig();
  }, [user]);

  const handleSave = async () => {
    if (!qrApiUrl.includes("{amount}")) {
      toast.error("URL must contain the exact '{amount}' placeholder");
      return;
    }
    
    if (!window.confirm("Changing the URL will create a new Version. Existing payments will remain on their current version. Proceed?")) return;

    setSaving(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/qr-config', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ qrApiUrl })
      });
      const data = await res.json();
      
      if (!res.ok) throw new Error(data.error || "Failed to save config");
      
      toast.success("Dynamic QR Settings Updated!");
      await fetchConfig();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-8 text-gray-400">Loading settings...</div>;

  return (
    <div className="p-8 animate-in fade-in duration-500 max-w-4xl mx-auto">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <CreditCard className="text-neon-cyan" size={32} /> 
          DYNAMIC QR PAYMENT SETTINGS
        </h2>
        <p className="text-gray-400 mt-2">Manage the payment receiving URL template. The unique payment amount system ensures global uniqueness across all versions.</p>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl mb-8 border-l-4 border-l-neon-cyan">
        <h3 className="text-xl font-bold text-white flex items-center gap-2 mb-4">
          <CheckCircle className="text-green-400" /> Active Configuration (Version {config?.version || 1})
        </h3>
        
        <div className="bg-[#0a0a0f] p-4 rounded-lg border border-gray-800 mb-6">
          <label className="block text-sm font-bold text-gray-400 mb-2">Current Payment URL Template</label>
          <input 
            type="text"
            value={qrApiUrl}
            onChange={(e) => setQrApiUrl(e.target.value)}
            className="w-full bg-[#14141e] border border-gray-700 text-white p-3 rounded focus:outline-none focus:border-neon-cyan font-mono text-sm"
            placeholder="https://example.com/pay?amount={amount}"
          />
          <p className="text-xs text-gray-500 mt-2 flex items-center gap-1">
            <AlertTriangle size={14} className="text-yellow-500"/>
            The URL <strong>MUST</strong> contain <code className="bg-gray-800 px-1 rounded text-neon-pink">{"{amount}"}</code> placeholder.
          </p>
        </div>

        <button 
          onClick={handleSave}
          disabled={saving || qrApiUrl === config?.qrApiUrl}
          className="px-6 py-3 bg-neon-cyan text-black font-bold rounded-lg hover:bg-[#00e6c3] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
        >
          <Save size={18} /> {saving ? "SAVING..." : "SAVE URL & BUMP VERSION"}
        </button>
      </div>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
        <h3 className="text-xl font-bold text-white flex items-center gap-2 mb-6">
          <History className="text-gray-400" /> QR URL History
        </h3>
        
        {config?.history && config.history.length > 0 ? (
          <div className="space-y-4">
            {config.history.map((h: any, i: number) => (
              <div key={i} className="bg-[#0a0a0f] p-4 rounded-lg border border-gray-800 relative opacity-70">
                <div className="absolute top-4 right-4 bg-gray-800 text-gray-400 px-2 py-1 rounded text-xs font-bold">
                  Historical
                </div>
                <div className="font-bold text-gray-300">Version {h.version}</div>
                <div className="text-sm font-mono text-gray-500 mt-2 break-all">{h.url}</div>
                <div className="text-xs text-gray-600 mt-2">
                  Ended: {new Date(h.endedAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center p-8 text-gray-500">
            No history available yet. 
          </div>
        )}
      </div>

    </div>
  );
}
