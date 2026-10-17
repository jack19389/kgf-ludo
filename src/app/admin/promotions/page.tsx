"use client";

import { useState } from "react";
import { Gift, Users, Tag, Plus, Search, CheckCircle } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminPromotionsPage() {
  const [promoCode, setPromoCode] = useState("");
  const [rewardAmount, setRewardAmount] = useState("");
  
  const mockReferrals = [
    { id: "U_1001", totalReferred: 14, totalEarned: 1400 },
    { id: "U_2005", totalReferred: 8, totalEarned: 800 },
    { id: "U_9002", totalReferred: 3, totalEarned: 300 },
  ];

  const handleCreatePromo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoCode || !rewardAmount) return;
    toast.success(`Created promo code ${promoCode} for 🪙${rewardAmount} (Mocked)`);
    setPromoCode("");
    setRewardAmount("");
  };

  return (
    <div className="p-8 animate-in fade-in duration-500 max-w-6xl mx-auto">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <Gift className="text-neon-purple" size={32} /> 
          Promotions & Marketing
        </h2>
        <p className="text-gray-400 mt-1">Manage bonus coins, referral tracking, and promo codes.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        
        {/* Promo Codes */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
          <h3 className="text-xl font-bold text-white mb-6 border-b border-gray-800 pb-4 flex items-center gap-2">
            <Tag className="text-neon-pink" /> Generate Promo Code
          </h3>
          
          <form onSubmit={handleCreatePromo} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase">Code</label>
                <input 
                  type="text" 
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="WELCOME500"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-3 rounded-lg focus:outline-none focus:border-neon-purple font-mono mt-1"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase">Bonus Coins 🪙</label>
                <input 
                  type="number" 
                  value={rewardAmount}
                  onChange={(e) => setRewardAmount(e.target.value)}
                  placeholder="500"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-3 rounded-lg focus:outline-none focus:border-neon-purple font-mono mt-1"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase">Usage Limit</label>
              <input 
                type="number" 
                placeholder="1000"
                className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-3 rounded-lg focus:outline-none focus:border-neon-purple font-mono mt-1"
              />
            </div>
            
            <button type="submit" className="w-full py-3 bg-neon-purple hover:bg-neon-pink text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 mt-4">
              <Plus size={18} /> Create Promo Code
            </button>
          </form>

          <div className="mt-8">
            <h4 className="text-sm font-bold text-gray-400 mb-4">Active Promo Codes</h4>
            <div className="space-y-3">
              <div className="bg-[#0a0a0f] p-3 rounded-lg border border-gray-800 flex justify-between items-center">
                <div>
                  <p className="font-mono font-bold text-neon-pink">LUDOXLAUNCH</p>
                  <p className="text-xs text-gray-500">Reward: 🪙 100 | Uses: 450/1000</p>
                </div>
                <span className="text-green-400 text-xs font-bold flex items-center gap-1"><CheckCircle size={14}/> Active</span>
              </div>
            </div>
          </div>
        </div>

        {/* Top Referrers */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl">
          <div className="flex justify-between items-center mb-6 border-b border-gray-800 pb-4">
            <h3 className="text-xl font-bold text-white flex items-center gap-2">
              <Users className="text-blue-400" /> Top Referrers
            </h3>
            <div className="bg-[#0a0a0f] text-gray-400 text-xs px-3 py-1 rounded-full border border-gray-800">
              Reward Config: 🪙 100 per invite
            </div>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-3 text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
              <span>User ID</span>
              <span className="text-center">Total Referred</span>
              <span className="text-right">Coins Earned</span>
            </div>
            
            {mockReferrals.map((user, idx) => (
              <div key={user.id} className="grid grid-cols-3 items-center bg-[#0a0a0f] p-3 rounded-lg border border-gray-800">
                <div className="font-mono text-neon-purple font-bold">
                  {idx === 0 && '👑 '}
                  {user.id}
                </div>
                <div className="text-center text-gray-300 font-bold">
                  {user.totalReferred}
                </div>
                <div className="text-right text-green-400 font-bold">
                  🪙 {user.totalEarned}
                </div>
              </div>
            ))}
          </div>

          <button className="w-full mt-6 py-2 border border-gray-800 hover:bg-gray-800 text-white rounded-lg text-sm font-bold transition-colors">
            View All Referrals
          </button>
        </div>

      </div>
    </div>
  );
}
