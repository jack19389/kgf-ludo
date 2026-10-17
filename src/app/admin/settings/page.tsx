"use client";

import { useState, useEffect } from "react";
import { Settings, Save, BellRing, ToggleLeft, ToggleRight, Trash2, Coins, LayoutTemplate, Plus } from "lucide-react";
import toast from "react-hot-toast";
import { useSettings, LandingPageSettings, PlatformSettings, MatchPricingTier } from "@/providers/SettingsProvider";

export default function AdminSettingsPage() {
  const { landingSettings, updateLandingSettings, platformSettings, updatePlatformSettings } = useSettings();
  
  const [maintenance, setMaintenance] = useState(platformSettings.maintenanceMode || false);
  const [freezeMatches, setFreezeMatches] = useState(platformSettings.emergencyFreezes?.matches || false);
  const [freezePayments, setFreezePayments] = useState(platformSettings.emergencyFreezes?.payments || false);
  const [freezeCoins, setFreezeCoins] = useState(platformSettings.emergencyFreezes?.coins || false);
  const [announcement, setAnnouncement] = useState("");
  
  // Local state for Landing Page edits
  const [formSettings, setFormSettings] = useState<LandingPageSettings>(landingSettings);
  const [newTicker, setNewTicker] = useState("");

  // Local state for Match Pricing
  const [pricingTiers, setPricingTiers] = useState<MatchPricingTier[]>(platformSettings.matchPricing);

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
  }, [platformSettings]);

  const [announcements, setAnnouncements] = useState<{ id: number, text: string, date: string }[]>(
    platformSettings.announcements || []
  );

  useEffect(() => {
    if (platformSettings.announcements) {
      setAnnouncements(platformSettings.announcements);
    }
  }, [platformSettings]);

  const handleSaveSettings = async () => {
    await updatePlatformSettings({
      ...platformSettings,
      matchPricing: pricingTiers,
      maintenanceMode: maintenance,
      emergencyFreezes: {
        platform: maintenance,
        matches: freezeMatches,
        payments: freezePayments,
        coins: freezeCoins
      }
    });
  };

  const handlePostAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announcement) return;
    
    const newAnnouncements = [{
      id: Date.now(),
      text: announcement,
      date: "Just now"
    }, ...announcements];
    
    await updatePlatformSettings({
      ...platformSettings,
      announcements: newAnnouncements
    });
    
    setAnnouncement("");
    toast.success("Announcement posted to all users!");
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
    const newTier: MatchPricingTier = {
      id: `tier-${Date.now()}`,
      entryFee: 0,
      pool: 0,
      platformFee: 0
    };
    setPricingTiers([...pricingTiers, newTier]);
  };

  const removePricingTier = (id: string) => {
    setPricingTiers(pricingTiers.filter(t => t.id !== id));
  };

  const updateTier = (id: string, field: keyof MatchPricingTier, value: number) => {
    setPricingTiers(pricingTiers.map(t => {
      if (t.id === id) {
        return { ...t, [field]: value };
      }
      return t;
    }));
  };

  return (
    <div className="p-8 animate-in fade-in duration-500 max-w-5xl mx-auto">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <Settings className="text-neon-purple" size={32} /> 
          Platform Settings
        </h2>
        <p className="text-gray-400 mt-1">Configure global variables, match pricing, and announcements.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        
        <div className="space-y-6">
          {/* Match Pricing Config */}
          <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-6 border-b border-gray-800 pb-4 flex items-center gap-2">
              <Coins className="text-yellow-400" /> Match Pricing Tiers
            </h3>
            
            <div className="space-y-4">
              <div className="grid grid-cols-4 text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 gap-2 px-2">
                <span>Entry Fee</span>
                <span>Prize Pool</span>
                <span>Platform Cut</span>
                <span></span>
              </div>
              {pricingTiers.map(tier => (
                <div key={tier.id} className="grid grid-cols-4 gap-2 items-center bg-[#0a0a0f] p-2 rounded-lg border border-gray-800">
                  <div className="flex items-center gap-1">
                    <span className="text-gray-500">🪙</span>
                    <input 
                      type="number"
                      value={tier.entryFee}
                      onChange={(e) => updateTier(tier.id, 'entryFee', parseInt(e.target.value) || 0)}
                      className="w-full bg-transparent border-b border-gray-700 focus:border-neon-cyan text-white focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-gray-500">🪙</span>
                    <input 
                      type="number"
                      value={tier.pool}
                      onChange={(e) => updateTier(tier.id, 'pool', parseInt(e.target.value) || 0)}
                      className="w-full bg-transparent border-b border-gray-700 focus:border-neon-cyan text-green-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-gray-500">🪙</span>
                    <input 
                      type="number"
                      value={tier.platformFee}
                      onChange={(e) => updateTier(tier.id, 'platformFee', parseInt(e.target.value) || 0)}
                      className="w-full bg-transparent border-b border-gray-700 focus:border-neon-cyan text-neon-pink focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button 
                      onClick={() => removePricingTier(tier.id)}
                      className="text-gray-600 hover:text-red-500 transition-colors p-1"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            
            <button 
              onClick={addPricingTier}
              className="w-full mt-4 py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-lg text-sm font-bold transition-colors"
            >
              + Add New Tier
            </button>
          </div>

          {/* System Toggles */}
          <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-white mb-6 border-b border-gray-800 pb-4 flex items-center gap-2">
              <Settings className="text-gray-400" /> System Toggles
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
            </div>
            <button 
              onClick={handleSaveSettings}
              className="w-full mt-6 py-3 bg-neon-purple hover:bg-neon-pink text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <Save size={18} /> Save Settings
            </button>
          </div>
        </div>

        {/* Landing Page Settings Section */}
        <div className="space-y-6 lg:col-span-2">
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
                    onChange={(e) => setFormSettings({...formSettings, heroHeadline: e.target.value})}
                    className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-cyan h-24 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-400 mb-2">Hero Subheadline</label>
                  <textarea 
                    value={formSettings.heroSubhead}
                    onChange={(e) => setFormSettings({...formSettings, heroSubhead: e.target.value})}
                    className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-cyan h-20 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-400 mb-2">Active Players Text</label>
                  <input 
                    type="text"
                    value={formSettings.activePlayers}
                    onChange={(e) => setFormSettings({...formSettings, activePlayers: e.target.value})}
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
                  <button onClick={addTicker} className="bg-gray-800 p-3 rounded-lg hover:bg-gray-700">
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

        {/* Announcements Section */}
        <div className="space-y-6">
          <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl border-t-4 border-t-neon-pink">
            <h3 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
              <BellRing className="text-neon-pink" size={24} /> New Announcement
            </h3>
            
            <form onSubmit={handlePostAnnouncement} className="space-y-4">
              <textarea 
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                placeholder="Type a message to broadcast to all users..."
                className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-pink min-h-[100px] resize-none"
              />
              <button 
                type="submit"
                className="w-full py-3 bg-gradient-to-r from-neon-pink to-neon-purple text-white font-bold rounded-lg hover:opacity-90 transition-opacity"
              >
                Broadcast Now
              </button>
            </form>
          </div>

          <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-gray-300 mb-4">Active Announcements</h3>
            <div className="space-y-4">
              {announcements.map(a => (
                <div key={a.id} className="p-4 bg-[#0a0a0f] border border-gray-800 rounded-lg flex justify-between items-start group">
                  <div>
                    <p className="text-white text-sm">{a.text}</p>
                    <p className="text-xs text-gray-500 mt-2">{a.date}</p>
                  </div>
                  <button 
                    onClick={() => deleteAnnouncement(a.id)}
                    className="text-gray-600 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
