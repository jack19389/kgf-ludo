"use client";

import { useState, useEffect } from "react";
import { Settings, Save } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/config";

export default function PaymentSettingsPage() {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState({
    qrApiUrl: "https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=upi://pay?pa=admin@upi&pn=Ludo&am={amount}&tr={orderId}",
    apiMethod: "GET",
    qrResponseField: "",
  });

  useEffect(() => {
    if (!db) return;
    getDoc(doc(db, "settings", "paymentConfig")).then((docSnap) => {
      if (docSnap.exists()) {
        setConfig(docSnap.data() as any);
      }
      setLoading(false);
    });
  }, []);

  const handleSave = async () => {
    if (profile?.role !== "ADMIN") return toast.error("Unauthorized");
    setSaving(true);
    try {
      await setDoc(doc(db!, "settings", "paymentConfig"), config);
      toast.success("Payment settings saved!");
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-8 text-white">Loading...</div>;

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <Settings className="text-neon-purple" size={32} /> 
          Payment Configuration
        </h2>
        <p className="text-gray-400 mt-1">Configure the Dynamic QR API integration.</p>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 max-w-2xl">
        <div className="space-y-6">
          <div>
            <label className="block text-sm text-gray-400 mb-2">Dynamic QR API URL</label>
            <input
              type="text"
              value={config.qrApiUrl}
              onChange={(e) => setConfig({ ...config, qrApiUrl: e.target.value })}
              className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:border-neon-purple focus:outline-none"
              placeholder="https://example.com/api/generate?amount={amount}&orderId={orderId}"
            />
            <p className="text-xs text-gray-500 mt-2">Available placeholders: {"{amount}"}, {"{orderId}"}, {"{userId}"}</p>
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-2">API Method</label>
            <select
              value={config.apiMethod}
              onChange={(e) => setConfig({ ...config, apiMethod: e.target.value })}
              className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:border-neon-purple focus:outline-none"
            >
              <option value="GET">GET</option>
              <option value="POST">POST</option>
            </select>
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-2">QR Response Image Field (Dot notation)</label>
            <input
              type="text"
              value={config.qrResponseField}
              onChange={(e) => setConfig({ ...config, qrResponseField: e.target.value })}
              className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:border-neon-purple focus:outline-none"
              placeholder="e.g. data.qrImageUrl (Leave blank if API returns raw image URL string or direct image)"
            />
          </div>

          <button
            onClick={handleSave}
            disabled={saving}
            className="px-6 py-3 bg-neon-purple hover:bg-purple-600 text-white font-bold rounded-lg flex items-center gap-2"
          >
            <Save size={18} /> {saving ? "Saving..." : "Save Configuration"}
          </button>
        </div>
      </div>
    </div>
  );
}
