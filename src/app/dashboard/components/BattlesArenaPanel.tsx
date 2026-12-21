"use client";

import { useCallback, useEffect, useState } from "react";
import { Flame, Loader2 } from "lucide-react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/providers/AuthProvider";
import {
  GAME_MODES,
  GameMode,
  OPEN_PUBLIC_GAME_STATUSES,
  normalizeGameMode,
} from "@/lib/matches/constants";
import { MAX_RUNNING_BATTLES, RunningBattleSummary } from "@/lib/matches/runningBattles";

function CoinStackIcon({
  className = "w-4 h-4",
  isOneKill = false,
}: {
  className?: string;
  isOneKill?: boolean;
}) {
  const stroke = isOneKill ? "#B76CFF" : "#00F5D4";
  const fillTop = isOneKill ? "#E0B3FF" : "#5EEAD4";
  const fillMid = isOneKill ? "#C084FC" : "#2DD4BF";
  const fillBot = isOneKill ? "#9333EA" : "#0D9488";
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <ellipse cx="12" cy="7" rx="7" ry="3" fill={fillTop} stroke={stroke} strokeWidth="1.5" />
      <path d="M5 7v4c0 1.66 3.13 3 7 3s7-1.34 7-3V7" fill={fillMid} stroke={stroke} strokeWidth="1.5" />
      <path d="M5 11v4c0 1.66 3.13 3 7 3s7-1.34 7-3v-4" fill={fillBot} stroke={stroke} strokeWidth="1.5" />
    </svg>
  );
}

function PrizeTrophyIcon({
  className = "w-4 h-4",
  isOneKill = false,
}: {
  className?: string;
  isOneKill?: boolean;
}) {
  const stroke = isOneKill ? "#E0B3FF" : "#00F5D4";
  const fill = isOneKill ? "#B76CFF" : "#14B8A6";
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M7 4h10v5a5 5 0 0 1-10 0V4Z"
        fill={fill}
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M7 6H4.5A1.5 1.5 0 0 0 3 7.5v1A2.5 2.5 0 0 0 5.5 11H7M17 6h2.5A1.5 1.5 0 0 1 21 7.5v1a2.5 2.5 0 0 1-2.5 2.5H17"
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path d="M12 14v4M8.5 20h7" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function PlayerAvatar({
  name,
  avatarUrl,
  isOneKill = false,
}: {
  name: string;
  avatarUrl?: string | null;
  isOneKill?: boolean;
}) {
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`w-7 h-7 rounded-full object-cover border shrink-0 ${
          isOneKill ? "border-[#49305F] bg-[#191124]" : "border-white/15 bg-[#0f0f13]"
        }`}
      />
    );
  }
  const initial = (name?.trim()?.charAt(0) || "P").toUpperCase();
  return (
    <span
      className={`w-7 h-7 rounded-full border text-xs font-bold flex items-center justify-center shrink-0 ${
        isOneKill
          ? "border-[#49305F] bg-[#191124] text-[#E0B3FF]"
          : "border-white/15 bg-[#1b1b29] text-neon-cyan"
      }`}
    >
      {initial}
    </span>
  );
}

