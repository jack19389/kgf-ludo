"use client";

import { motion } from "framer-motion";
import { Flame, Gamepad2, X } from "lucide-react";
import { GAME_MODES, GameMode, normalizeGameMode } from "@/lib/matches/constants";
import QuickPlaySection from "./QuickPlaySection";
import PublicGamesLobby from "./PublicGamesLobby";
import MyGamesSection from "./MyGamesSection";
import LiveBattleSystem from "./LiveBattleSystem";

interface LudoClassicSectionProps {
  gameMode?: GameMode;
  matchPrices: any[];
  onClose: () => void;
}

export default function LudoClassicSection({
  gameMode = GAME_MODES.CLASSIC,
  matchPrices,
  onClose,
}: LudoClassicSectionProps) {
  const activeMode = normalizeGameMode(gameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;

  return (
    <motion.section
      aria-label={isOneKill ? "1 Goti / 1 Kill Ludo Mode Hub" : "Ludo Classic Mode Hub"}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.2 }}
      className={`glass-card border-2 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 space-y-5 sm:space-y-8 transition-colors duration-300 ${isOneKill
        ? "ludo-1kill-theme ludo-one-kill-theme border-[#49305F] bg-[#140E1D] shadow-[0_0_28px_rgba(183,108,255,0.14)]"
        : "ludo-classic-theme border-neon-cyan/35 bg-[#12121b]/95 shadow-[0_0_30px_rgba(0,245,212,0.08)]"
        }`}
    >
      {/* Header */}
      <div
        className={`flex items-center justify-between gap-2.5 sm:gap-3 border-b pb-3.5 sm:pb-4 ${isOneKill ? "border-[#49305F]" : "border-gray-800/80"
          }`}
      >
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center shrink-0 ${isOneKill
              ? "bg-[#191124] border-[#49305F] text-[#B76CFF]"
              : "bg-neon-cyan/15 border-neon-cyan/40 text-neon-cyan"
              }`}
          >
            {isOneKill ? <Flame size={19} /> : <Gamepad2 size={19} />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base sm:text-xl font-extrabold text-white tracking-tight">
                {isOneKill ? "1 Goti / 1 Kill Ludo" : "Ludo Classic"}
              </h3>
              {isOneKill && (
                <span className="px-2 py-0.5 rounded-full bg-[#191124] border border-[#B76CFF]/60 text-[10px] font-extrabold text-[#E0B3FF] uppercase tracking-wider">
                  1 Kill Mode
                </span>
              )}
            </div>
            <p className={`text-[11px] sm:text-xs leading-snug ${isOneKill ? "text-[#A7A0B2]" : "text-gray-400"}`}>
              Quick Play, My Games, Open Battles &amp; Running Battles
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${isOneKill ? "1 Kill Ludo" : "Ludo Classic"} section`}
          className={`px-3 py-2 min-h-[40px] rounded-xl active:scale-95 border text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 ${isOneKill
            ? "bg-[#191124] hover:border-[#B76CFF] text-[#E0B3FF] hover:text-white border-[#49305F]"
            : "bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border-white/10"
            }`}
        >
          <X size={15} /> Close
        </button>
      </div>

      {/* 1. Quick Play */}
      <QuickPlaySection matchPrices={matchPrices} gameMode={activeMode} />

      {/* 2. My Active Games */}
      <MyGamesSection gameMode={activeMode} />

      {/* 3. Live Public Games (with inline Create Your Game) */}
      <PublicGamesLobby matchPrices={matchPrices} gameMode={activeMode} />

      {/* 4. Live Battle Listing System (Open Battles + Max-10 Running Battles inside active mode) */}
      <LiveBattleSystem gameMode={activeMode} />
    </motion.section>
  );
}
