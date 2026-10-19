"use client";

import { useState } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { useSettings } from "@/providers/SettingsProvider";
import { calculateMatchFee } from "@/lib/utils/fee";
import { Loader2, PlusCircle, AlertCircle } from "lucide-react";
import toast from "react-hot-toast";

interface CreateGameSectionProps {
  matchPrices: any[];
}

export default function CreateGameSection({ matchPrices }: CreateGameSectionProps) {
  const { user, profile } = useAuth();
  const { platformSettings } = useSettings();
  const [selectedFee, setSelectedFee] = useState<number>(matchPrices[0]?.entryFee || 500);
  const [isCreating, setIsCreating] = useState(false);

  const feeDetails = calculateMatchFee(selectedFee, 2, platformSettings?.feeConfig);

  const handleCreateGame = async () => {
    if (!profile) return;
    if (profile.balance < selectedFee) {
      toast.error(`Insufficient balance. You need ${selectedFee} coins.`);
      return;
    }

    try {
      setIsCreating(true);
      const token = await user?.getIdToken();
      
      const res = await fetch('/api/public-games/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ entryFee: selectedFee })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to create game');
      }

      toast.success("🎮 Game created! Waiting in Public Lobby. You'll be automatically redirected to Active Matches as soon as someone joins.", {
        duration: 5000,
        icon: '✨'
      });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="glass-card p-6 border border-neon-purple/50 shadow-[0_0_15px_rgba(139,92,246,0.1)] rounded-xl relative overflow-hidden">
      <h3 className="text-xl font-bold mb-4 flex items-center gap-2 text-white">
        <PlusCircle className="text-neon-purple" /> Create Your Game
      </h3>

      <div className="mb-4">
        <label className="text-sm text-gray-400 font-medium mb-2 block">Quick Select Amount</label>
        <div className="flex flex-wrap gap-2 mb-4">
          {matchPrices.map((price) => (
            <button
              key={price.id}
              onClick={() => setSelectedFee(price.entryFee)}
              className={`px-4 py-2 rounded-lg font-bold border transition-colors ${
                selectedFee === price.entryFee 
                  ? 'bg-neon-purple text-white border-neon-purple shadow-[0_0_10px_rgba(139,92,246,0.5)]' 
                  : 'bg-[#14141e] text-gray-400 border-gray-700 hover:border-gray-500'
              }`}
            >
              🪙 {price.entryFee}
            </button>
          ))}
        </div>

        <label className="text-sm text-gray-400 font-medium mb-2 block">Or Enter Custom Amount (Coins)</label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400">🪙</span>
          <input
            type="number"
            min="10"
            step="10"
            value={selectedFee || ""}
            onChange={(e) => setSelectedFee(Number(e.target.value))}
            className="w-full bg-[#14141e] border border-gray-700 text-white pl-10 pr-4 py-3 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple text-lg font-bold"
            placeholder="e.g. 120"
          />
        </div>
      </div>

      <div className="bg-black/30 border border-white/5 rounded-lg p-4 mb-4 space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-gray-400">Your Platform Fee ({feeDetails.feePercent}%)</span>
          <span className="font-semibold text-gray-300">🪙 {feeDetails.feePerPlayer}</span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-gray-400">Total Match Stack</span>
          <span className="font-semibold text-gray-300">🪙 {feeDetails.totalStack}</span>
        </div>
        <div className="w-full h-px bg-gray-800/50 my-1"></div>
        <div className="flex justify-between text-lg">
          <span className="text-gray-300 font-medium">Potential Prize</span>
          <span className="font-bold text-neon-cyan drop-shadow-[0_0_5px_rgba(0,245,212,0.5)]">🪙 {feeDetails.winnerPrize}</span>
        </div>
      </div>

      <button 
        onClick={handleCreateGame}
        disabled={isCreating}
        className="w-full bg-gradient-to-r from-neon-purple to-neon-pink hover:opacity-90 text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 transition-opacity disabled:opacity-50"
      >
        {isCreating ? <Loader2 className="animate-spin" size={20} /> : "CREATE PUBLIC GAME"}
      </button>

      <div className="mt-3 flex items-start gap-2 text-xs text-gray-500">
        <AlertCircle size={14} className="shrink-0 mt-0.5" />
        <p>Coins are NOT deducted until another player joins. You can cancel anytime while waiting.</p>
      </div>
    </div>
  );
}
