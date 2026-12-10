"use client";

import { useState, useEffect } from "react";
import {
  Settings, Save, BellRing, ToggleLeft, ToggleRight, Trash2, Coins,
  LayoutTemplate, Plus, Percent, RefreshCw, Calculator, ArrowRight,
  ShieldAlert, Sparkles, CheckCircle2, Sliders, HelpCircle, Send, UserCheck, Users
} from "lucide-react";
import toast from "react-hot-toast";
import {
  useSettings, LandingPageSettings, PlatformSettings, MatchPricingTier,
  PlatformFeeConfig, defaultPlatformFeeConfig
} from "@/providers/SettingsProvider";
import {
  calculateMatchFee,
  calculateSettlementWithReferralBreakdown,
  DEFAULT_FEE_CONFIG,
} from "@/lib/utils/fee";
import { normalizeTelegramUrl } from "@/lib/utils/telegram";
import { useAuth } from "@/providers/AuthProvider";

export default function AdminSettingsPage() {
  const { user } = useAuth();
  const {
    landingSettings,
    updateLandingSettings,
    platformSettings,
    updatePlatformSettings,
    telegramSupportUrl,
  } = useSettings();

  const [maintenance, setMaintenance] = useState(platformSettings.maintenanceMode || false);
  const [freezeMatches, setFreezeMatches] = useState(platformSettings.emergencyFreezes?.matches || false);
  const [freezePayments, setFreezePayments] = useState(platformSettings.emergencyFreezes?.payments || false);
  const [freezeCoins, setFreezeCoins] = useState(platformSettings.emergencyFreezes?.coins || false);
  const [autoSettleMode, setAutoSettleMode] = useState<'ADMIN_REVIEW' | 'AUTO_SETTLE'>(
    platformSettings.resultVerification?.autoSettleMode || 'ADMIN_REVIEW'
  );
  const [supportTelegramUrl, setSupportTelegramUrl] = useState(
    platformSettings.supportTelegramUrl || telegramSupportUrl
  );
  const [announcement, setAnnouncement] = useState("");
  const [announcementTargetType, setAnnouncementTargetType] = useState<"ALL" | "SPECIFIC_USER">("ALL");
  const [announcementTitle, setAnnouncementTitle] = useState("Personal Announcement from Admin");
  const [targetUserSearch, setTargetUserSearch] = useState("");
  const [targetUserId, setTargetUserId] = useState("");
  const [sendingAnnouncement, setSendingAnnouncement] = useState(false);
  const [adminUsers, setAdminUsers] = useState<any[]>([]);
  const [userAnnouncements, setUserAnnouncements] = useState<any[]>([]);
  const [announcementListTab, setAnnouncementListTab] = useState<"GLOBAL" | "USER">("GLOBAL");

  // Local state for Landing Page edits
  const [formSettings, setFormSettings] = useState<LandingPageSettings>(landingSettings);
  const [newTicker, setNewTicker] = useState("");

  // Local state for Match Pricing
  const [pricingTiers, setPricingTiers] = useState<MatchPricingTier[]>(platformSettings.matchPricing);

  // Local state for Platform Fee Management & Referral Commission
  const [feeConfig, setFeeConfig] = useState<PlatformFeeConfig>(
    platformSettings.feeConfig || defaultPlatformFeeConfig
  );
  const [referralEnabled, setReferralEnabled] = useState<boolean>(true);
  const [referralCommissionPercentage, setReferralCommissionPercentage] = useState<number>(2);

  // Local state for interactive test calculator
  const [testAmount, setTestAmount] = useState<number>(100);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Sync when provider loads
  useEffect(() => {
    setFormSettings(landingSettings);
  }, [landingSettings]);

  useEffect(() => {
    setPricingTiers(platformSettings.matchPricing);
    setMaintenance(platformSettings.maintenanceMode || false);
    setFreezeMatches(platformSettings.emergencyFreezes?.matches || false);
    setFreezePayments(platformSettings.emergencyFreezes?.payments || false);
    setFreezeCoins(platformSettings.emergencyFreezes?.coins || false);
    setAutoSettleMode(
      platformSettings.resultVerification?.autoSettleMode === 'AUTO_SETTLE'
        ? 'AUTO_SETTLE'
        : 'ADMIN_REVIEW'
    );
    if (platformSettings.feeConfig) {
      setFeeConfig(platformSettings.feeConfig);
    }
    if (platformSettings.supportTelegramUrl || telegramSupportUrl) {
      setSupportTelegramUrl(platformSettings.supportTelegramUrl || telegramSupportUrl);
    }
  }, [platformSettings, telegramSupportUrl]);

  const [announcements, setAnnouncements] = useState<{ id: number, text: string, date: string }[]>(
    platformSettings.announcements || []
  );

  useEffect(() => {
    if (platformSettings.announcements) {
      setAnnouncements(platformSettings.announcements);
    }
  }, [platformSettings]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await user.getIdToken();
        const [usersRes, annRes, refSettingsRes] = await Promise.all([
          fetch('/api/admin/users', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/admin/announcements', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/admin/referrals/settings', { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        const usersData = await usersRes.json();
        const annData = await annRes.json();
        const refData = await refSettingsRes.json();
        if (!cancelled && usersRes.ok && Array.isArray(usersData.users)) {
          setAdminUsers(usersData.users);
        }
        if (!cancelled && annRes.ok && Array.isArray(annData.announcements)) {
          setUserAnnouncements(annData.announcements);
        }
        if (!cancelled && refSettingsRes.ok && refData.settings) {
          setReferralEnabled(refData.settings.enabled ?? true);
          if (typeof refData.settings.commissionPercentage === 'number') {
            setReferralCommissionPercentage(refData.settings.commissionPercentage);
          }
        }
      } catch {
        // Ignore silent prefetch errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Real-time calculation for the interactive test sandbox
  const testCalculation = calculateMatchFee(testAmount, 2, feeConfig);
  const testSettlementBreakdown = calculateSettlementWithReferralBreakdown({
    entryAmount: testAmount,
    playerCount: 2,
    feeConfig,
    referralEnabled,
    referralCommissionPercent: referralCommissionPercentage,
    hasValidReferrer: true,
    isWinningSettlement: true,
  });

  const handleSaveSettings = async () => {
    setIsSaving(true);
    try {
      const updatedPlatform: PlatformSettings = {
        ...platformSettings,
        feeConfig,
        resultVerification: {
          autoSettleMode,
        },
        matchPricing: pricingTiers,
        maintenanceMode: maintenance,
        supportTelegramUrl: normalizeTelegramUrl(supportTelegramUrl),
        emergencyFreezes: {
          platform: maintenance,
          matches: freezeMatches,
          payments: freezePayments,
          coins: freezeCoins
        }
      };

      await updatePlatformSettings(updatedPlatform);

      // Also sync to secure admin endpoints if authenticated
      if (user) {
        try {
          const token = await user.getIdToken();
          await Promise.all([
            fetch('/api/admin/settings', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify(updatedPlatform)
            }),
            fetch('/api/admin/referrals/settings', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({
                enabled: referralEnabled,
                commissionPercentage: referralCommissionPercentage,
              })
            }),
          ]);
        } catch (apiErr) {
          console.warn("Server API sync warning:", apiErr);
        }
      }

      toast.success("Platform fees & system settings saved successfully!");
    } catch (err: any) {
      console.error("Error saving settings:", err);
      toast.error(err.message || "Failed to save settings");
    } finally {
      setIsSaving(false);
    }
  };

  const recalculateTiersForConfig = (
    tiers: MatchPricingTier[],
    config: PlatformFeeConfig
  ): MatchPricingTier[] =>
    tiers.map((tier) => {
      const calc = calculateMatchFee(tier.entryFee, 2, config);
      return {
        ...tier,
        pool: calc.winnerPrize,
        platformFee: calc.totalPlatformFee,
      };
    });

  const updateFeeConfigAndSyncTiers = (nextConfig: PlatformFeeConfig) => {
    setFeeConfig(nextConfig);
    setPricingTiers((prev) => recalculateTiersForConfig(prev, nextConfig));
  };

  const handleAutoRecalculateTiers = () => {
    setPricingTiers(recalculateTiersForConfig(pricingTiers, feeConfig));
    toast.success("All match pricing tiers updated to match active fee rules!");
  };

  const handleResetFeeConfig = () => {
    const reset = { ...DEFAULT_FEE_CONFIG };
    updateFeeConfigAndSyncTiers(reset);
    toast.success("Fee configuration reset to defaults (10% standard / 6% high stakes).");
  };

  const handlePostAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announcement.trim()) return;

    if (announcementTargetType === "SPECIFIC_USER") {
      if (!targetUserId) {
        toast.error("Please select a target user first.");
        return;
      }
      setSendingAnnouncement(true);
      try {
        const token = await user?.getIdToken();
        const res = await fetch('/api/admin/announcements', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            targetUserId,
            title: announcementTitle.trim() || 'Personal Announcement from Admin',
            message: announcement.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to send announcement');
        if (data.announcement) {
          setUserAnnouncements((prev) => [data.announcement, ...prev]);
        }
        setAnnouncement("");
        setAnnouncementListTab("USER");
        toast.success("Personal announcement sent to user!");
      } catch (err: any) {
        toast.error(err.message || "Failed to send user announcement");
      } finally {
        setSendingAnnouncement(false);
      }
      return;
    }

    const newAnnouncements = [{
      id: Date.now(),
      text: announcement.trim(),
      date: "Just now"
    }, ...announcements];

    await updatePlatformSettings({
      ...platformSettings,
      announcements: newAnnouncements
    });

    setAnnouncement("");
    setAnnouncementListTab("GLOBAL");
    toast.success("Announcement posted to all users!");
  };

  const deleteUserAnnouncement = async (id: string) => {
    try {
      const token = await user?.getIdToken();
      const res = await fetch(`/api/admin/announcements?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete');
      setUserAnnouncements((prev) => prev.filter((item) => item.id !== id));
      toast.success("User announcement deleted");
    } catch (err: any) {
      toast.error(err.message || "Failed to delete user announcement");
    }
  };

  const deleteAnnouncement = async (id: number) => {
    const newAnnouncements = announcements.filter(x => x.id !== id);
    await updatePlatformSettings({
      ...platformSettings,
      announcements: newAnnouncements
    });
  };

  const handleSaveLandingSettings = async () => {
    await updateLandingSettings(formSettings);
  };

  const addTicker = () => {
    if (!newTicker.trim()) return;
    setFormSettings({
      ...formSettings,
      winnersTicker: [newTicker, ...formSettings.winnersTicker]
    });
    setNewTicker("");
  };

  const removeTicker = (index: number) => {
    const updated = [...formSettings.winnersTicker];
    updated.splice(index, 1);
    setFormSettings({ ...formSettings, winnersTicker: updated });
  };

  const addPricingTier = () => {
    const defaultEntry = 200;
    const calc = calculateMatchFee(defaultEntry, 2, feeConfig);
    const newTier: MatchPricingTier = {
      id: `tier-${Date.now()}`,
      entryFee: defaultEntry,
      pool: calc.winnerPrize,
      platformFee: calc.totalPlatformFee
    };
    setPricingTiers([...pricingTiers, newTier]);
  };

  const removePricingTier = (id: string) => {
    setPricingTiers(pricingTiers.filter(t => t.id !== id));
  };

  const updateTier = (id: string, field: keyof MatchPricingTier, value: number) => {
    setPricingTiers(pricingTiers.map(t => {
      if (t.id === id) {
        const updated = { ...t, [field]: value };
        // If entry fee changed, automatically suggest pool and cut unless manually overridden
        if (field === 'entryFee') {
          const calc = calculateMatchFee(value, 2, feeConfig);
          updated.pool = calc.winnerPrize;
          updated.platformFee = calc.totalPlatformFee;
        }
        return updated;
      }
      return t;
    }));
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-6xl mx-auto space-y-6 sm:space-y-8">
      {/* Page Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-800 pb-5 sm:pb-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-2.5 sm:gap-3">
            <Settings className="text-neon-purple shrink-0" size={28} />
            <span>Platform Settings &amp; Fee Management</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">
            Configure global platform commissions, tiered rates, match pricing, and live variables.
          </p>
        </div>

        <button
          onClick={handleSaveSettings}
          disabled={isSaving}
          className="px-5 sm:px-6 py-2.5 sm:py-3 bg-gradient-to-r from-neon-purple to-neon-pink hover:opacity-90 text-white font-bold rounded-xl shadow-[0_0_20px_rgba(139,92,246,0.3)] transition-all flex items-center justify-center gap-2 self-start md:self-auto text-sm sm:text-base disabled:opacity-50"
        >
          <Save size={18} />
          {isSaving ? "Saving..." : "Save All Changes"}
        </button>
      </header>

      {/* ============================================================== */}
      {/* 1. DEDICATED PLATFORM FEE & COMMISSION CONTROL CENTER */}
      {/* ============================================================== */}
      <section className="bg-gradient-to-b from-[#161622] to-[#11111a] border border-neon-purple/40 rounded-2xl p-4 sm:p-6 md:p-8 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-neon-purple/5 blur-3xl pointer-events-none rounded-full" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-neon-pink/5 blur-3xl pointer-events-none rounded-full" />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-800 pb-6 mb-6">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-neon-purple/20 border border-neon-purple/40 text-neon-purple rounded-xl shadow-[0_0_15px_rgba(139,92,246,0.2)]">
              <Percent size={24} />
            </div>
            <div>
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                Platform Fee & Commission Structure
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-neon-cyan/10 border border-neon-cyan/30 text-neon-cyan font-mono">
                  {feeConfig.feeMode === 'tiered' ? '🎯 Tiered Mode' : '⚡ Flat Rate Mode'}
                </span>
              </h3>
              <p className="text-gray-400 text-sm">
                Control the percentage the house retains from match prize pools.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleResetFeeConfig}
              className="px-3 py-1.5 bg-gray-800/80 hover:bg-gray-700 text-gray-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors"
              title="Reset to 10% standard / 6% high-stakes"
            >
              <RefreshCw size={13} /> Reset Defaults
            </button>
          </div>
        </div>

        {/* Fee Mode Switcher */}
        <div className="mb-6">
          <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-3">
            Select Fee Calculation Model
          </label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div
              onClick={() => updateFeeConfigAndSyncTiers({ ...feeConfig, feeMode: 'tiered' })}
              className={`p-4 rounded-xl border cursor-pointer transition-all ${feeConfig.feeMode === 'tiered'
                ? 'bg-neon-purple/10 border-neon-purple shadow-[0_0_15px_rgba(139,92,246,0.2)]'
                : 'bg-[#0e0e16] border-gray-800 hover:border-gray-700 opacity-70'
                }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="font-bold text-white flex items-center gap-2">
                    🎯 Tiered Dynamic Commission
                    {feeConfig.feeMode === 'tiered' && (
                      <CheckCircle2 size={16} className="text-neon-cyan" />
                    )}
                  </h4>
                  <p className="text-xs text-gray-400 mt-1">
                    Standard fee for regular matches, discounted fee for high stakes matches to boost large bets.
                  </p>
                </div>
              </div>
            </div>

            <div
              onClick={() => updateFeeConfigAndSyncTiers({ ...feeConfig, feeMode: 'flat' })}
              className={`p-4 rounded-xl border cursor-pointer transition-all ${feeConfig.feeMode === 'flat'
                ? 'bg-neon-pink/10 border-neon-pink shadow-[0_0_15px_rgba(244,63,94,0.2)]'
                : 'bg-[#0e0e16] border-gray-800 hover:border-gray-700 opacity-70'
                }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="font-bold text-white flex items-center gap-2">
                    ⚡ Flat Commission Rate
                    {feeConfig.feeMode === 'flat' && (
                      <CheckCircle2 size={16} className="text-neon-pink" />
                    )}
                  </h4>
                  <p className="text-xs text-gray-400 mt-1">
                    Apply a uniform percentage fee to every single match regardless of stake amount.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Inputs based on selected mode */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          {feeConfig.feeMode === 'tiered' ? (
            <>
              {/* Standard Fee */}
              <div className="bg-[#0e0e16] p-5 rounded-xl border border-gray-800/80 space-y-3">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                    Standard Match Fee
                  </label>
                  <span className="text-lg font-black text-neon-cyan">
                    {feeConfig.defaultFeePercent ?? 10}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="30"
                  step="1"
                  value={feeConfig.defaultFeePercent ?? 10}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    updateFeeConfigAndSyncTiers({
                      ...feeConfig,
                      defaultFeePercent: Number.isNaN(parsed) ? 0 : parsed,
                    });
                  }}
                  className="w-full accent-neon-cyan cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-gray-500">
                  <span>0%</span>
                  <span>Applies to matches &le; 🪙 {feeConfig.highStakesThreshold ?? 500}</span>
                  <span>30%</span>
                </div>
              </div>

              {/* High Stakes Threshold */}
              <div className="bg-[#0e0e16] p-5 rounded-xl border border-gray-800/80 space-y-3">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                    High Stakes Threshold
                  </label>
                  <span className="text-lg font-black text-yellow-400">
                    🪙 {feeConfig.highStakesThreshold ?? 500}
                  </span>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">🪙</span>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={feeConfig.highStakesThreshold ?? 500}
                    onChange={(e) => {
                      const parsed = parseInt(e.target.value, 10);
                      updateFeeConfigAndSyncTiers({
                        ...feeConfig,
                        highStakesThreshold: Number.isNaN(parsed) ? 0 : Math.max(0, parsed),
                      });
                    }}
                    className="w-full bg-[#14141e] border border-gray-700 text-white pl-9 pr-3 py-2 rounded-lg text-sm font-bold focus:outline-none focus:border-neon-purple"
                  />
                </div>
                <p className="text-[11px] text-gray-500">
                  Matches with entry fee above this value get the high-stakes fee rate.
                </p>
              </div>

              {/* High Stakes Fee */}
              <div className="bg-[#0e0e16] p-5 rounded-xl border border-gray-800/80 space-y-3">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                    High Stakes Fee
                  </label>
                  <span className="text-lg font-black text-neon-pink">
                    {feeConfig.highStakesFeePercent ?? 6}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="30"
                  step="1"
                  value={feeConfig.highStakesFeePercent ?? 6}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    updateFeeConfigAndSyncTiers({
                      ...feeConfig,
                      highStakesFeePercent: Number.isNaN(parsed) ? 0 : parsed,
                    });
                  }}
                  className="w-full accent-neon-pink cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-gray-500">
                  <span>0%</span>
                  <span>Applies to matches &gt; 🪙 {feeConfig.highStakesThreshold ?? 500}</span>
                  <span>30%</span>
                </div>
              </div>
            </>
          ) : (
            <div className="lg:col-span-3 bg-[#0e0e16] p-5 rounded-xl border border-gray-800/80 space-y-3">
              <div className="flex justify-between items-center">
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block">
                    Uniform Flat Platform Fee
                  </label>
                  <p className="text-xs text-gray-500 mt-0.5">Applied to all matches across every entry fee tier.</p>
                </div>
                <span className="text-2xl font-black text-neon-pink">
                  {feeConfig.flatFeePercent ?? 10}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="30"
                step="1"
                value={feeConfig.flatFeePercent ?? 10}
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  updateFeeConfigAndSyncTiers({
                    ...feeConfig,
                    flatFeePercent: Number.isNaN(parsed) ? 0 : parsed,
                  });
                }}
                className="w-full accent-neon-pink cursor-pointer"
              />
              <div className="flex justify-between text-xs text-gray-500">
                <span>0% (No fee)</span>
                <span>15%</span>
                <span>30% (High platform cut)</span>
              </div>
            </div>
          )}
        </div>

        {/* ============================================================== */}
        {/* REFERRAL COMMISSION DEDUCTION CONTROLS (FROM PLATFORM FEE) */}
        {/* ============================================================== */}
        <div className="bg-[#0e0e16] p-5 rounded-xl border border-gray-800/80 mb-8 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Users size={16} className="text-emerald-400" />
                Referral Commission System (Deducted From Platform Fee)
              </h4>
              <p className="text-xs text-gray-400 mt-0.5">
                Paid only to an active referrer when their referred player wins a verified match, computed on Winner&apos;s Extra Winning Amount and deducted strictly from Platform Fee.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReferralEnabled((prev) => !prev)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold border transition-all self-start sm:self-auto ${
                referralEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-gray-900 border-gray-700 text-gray-400'
              }`}
            >
              {referralEnabled ? (
                <>
                  <ToggleRight size={18} className="text-emerald-400" />
                  <span>Referral System Enabled</span>
                </>
              ) : (
                <>
                  <ToggleLeft size={18} className="text-gray-500" />
                  <span>Referral System Disabled</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                  Referral Commission (% of Winner Extra Winning)
                </label>
                <span className="text-lg font-black text-emerald-400">
                  {referralCommissionPercentage}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="20"
                step="0.5"
                value={referralCommissionPercentage}
                onChange={(e) => {
                  const parsed = parseFloat(e.target.value);
                  setReferralCommissionPercentage(Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(50, parsed)));
                }}
                className="w-full accent-emerald-400 cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-gray-500">
                <span>0%</span>
                <span>Default: 2%</span>
                <span>20%</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block">
                Exact Referral Commission Percentage (%)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="50"
                  step="0.5"
                  value={referralCommissionPercentage}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    setReferralCommissionPercentage(Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(50, parsed)));
                  }}
                  className="w-full bg-[#14141e] border border-gray-700 text-white px-3 py-2 rounded-lg text-sm font-bold focus:outline-none focus:border-emerald-400"
                />
                <span className="text-sm font-bold text-gray-400">%</span>
              </div>
              <p className="text-[11px] text-gray-500">
                Capped automatically so referral payout never exceeds Original Platform Fee.
              </p>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* INTERACTIVE LIVE TEST CALCULATOR / SIMULATOR */}
        {/* ============================================================== */}
        <div className="bg-[#0b0b12] border border-gray-800 rounded-xl p-5 md:p-6 shadow-inner">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-sm font-bold text-gray-300 uppercase tracking-wider flex items-center gap-2">
              <Calculator size={16} className="text-neon-cyan" />
              Live Fee, Referral &amp; Prize Simulator (Real-Time Sandbox)
            </h4>
            <span className="text-xs text-gray-500 hidden sm:inline">
              Simulates winner with active referrer (click Save Settings above to persist)
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            {/* Input Slider */}
            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-400">Test Entry Fee:</span>
                <span className="text-xl font-bold text-white">🪙 {testAmount}</span>
              </div>
              <input
                type="range"
                min="10"
                max="5000"
                step="10"
                value={testAmount}
                onChange={(e) => setTestAmount(parseInt(e.target.value) || 10)}
                className="w-full accent-neon-purple cursor-pointer"
              />
              <div className="flex flex-wrap gap-1.5">
                {[50, 100, 250, 500, 1000, 2500].map(val => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setTestAmount(val)}
                    className={`px-2.5 py-1 rounded text-xs font-semibold border transition-all ${testAmount === val
                      ? 'bg-neon-purple/20 border-neon-purple text-white'
                      : 'bg-black/30 border-gray-800 text-gray-400 hover:text-white'
                      }`}
                  >
                    🪙 {val}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Outputs */}
            <div className="lg:col-span-7 bg-[#14141e] border border-gray-800 rounded-xl p-4 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className="bg-black/30 p-2.5 rounded-lg border border-white/5">
                  <div className="text-[11px] text-gray-400 font-medium">Match Pool</div>
                  <div className="text-sm font-bold text-white mt-0.5">₹{testSettlementBreakdown.poolAmount.toFixed(2)}</div>
                </div>
                <div className="bg-black/30 p-2.5 rounded-lg border border-white/5">
                  <div className="text-[11px] text-gray-400 font-medium">Original Fee ({testSettlementBreakdown.feePercent}%)</div>
                  <div className="text-sm font-bold text-neon-pink mt-0.5">₹{testSettlementBreakdown.originalPlatformFee.toFixed(2)}</div>
                </div>
                <div className="bg-black/30 p-2.5 rounded-lg border border-white/5">
                  <div className="text-[11px] text-gray-400 font-medium">Winner Takes</div>
                  <div className="text-sm font-bold text-green-400 mt-0.5">₹{testSettlementBreakdown.winnerPrize.toFixed(2)}</div>
                </div>
                <div className="bg-black/30 p-2.5 rounded-lg border border-white/5">
                  <div className="text-[11px] text-gray-400 font-medium">Winner Extra Win</div>
                  <div className="text-sm font-bold text-neon-cyan mt-0.5">₹{testSettlementBreakdown.winnerExtraWinningAmount.toFixed(2)}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-center">
                <div className="bg-black/30 p-2.5 rounded-lg border border-amber-500/20">
                  <div className="text-[11px] text-gray-400 font-medium">
                    Referral Commission ({testSettlementBreakdown.referralEnabled ? `${testSettlementBreakdown.referralCommissionPercent}%` : 'Disabled'})
                  </div>
                  <div className="text-sm font-bold text-amber-300 mt-0.5">
                    - ₹{testSettlementBreakdown.referralCommissionAmount.toFixed(2)}
                  </div>
                </div>
                <div className="bg-emerald-500/10 p-2.5 rounded-lg border border-emerald-500/30">
                  <div className="text-[11px] text-emerald-300 font-semibold">
                    Final Platform Fee After Referral
                  </div>
                  <div className="text-base font-black text-emerald-400 mt-0.5">
                    ₹{testSettlementBreakdown.finalPlatformFee.toFixed(2)}
                  </div>
                </div>
              </div>

              {/* Visual Split Bar */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-semibold text-gray-400">
                  <span className="text-green-400">Winner: ₹{testSettlementBreakdown.winnerPrize.toFixed(2)} ({100 - testCalculation.feePercent}%)</span>
                  <span className="text-emerald-400">Net Platform: ₹{testSettlementBreakdown.finalPlatformFee.toFixed(2)}</span>
                </div>
                <div className="h-2.5 w-full bg-gray-800 rounded-full overflow-hidden flex">
                  <div
                    style={{ width: `${100 - testCalculation.feePercent}%` }}
                    className="bg-gradient-to-r from-emerald-500 to-green-400 h-full transition-all"
                  />
                  <div
                    style={{ width: `${testCalculation.feePercent}%` }}
                    className="bg-gradient-to-r from-neon-pink to-rose-500 h-full transition-all"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sync helper button */}
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-gray-800/80">
          <div className="text-xs text-gray-400 flex items-center gap-1.5">
            <Sparkles size={14} className="text-yellow-400" />
            <span>Apply these exact rules to update all Match Pricing Tiers below instantly:</span>
          </div>
          <button
            type="button"
            onClick={handleAutoRecalculateTiers}
            className="px-4 py-2 bg-neon-purple/20 hover:bg-neon-purple/30 border border-neon-purple/50 text-neon-purple text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw size={13} /> Auto-Recalculate All Match Tiers
          </button>
        </div>
      </section>

      {/* ============================================================== */}
      {/* 2. MATCH PRICING TIERS & SYSTEM TOGGLES */}
      {/* ============================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

        {/* Match Pricing Config */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-4 sm:p-6 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-6 border-b border-gray-800 pb-4">
            <h3 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
              <Coins className="text-yellow-400 shrink-0" /> Match Pricing Tiers
            </h3>
            <span className="text-xs text-gray-500">Live in Quick Play &amp; Dashboard</span>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="space-y-4 min-w-[400px]">
              <div className="grid grid-cols-4 text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 gap-2 px-2">
                <span>Entry Fee</span>
                <span>Winner Pool</span>
                <span>Platform Cut</span>
                <span className="text-right">Action</span>
              </div>
              {pricingTiers.map(tier => (
                <div key={tier.id} className="grid grid-cols-4 gap-2 items-center bg-[#0a0a0f] p-3 rounded-lg border border-gray-800">
                  <div className="flex items-center gap-1">
                    <span className="text-gray-500 text-xs">🪙</span>
                    <input
                      type="number"
                      value={tier.entryFee}
                      onChange={(e) => updateTier(tier.id, 'entryFee', parseInt(e.target.value) || 0)}
                      className="w-full bg-transparent border-b border-gray-700 focus:border-neon-cyan text-white text-sm font-bold focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-gray-500 text-xs">🪙</span>
                    <input
                      type="number"
                      value={tier.pool}
                      onChange={(e) => updateTier(tier.id, 'pool', parseInt(e.target.value) || 0)}
                      className="w-full bg-transparent border-b border-gray-700 focus:border-neon-cyan text-green-400 text-sm font-bold focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-gray-500 text-xs">🪙</span>
                    <input
                      type="number"
                      value={tier.platformFee}
                      onChange={(e) => updateTier(tier.id, 'platformFee', parseInt(e.target.value) || 0)}
                      className="w-full bg-transparent border-b border-gray-700 focus:border-neon-cyan text-neon-pink text-sm font-bold focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      onClick={() => removePricingTier(tier.id)}
                      className="text-gray-600 hover:text-red-500 transition-colors p-1"
                      title="Delete tier"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button
            onClick={addPricingTier}
            className="w-full mt-4 py-2.5 bg-gray-800/80 hover:bg-gray-700 border border-gray-700 text-white rounded-lg text-sm font-bold transition-colors flex items-center justify-center gap-2"
          >
            <Plus size={16} /> Add New Match Tier
          </button>
        </div>

        {/* System Toggles */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
          <h3 className="text-xl font-bold text-white mb-6 border-b border-gray-800 pb-4 flex items-center gap-2">
            <Sliders className="text-gray-400" /> Emergency System Toggles
          </h3>
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between p-4 bg-[#0a0a0f] rounded-lg border border-gray-800">
              <div>
                <p className="text-white font-medium">Platform Freeze / Maintenance Mode</p>
                <p className="text-xs text-gray-500">Disable new matches and login entirely.</p>
              </div>
              <button
                onClick={() => setMaintenance(!maintenance)}
                className={`transition-colors ${maintenance ? 'text-red-500' : 'text-gray-600'}`}
              >
                {maintenance ? <ToggleRight size={32} /> : <ToggleLeft size={32} />}
              </button>
            </div>

            <div className="flex items-center justify-between p-4 bg-[#0a0a0f] rounded-lg border border-gray-800">
              <div>
                <p className="text-white font-medium">Match Freeze</p>
                <p className="text-xs text-gray-500">Prevent creation and joining of new matches.</p>
              </div>
              <button
                onClick={() => setFreezeMatches(!freezeMatches)}
                className={`transition-colors ${freezeMatches ? 'text-orange-500' : 'text-gray-600'}`}
              >
                {freezeMatches ? <ToggleRight size={32} /> : <ToggleLeft size={32} />}
              </button>
            </div>

            <div className="flex items-center justify-between p-4 bg-[#0a0a0f] rounded-lg border border-gray-800">
              <div>
                <p className="text-white font-medium">Payment Freeze</p>
                <p className="text-xs text-gray-500">Stop deposit and withdrawal requests.</p>
              </div>
              <button
                onClick={() => setFreezePayments(!freezePayments)}
                className={`transition-colors ${freezePayments ? 'text-yellow-500' : 'text-gray-600'}`}
              >
                {freezePayments ? <ToggleRight size={32} /> : <ToggleLeft size={32} />}
              </button>
            </div>

            <div className="flex items-center justify-between p-4 bg-[#0a0a0f] rounded-lg border border-gray-800">
              <div>
                <p className="text-white font-medium">Coin Freeze</p>
                <p className="text-xs text-gray-500">Stop all wallet ledger updates.</p>
              </div>
              <button
                onClick={() => setFreezeCoins(!freezeCoins)}
                className={`transition-colors ${freezeCoins ? 'text-neon-pink' : 'text-gray-600'}`}
              >
                {freezeCoins ? <ToggleRight size={32} /> : <ToggleLeft size={32} />}
              </button>
            </div>

            <div className="p-4 bg-[#0a0a0f] rounded-lg border border-neon-purple/30 space-y-2.5">
              <div>
                <p className="text-white font-bold text-sm">
                  7-Min Screenshot Verification Settlement Safety
                </p>
                <p className="text-xs text-gray-400">
                  Policy when only 1 player submits a screenshot before the 7-minute deadline expires.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAutoSettleMode('ADMIN_REVIEW')}
                  className={`p-3 rounded-lg border text-left transition-all ${autoSettleMode === 'ADMIN_REVIEW'
                    ? 'bg-green-500/15 border-green-500/50 text-green-300'
                    : 'bg-[#14141e] border-gray-800 text-gray-400 hover:text-white'
                    }`}
                >
                  <p className="font-bold text-xs">ADMIN_REVIEW (Default Safe)</p>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    Select provisional winner, hold payout until admin approves.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setAutoSettleMode('AUTO_SETTLE')}
                  className={`p-3 rounded-lg border text-left transition-all ${autoSettleMode === 'AUTO_SETTLE'
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                    : 'bg-[#14141e] border-gray-800 text-gray-400 hover:text-white'
                    }`}
                >
                  <p className="font-bold text-xs">AUTO_SETTLE</p>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    Auto-credit sole uploader when deadline expires.
                  </p>
                </button>
              </div>
            </div>

            <div className="p-4 bg-[#0a0a0f] rounded-lg border border-[#229ED9]/30 space-y-2">
              <label className="text-white font-bold text-sm flex items-center gap-2">
                <Send size={15} className="text-[#38bdf8]" /> Admin Telegram Contact Support Link
              </label>
              <input
                type="text"
                value={supportTelegramUrl}
                onChange={(e) => setSupportTelegramUrl(e.target.value)}
                placeholder="https://t.me/your_admin_username or @your_admin_username"
                className="w-full bg-[#14141e] border border-gray-700 text-white px-3 py-2.5 rounded-lg text-sm font-mono focus:outline-none focus:border-[#229ED9]"
              />
              <p className="text-[11px] text-gray-400">
                Shown in Contact Support on the Landing Page, Profile section, and Help &amp; Support page.
              </p>
            </div>
          </div>

          <button
            onClick={handleSaveSettings}
            disabled={isSaving}
            className="w-full mt-6 py-3 bg-neon-purple hover:bg-neon-pink text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Save size={18} /> {isSaving ? "Saving..." : "Save Settings Now"}
          </button>
        </div>
      </div>

      {/* ============================================================== */}
      {/* 3. LANDING PAGE CONTENT SECTION */}
      {/* ============================================================== */}
      <div className="space-y-6">
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl border-t-4 border-t-neon-cyan">
          <h3 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
            <LayoutTemplate className="text-neon-cyan" size={24} /> Landing Page Content (Live)
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-gray-400 mb-2">Hero Headline (HTML Allowed)</label>
                <textarea
                  value={formSettings.heroHeadline}
                  onChange={(e) => setFormSettings({ ...formSettings, heroHeadline: e.target.value })}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-cyan h-24 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-400 mb-2">Hero Subheadline</label>
                <textarea
                  value={formSettings.heroSubhead}
                  onChange={(e) => setFormSettings({ ...formSettings, heroSubhead: e.target.value })}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-cyan h-20 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-400 mb-2">Active Players Text</label>
                <input
                  type="text"
                  value={formSettings.activePlayers}
                  onChange={(e) => setFormSettings({ ...formSettings, activePlayers: e.target.value })}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-cyan text-sm"
                />
              </div>
            </div>

            <div className="space-y-4">
              <label className="block text-sm font-bold text-gray-400 mb-2">Live Winners Ticker</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newTicker}
                  onChange={(e) => setNewTicker(e.target.value)}
                  placeholder="e.g. Rahul won 🪙 1,800"
                  className="flex-1 bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-cyan text-sm"
                  onKeyDown={(e) => e.key === 'Enter' && addTicker()}
                />
                <button onClick={addTicker} className="bg-gray-800 p-3 rounded-lg hover:bg-gray-700 text-white">
                  <Plus size={20} />
                </button>
              </div>

              <div className="bg-[#0a0a0f] border border-gray-800 rounded-lg max-h-[220px] overflow-y-auto">
                {formSettings.winnersTicker.map((ticker, index) => (
                  <div key={index} className="flex justify-between items-center p-3 border-b border-gray-800 last:border-0 group">
                    <span className="text-sm text-gray-300">🎉 {ticker}</span>
                    <button
                      onClick={() => removeTicker(index)}
                      className="text-gray-600 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <button
            onClick={handleSaveLandingSettings}
            className="w-full md:w-auto px-8 py-3 bg-neon-cyan text-black font-bold rounded-lg hover:bg-[#00e6c3] transition-colors flex items-center justify-center gap-2"
          >
            <Save size={18} /> Update Landing Page Now
          </button>
        </div>
      </div>

      {/* ============================================================== */}
      {/* 4. BROADCAST & SPECIFIC-USER ANNOUNCEMENTS SECTION */}
      {/* ============================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl border-t-4 border-t-neon-pink">
          <h3 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <BellRing className="text-neon-pink" size={24} /> New Announcement
          </h3>

          {/* Audience Switcher: Global vs Specific User */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#0a0a0f] border border-gray-800 mb-4">
            <button
              type="button"
              onClick={() => setAnnouncementTargetType("ALL")}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                announcementTargetType === "ALL"
                  ? "bg-neon-pink text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <Users size={14} /> All Users (Global)
            </button>
            <button
              type="button"
              onClick={() => setAnnouncementTargetType("SPECIFIC_USER")}
              className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                announcementTargetType === "SPECIFIC_USER"
                  ? "bg-neon-cyan text-black"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <UserCheck size={14} /> Specific User
            </button>
          </div>

          <form onSubmit={handlePostAnnouncement} className="space-y-4">
            {announcementTargetType === "SPECIFIC_USER" && (
              <div className="space-y-3 p-3.5 rounded-xl bg-[#0a0a0f] border border-gray-800">
                <div>
                  <label className="block text-xs font-bold text-gray-400 mb-1.5">
                    Find &amp; Select Target User
                  </label>
                  <input
                    type="text"
                    value={targetUserSearch}
                    onChange={(e) => setTargetUserSearch(e.target.value)}
                    placeholder="Search user by name, phone, email, or UID..."
                    className="w-full bg-[#14141e] border border-gray-700 text-white px-3 py-2 rounded-lg text-xs focus:outline-none focus:border-neon-cyan mb-2"
                  />
                  <select
                    value={targetUserId}
                    onChange={(e) => setTargetUserId(e.target.value)}
                    required
                    className="w-full bg-[#14141e] border border-gray-700 text-white px-3 py-2 rounded-lg text-xs focus:outline-none focus:border-neon-cyan"
                  >
                    <option value="">-- Choose a user --</option>
                    {adminUsers
                      .filter((u) => {
                        if (!targetUserSearch.trim()) return true;
                        const s = targetUserSearch.toLowerCase();
                        return (
                          (u.displayName || u.fullName || "").toLowerCase().includes(s) ||
                          (u.phoneNumber || u.phone || "").toLowerCase().includes(s) ||
                          (u.email || "").toLowerCase().includes(s) ||
                          (u.id || "").toLowerCase().includes(s)
                        );
                      })
                      .slice(0, 60)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {(u.displayName || u.fullName || "Player")} — {u.phoneNumber || u.phone || u.email || u.id.slice(0, 8)}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 mb-1">
                    Announcement Title
                  </label>
                  <input
                    type="text"
                    value={announcementTitle}
                    onChange={(e) => setAnnouncementTitle(e.target.value)}
                    placeholder="e.g. Account Update / Match Notice"
                    className="w-full bg-[#14141e] border border-gray-700 text-white px-3 py-2 rounded-lg text-xs focus:outline-none focus:border-neon-cyan"
                  />
                </div>
              </div>
            )}

            <textarea
              value={announcement}
              onChange={(e) => setAnnouncement(e.target.value)}
              placeholder={
                announcementTargetType === "SPECIFIC_USER"
                  ? "Type a private announcement for this user..."
                  : "Type a message to broadcast to all users..."
              }
              className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-pink min-h-[100px] resize-none text-sm"
            />
            <button
              type="submit"
              disabled={sendingAnnouncement}
              className={`w-full py-3 font-bold rounded-lg transition-opacity disabled:opacity-50 ${
                announcementTargetType === "SPECIFIC_USER"
                  ? "bg-neon-cyan text-black hover:opacity-90"
                  : "bg-gradient-to-r from-neon-pink to-neon-purple text-white hover:opacity-90"
              }`}
            >
              {sendingAnnouncement
                ? "Sending..."
                : announcementTargetType === "SPECIFIC_USER"
                ? "Send to Specific User"
                : "Broadcast to All Users"}
            </button>
          </form>
        </div>

        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-lg font-bold text-gray-300">Active Announcements</h3>
            <div className="flex gap-1 bg-[#0a0a0f] p-1 rounded-lg border border-gray-800 text-xs">
              <button
                type="button"
                onClick={() => setAnnouncementListTab("GLOBAL")}
                className={`px-2.5 py-1 rounded font-semibold ${
                  announcementListTab === "GLOBAL"
                    ? "bg-neon-pink/20 text-neon-pink"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Global ({announcements.length})
              </button>
              <button
                type="button"
                onClick={() => setAnnouncementListTab("USER")}
                className={`px-2.5 py-1 rounded font-semibold ${
                  announcementListTab === "USER"
                    ? "bg-neon-cyan/20 text-neon-cyan"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                User-Specific ({userAnnouncements.length})
              </button>
            </div>
          </div>

          <div className="space-y-3 max-h-[300px] overflow-y-auto">
            {announcementListTab === "GLOBAL" ? (
              announcements.length === 0 ? (
                <p className="text-sm text-gray-500 py-6 text-center">No active global broadcasts.</p>
              ) : (
                announcements.map(a => (
                  <div key={a.id} className="p-4 bg-[#0a0a0f] border border-gray-800 rounded-lg flex justify-between items-start group gap-3">
                    <div className="min-w-0">
                      <p className="text-white text-sm break-words">{a.text}</p>
                      <p className="text-xs text-gray-500 mt-2">{a.date}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteAnnouncement(a.id)}
                      className="text-gray-500 hover:text-red-500 transition-all shrink-0"
                      title="Delete global announcement"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))
              )
            ) : userAnnouncements.length === 0 ? (
              <p className="text-sm text-gray-500 py-6 text-center">No user-specific announcements sent yet.</p>
            ) : (
              userAnnouncements.map((ua) => (
                <div key={ua.id} className="p-4 bg-[#0a0a0f] border border-gray-800 rounded-lg flex justify-between items-start gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-neon-cyan">{ua.userName}</span>
                      {ua.userPhone && (
                        <span className="text-[11px] font-mono text-gray-500">{ua.userPhone}</span>
                      )}
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${ua.read ? "bg-gray-800 text-gray-400" : "bg-yellow-500/15 text-yellow-300"}`}>
                        {ua.read ? "Read" : "Unread"}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-white">{ua.title}</p>
                    <p className="text-xs text-gray-300 break-words">{ua.message}</p>
                    <p className="text-[11px] text-gray-500">
                      {ua.createdAt ? new Date(ua.createdAt).toLocaleString() : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteUserAnnouncement(ua.id)}
                    className="text-gray-500 hover:text-red-500 transition-all shrink-0"
                    title="Delete user announcement"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