export default function BattlesArenaPanel({ gameMode }: { gameMode: GameMode }) {
  const { user } = useAuth();
  const activeMode = normalizeGameMode(gameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;

  const [runningBattles, setRunningBattles] = useState<RunningBattleSummary[]>([]);
  const [runningLoaded, setRunningLoaded] = useState(false);

  const fetchRunningBattles = useCallback(async () => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/battles/running?gameMode=${encodeURIComponent(activeMode)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.battles)) {
        setRunningBattles(data.battles.slice(0, MAX_RUNNING_BATTLES));
      }
    } catch {
      // Transient fetch issue
    } finally {
      setRunningLoaded(true);
    }
  }, [user, activeMode]);

  useEffect(() => {
    if (!user) return;
    setRunningLoaded(false);
    void fetchRunningBattles();

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void fetchRunningBattles();
      }, 300);
    };

    let unsubPublic: (() => void) | undefined;
    let unsubLive: (() => void) | undefined;
    if (db) {
      unsubPublic = onSnapshot(
        query(collection(db, "publicGames"), where("status", "in", OPEN_PUBLIC_GAME_STATUSES)),
        () => scheduleRefresh(),
        () => {}
      );
      unsubLive = onSnapshot(
        collection(db, "liveMatches"),
        () => scheduleRefresh(),
        () => {}
      );
    }

    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void fetchRunningBattles();
      }
    }, 6000);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (unsubPublic) unsubPublic();
      if (unsubLive) unsubLive();
      clearInterval(interval);
    };
  }, [user, fetchRunningBattles]);

  const theme = isOneKill
    ? {
        cardBg: "bg-[#140E1D] border-[#49305F] shadow-[0_0_20px_rgba(183,108,255,0.12)]",
        emptyCardBg: "bg-[#140E1D]/70 border-[#49305F]",
        divider: "border-[#49305F]/60",
        prizeText: "text-[#E0B3FF]",
        vsBadge: "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white",
        mutedText: "text-[#A7A0B2]",
      }
    : {
        cardBg: "bg-[#14141e] border-white/10 shadow-[0_4px_20px_rgba(0,0,0,0.35)]",
        emptyCardBg: "bg-[#14141e]/70 border-white/15",
        divider: "border-white/10",
        prizeText: "text-neon-cyan",
        vsBadge: "bg-gradient-to-r from-neon-purple to-neon-pink text-white",
        mutedText: "text-gray-400",
      };

  return (
    <section aria-label="Running Battles" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
          <Flame size={18} className={isOneKill ? "text-[#B76CFF] shrink-0" : "text-neon-pink shrink-0"} />
          <span>Running Battles</span>
        </h3>
        {isOneKill && (
          <span className="px-2.5 py-0.5 rounded-full bg-[#191124] border border-[#B76CFF]/50 text-[#E0B3FF] text-[10px] font-bold uppercase">
            1 Kill Mode
          </span>
        )}
      </div>

      {!runningLoaded ? (
        <div className={`border rounded-2xl p-6 flex items-center justify-center ${theme.cardBg}`}>
          <Loader2 size={22} className={`animate-spin ${isOneKill ? "text-[#B76CFF]" : "text-neon-pink"}`} />
        </div>
      ) : runningBattles.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {runningBattles.slice(0, MAX_RUNNING_BATTLES).map((battle) => {
            const badgeStyle =
              battle.badgeStatus === "CONFLICT"
                ? { wrap: "bg-rose-500/15 border-rose-400/40 text-rose-300", dot: "bg-rose-400" }
                : battle.badgeStatus === "PENDING"
                  ? { wrap: "bg-amber-500/15 border-amber-400/40 text-amber-300", dot: "bg-amber-400" }
                  : { wrap: "bg-emerald-500/15 border-emerald-400/40 text-emerald-300", dot: "bg-emerald-400" };

            return (
              <article
                key={battle.id}
                className={`border rounded-2xl px-4 py-3 ${theme.cardBg}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-[2px] rounded-full border text-[10px] font-bold uppercase tracking-wide leading-none ${badgeStyle.wrap}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${badgeStyle.dot}`} />
                    {battle.badgeStatus}
                  </span>
                  {isOneKill && (
                    <span className="inline-flex items-center px-1.5 py-[2px] rounded-full bg-[#191124] border border-[#B76CFF]/40 text-[#E0B3FF] text-[9.5px] font-bold uppercase leading-none">
                      1 KILL
                    </span>
                  )}
                </div>

                <div className={`mt-2 pb-2.5 border-b ${theme.divider} flex items-center justify-between gap-2`}>
                  <div>
                    <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                      ENTRY
                    </div>
                    <div className="flex items-center gap-1">
                      <CoinStackIcon className="w-4 h-4 shrink-0" isOneKill={isOneKill} />
                      <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                        ₹{battle.entryAmount.toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                      PRIZE
                    </div>
                    <div className="flex items-center justify-end gap-1">
                      <PrizeTrophyIcon className="w-4 h-4 shrink-0" isOneKill={isOneKill} />
                      <span className={`text-[15px] font-extrabold tabular-nums leading-none ${theme.prizeText}`}>
                        ₹{battle.winnerPrize.toLocaleString("en-IN")}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-2.5 flex items-center justify-between gap-2">
                  <div className="flex-1 min-w-0 flex items-center gap-2">
                    <PlayerAvatar name={battle.playerAName} avatarUrl={battle.playerAAvatar} isOneKill={isOneKill} />
                    <span className="text-xs font-medium text-gray-200 truncate">{battle.playerAName}</span>
                  </div>

                  <span className={`shrink-0 px-2 py-[3px] rounded-md text-[10px] font-extrabold tracking-wider leading-none ${theme.vsBadge}`}>
                    VS
                  </span>

                  <div className="flex-1 min-w-0 flex items-center justify-end gap-2">
                    <span className="text-xs font-medium text-gray-200 truncate text-right">{battle.playerBName}</span>
                    <PlayerAvatar name={battle.playerBName} avatarUrl={battle.playerBAvatar} isOneKill={isOneKill} />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className={`border border-dashed rounded-2xl px-4 py-6 text-center ${theme.emptyCardBg}`}>
          <p className={`text-xs sm:text-sm font-medium ${theme.mutedText}`}>
            No live games running in {isOneKill ? "1 Kill" : "Ludo Classic"} right now.
          </p>
        </div>
      )}
    </section>
  );
}
