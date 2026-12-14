"use client";

import { useState, useEffect } from "react";
import { FileSignature, Save, Link2, Type, Image as ImageIcon, CheckCircle, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";

interface CMSState {
  terms: string;
  privacy: string;
  responsibleGaming: string;
  logoUrl: string;
  platformName: string;
  supportEmail: string;
  discordUrl: string;
  telegramUrl: string;
  heroHeadline: string;
  heroSubhead: string;
  activePlayersText: string;
}

const defaultCMSState: CMSState = {
  terms: `1. Acceptance of Terms\nBy accessing KGF Ludo, you agree to be bound by these Terms of Service. All games involve real digital coins.\n\n2. Fair Play & Anti-Cheat\nAny use of automated tools, emulators with altered physics, or multi-accounting is strictly prohibited and subject to immediate coin forfeiture.`,
  privacy: `We collect your phone number and payment references strictly to facilitate deposit verification and withdrawals. We do not sell your personal data to any third parties. All transactions are protected via SSL and server-side verification.`,
  responsibleGaming: `Play responsibly. Only participate with amounts you are comfortable with. If you feel you need a cooldown period or wish to suspend your account, please reach out to customer support.`,
  logoUrl: "/images/kgf-ludo-logo.png",
  platformName: "KGF Ludo",
  supportEmail: "support@kgfludo.com",
  discordUrl: "https://discord.gg/kgfludo",
  telegramUrl: "https://t.me/KGFLudo24x7",
  heroHeadline: "Play Ludo. Win Real Cash.",
  heroSubhead: "The premium skill-based Ludo platform. 100% Secure, Instant Withdrawals, No Bots.",
  activePlayersText: "Over 50,000+ Active Players"
};

export default function AdminCMSPage() {
  const [activeTab, setActiveTab] = useState<"LEGAL" | "BRANDING" | "HOMEPAGE">("LEGAL");
  const [form, setForm] = useState<CMSState>(defaultCMSState);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ doc, getDoc }) => {
        if (!db) return;

        getDoc(doc(db, "settings", "cms"))
          .then((snap) => {
            if (snap.exists()) {
              const data = snap.data();
              setForm((prev) => ({
                ...prev,
                ...data
              }));
            }
          })
          .catch((err) => {
            console.warn("CMS fetch warning:", err);
          })
          .finally(() => setLoading(false));
      });
    });
  }, []);

  const handleChange = (key: keyof CMSState, val: string) => {
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const handleSave = async () => {
    setSaving(true);
    const toastId = toast.loading("Publishing CMS settings to Firestore...");

    try {
      const { db, auth } = await import("@/lib/firebase/config");
      const { doc, setDoc, collection, addDoc } = await import("firebase/firestore");

      if (!db) throw new Error("Database not connected");

      await setDoc(doc(db, "settings", "cms"), {
        ...form,
        updatedAt: Date.now(),
        updatedBy: auth.currentUser?.email || auth.currentUser?.uid || "Admin"
      }, { merge: true });

      // Also record in auditLogs
      try {
        await addDoc(collection(db, "auditLogs"), {
          action: "CMS_SETTINGS_UPDATE",
          target: "settings/cms",
          adminName: auth.currentUser?.email || "Admin",
          adminUserId: auth.currentUser?.uid || "admin",
          details: `Updated CMS tab: ${activeTab} settings`,
          timestamp: Date.now()
        });
      } catch {}

      toast.success("Content saved and published successfully!", { id: toastId });
    } catch (err: any) {
      toast.error(err.message || "Failed to save CMS settings", { id: toastId });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-5xl mx-auto">
      <header className="mb-6 sm:mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
            <FileSignature className="text-neon-pink shrink-0" size={28} />
            <span>CMS &amp; Legal Pages</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Manage website content, legal policies, branding, and copy live in Firestore.</p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-5 sm:px-6 py-2.5 bg-neon-pink hover:bg-neon-purple text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 text-sm disabled:opacity-50 shadow-lg shadow-neon-pink/20 self-start sm:self-auto"
        >
          {saving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
          Save &amp; Publish Changes
        </button>
      </header>

      {/* Tabs */}
      <div className="flex space-x-1 border-b border-gray-800 mb-6 sm:mb-8 overflow-x-auto no-scrollbar">
        {(["LEGAL", "BRANDING", "HOMEPAGE"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-5 sm:px-6 py-3 font-bold text-xs sm:text-sm transition-colors relative whitespace-nowrap shrink-0 ${
              activeTab === tab ? "text-neon-pink" : "text-gray-400 hover:text-white"
            }`}
          >
            {tab}
            {activeTab === tab && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-neon-pink shadow-[0_0_10px_#ec4899]" />
            )}
          </button>
        ))}
      </div>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl p-4 sm:p-6 shadow-2xl min-h-[420px] sm:min-h-[500px]">
        {loading ? (
          <div className="flex flex-col items-center justify-center p-20 space-y-3">
            <RefreshCw className="animate-spin text-neon-pink" size={32} />
            <p className="text-gray-400 text-sm">Loading live CMS config...</p>
          </div>
        ) : activeTab === "LEGAL" ? (
          <div className="space-y-6 animate-in fade-in">
            <h3 className="text-xl font-bold text-white mb-4">Legal Documents & User Policies</h3>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-bold text-gray-400">Terms & Conditions</label>
                <textarea
                  value={form.terms}
                  onChange={(e) => handleChange("terms", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-gray-300 p-4 rounded-lg focus:outline-none focus:border-neon-pink mt-2 min-h-[140px] font-mono text-sm leading-relaxed"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400">Privacy Policy</label>
                <textarea
                  value={form.privacy}
                  onChange={(e) => handleChange("privacy", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-gray-300 p-4 rounded-lg focus:outline-none focus:border-neon-pink mt-2 min-h-[120px] font-mono text-sm leading-relaxed"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400">Responsible Gaming Guidelines</label>
                <textarea
                  value={form.responsibleGaming}
                  onChange={(e) => handleChange("responsibleGaming", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-gray-300 p-4 rounded-lg focus:outline-none focus:border-neon-pink mt-2 min-h-[100px] font-mono text-sm leading-relaxed"
                />
              </div>
            </div>
          </div>
        ) : activeTab === "BRANDING" ? (
          <div className="space-y-6 animate-in fade-in">
            <h3 className="text-xl font-bold text-white mb-4">Platform Identity & Contact</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="text-sm font-bold text-gray-400 flex items-center gap-2">
                  <ImageIcon size={16} /> Logo URL
                </label>
                <input
                  type="text"
                  value={form.logoUrl}
                  onChange={(e) => handleChange("logoUrl", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-pink mt-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400 flex items-center gap-2">
                  <Type size={16} /> Platform Display Name
                </label>
                <input
                  type="text"
                  value={form.platformName}
                  onChange={(e) => handleChange("platformName", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-pink mt-2 text-sm"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400 flex items-center gap-2">
                  <Link2 size={16} /> Support Contact Email
                </label>
                <input
                  type="email"
                  value={form.supportEmail}
                  onChange={(e) => handleChange("supportEmail", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-pink mt-2 text-sm"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400 flex items-center gap-2">
                  <Link2 size={16} /> Discord Community Link
                </label>
                <input
                  type="text"
                  value={form.discordUrl}
                  onChange={(e) => handleChange("discordUrl", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-pink mt-2 text-sm font-mono"
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-sm font-bold text-gray-400 flex items-center gap-2">
                  <Link2 size={16} /> Official Telegram Support / Channel (t.me/username or @username)
                </label>
                <input
                  type="text"
                  value={form.telegramUrl}
                  onChange={(e) => handleChange("telegramUrl", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-pink mt-2 text-sm font-mono"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6 animate-in fade-in">
            <h3 className="text-xl font-bold text-white mb-4">Homepage Banner Copy</h3>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-bold text-gray-400">Hero Headline</label>
                <input
                  type="text"
                  value={form.heroHeadline}
                  onChange={(e) => handleChange("heroHeadline", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-pink mt-2 text-sm"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400">Hero Subheadline</label>
                <textarea
                  value={form.heroSubhead}
                  onChange={(e) => handleChange("heroSubhead", e.target.value)}
                  rows={3}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-pink mt-2 text-sm"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400">Active Players Social Proof Badge</label>
                <input
                  type="text"
                  value={form.activePlayersText}
                  onChange={(e) => handleChange("activePlayersText", e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-pink mt-2 text-sm"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
