"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { useSettings } from "@/providers/SettingsProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import { calculateMatchFee } from "@/lib/utils/fee";
import {
  GAME_MODES,
  GameMode,
  MAX_GAME_AMOUNT,
  MAX_GAME_AMOUNT_DIGITS,
  normalizeGameMode,
  sanitizeGameAmountInput,
  validateGameEntryAmount,
} from "@/lib/matches/constants";
import { Loader2, PlusCircle, AlertCircle, X, Flame } from "lucide-react";
import toast from "react-hot-toast";

interface CreateGameSectionProps {
  gameMode?: GameMode;
  matchPrices?: any[];
  initialFee?: number | null;
  onCreated?: () => void;
  onCancel?: () => void;
}

export default function CreateGameSection({
  gameMode: propGameMode,
  matchPrices,
  initialFee,
  onCreated,
  onCancel,
}: CreateGameSectionProps) {
  const { user, profile } = useAuth();
  const { platformSettings } = useSettings();
  const { gameMode: contextGameMode } = useGameMode();
  const activeMode = normalizeGameMode(propGameMode ?? contextGameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;

  const tiers =
    matchPrices && matchPrices.length > 0
      ? matchPrices
      : platformSettings.matchPricing || [];
  const initialSanitized =
    initialFee && initialFee >= 10 ? Math.min(initialFee, MAX_GAME_AMOUNT) : tiers[0]?.entryFee || 500;
  const [selectedFee, setSelectedFee] = useState<number>(initialSanitized);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (initialFee && initialFee >= 10) {
      setSelectedFee(Math.min(initialFee, MAX_GAME_AMOUNT));
    }
  }, [initialFee]);

  const feeDetails = calculateMatchFee(selectedFee, 2, platformSettings?.feeConfig);

  const handleCreateGame = async () => {
    if (!profile) return;
    const feeCheck = validateGameEntryAmount(selectedFee);
    if (!feeCheck.valid) {
      toast.error(feeCheck.error || "Please enter a valid entry amount (10 – 9,999,999 coins).");
      return;
    }

    const userBal = Number(profile.balance || 0);
    if (userBal < 0) {
      toast.error(`Outstanding penalty debt of ${Math.abs(userBal)} coins. Clear your negative balance before creating a match.`);
      return;
    }
    if (userBal < selectedFee) {
      toast.error(`Insufficient balance. You need ${selectedFee} coins.`);
      return;
    }

    try {
      setIsCreating(true);
      const token = await user?.getIdToken();

      const res = await fetch("/api/public-games/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          entryFee: selectedFee,
          gameMode: activeMode,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to create game");
      }

      toast.success(
        isOneKill
          ? "🔥 1 Kill game published! You'll enter the room code after an opponent joins."
          : "🎮 Game published! You'll enter the Ludo King room code after an opponent joins.",
        {
          duration: 5000,
          icon: isOneKill ? "🔥" : "✨",
        }
      );
      onCreated?.();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div
      className={`glass-card p-3.5 sm:p-5 border rounded-xl relative overflow-hidden ${isOneKill
        ? "border-[#49305F] bg-[#140E1D] shadow-[0_0_24px_rgba(183,108,255,0.14)]"
        : "border-neon-purple/50 shadow-[0_0_15px_rgba(139,92,246,0.12)]"
        }`}
    >
      <div className="flex items-center justify-between gap-2 mb-3 sm:mb-4">
        <h3 className="text-base sm:text-lg font-bold flex items-center gap-2 text-white">
          {isOneKill ? (
            <Flame className="text-[#B76CFF] shrink-0" size={19} />
          ) : (
            <PlusCircle className="text-neon-purple shrink-0" size={19} />
          )}
          {isOneKill ? "Create 1 Kill Game" : "Create Your Game"}
        </h3>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close Create Your Game"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 active:scale-95 text-gray-400 hover:text-white transition-all"
          >
            <X size={18} />
          </button>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleCreateGame();
        }}
        noValidate
        className="space-y-4"
      >
        <div>
          <label className="text-xs sm:text-sm text-gray-400 font-medium mb-2 block">
            Quick Select Amount
          </label>
          <div className="grid grid-cols-3 sm:flex sm:flex-wrap gap-2 mb-4">
            {tiers.map((price) => (
              <button
                type="button"
                key={price.id}
                onClick={() => setSelectedFee(price.entryFee)}
                className={`px-3 sm:px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm border transition-all active:scale-95 min-h-[44px] flex items-center justify-center ${selectedFee === price.entryFee
                  ? isOneKill
                    ? "bg-[#B76CFF] text-white border-[#E0B3FF] shadow-[0_0_14px_rgba(183,108,255,0.4)]"
                    : "bg-neon-purple text-white border-neon-purple shadow-[0_0_10px_rgba(139,92,246,0.5)]"
                  : isOneKill
                    ? "bg-[#191124] text-[#A7A0B2] border-[#49305F] hover:border-[#B76CFF] hover:text-white"
                    : "bg-[#14141e] text-gray-300 border-gray-700 hover:border-gray-500"
                  }`}
              >
                🪙 {price.entryFee}
              </button>
            ))}
          </div>

          <label
            htmlFor="create-game-custom-fee"
            className="text-xs sm:text-sm text-gray-400 font-medium mb-1.5 block"
          >
            Or Enter Custom Amount (Coins)
          </label>
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-base pointer-events-none">
              🪙
            </span>
            <input
              id="create-game-custom-fee"
              name="entryFee"
              type="text"
              inputMode="numeric"
              pattern="\d{1,7}"
              maxLength={MAX_GAME_AMOUNT_DIGITS}
              enterKeyHint="next"
              value={selectedFee || ""}
              onChange={(e) => {
                const digits = sanitizeGameAmountInput(e.target.value);
                setSelectedFee(digits ? Number(digits) : 0);
              }}
              className={`w-full appearance-none border text-white pl-10 pr-14 py-3 min-h-[48px] rounded-xl focus:outline-none text-base sm:text-lg font-bold ${isOneKill
                ? "bg-[#191124] border-[#49305F] focus:border-[#B76CFF] focus:ring-1 focus:ring-[#B76CFF]"
                : "bg-[#14141e] border-gray-700 focus:border-neon-purple focus:ring-1 focus:ring-neon-purple"
                }`}
              placeholder="e.g. 120"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[11px] font-mono text-gray-500">
              {selectedFee ? String(selectedFee).length : 0}/{MAX_GAME_AMOUNT_DIGITS}
            </span>
          </div>
        </div>

        <div
          className={`border rounded-lg p-3 sm:p-4 space-y-1.5 sm:space-y-2 ${isOneKill ? "bg-[#191124] border-[#49305F]" : "bg-black/30 border-white/5"
            }`}
        >
          <div className="flex justify-between text-xs sm:text-sm">
            <span className="text-gray-400">
              Platform Fee ({feeDetails.feePercent}%)
              <span className="text-[11px] text-gray-500 ml-1">({feeDetails.feePerPlayer}/player)</span>
            </span>
            <span className="font-semibold text-gray-300">🪙 {feeDetails.totalPlatformFee}</span>
          </div>
          <div className="flex justify-between text-xs sm:text-sm">
            <span className="text-gray-400">Total Match Stack</span>
            <span className="font-semibold text-gray-300">🪙 {feeDetails.totalStack}</span>
          </div>
          <div className="w-full h-px bg-gray-800/50 my-1"></div>
          <div className="flex justify-between text-base sm:text-lg">
            <span className="text-gray-300 font-medium">Potential Prize</span>
            <span
              className={`font-bold ${isOneKill
                ? "text-[#E0B3FF] drop-shadow-[0_0_6px_rgba(183,108,255,0.45)]"
                : "text-neon-cyan drop-shadow-[0_0_5px_rgba(0,245,212,0.5)]"
                }`}
            >
              🪙 {feeDetails.winnerPrize}
            </span>
          </div>
        </div>

        <button
          type="submit"
          disabled={isCreating}
          className={`w-full bg-gradient-to-r hover:opacity-90 text-white font-bold py-3.5 min-h-[48px] rounded-xl flex items-center justify-center gap-2 transition-all active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed text-sm sm:text-base ${isOneKill
            ? "from-[#7E22CE] to-[#C026D3] shadow-[0_0_18px_rgba(183,108,255,0.32)]"
            : "from-neon-purple to-neon-pink shadow-[0_0_15px_rgba(139,92,246,0.3)]"
            }`}
        >
          {isCreating ? (
            <Loader2 className="animate-spin" size={20} />
          ) : isOneKill ? (
            "PUBLISH 1 KILL GAME"
          ) : (
            "PUBLISH PUBLIC GAME"
          )}
        </button>
      </form>

      <div className="mt-3 flex items-start gap-2 text-xs text-gray-500">
        <AlertCircle size={14} className="shrink-0 mt-0.5" />
        <p>
          You will confirm the mode warning and enter your Ludo King room code after an opponent joins your game. You can cancel anytime while waiting for a full refund.
        </p>
      </div>
    </div>
  );
}
