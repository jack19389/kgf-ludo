"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { AlertCircle, ArrowUpDown, Clock, Flame, Loader2, PlusCircle, RefreshCw, Search, Shuffle, Swords, Trophy, WifiOff, X } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/providers/AuthProvider";
import {
  GAME_MODES,
  GameMode,
  MAX_GAME_AMOUNT,
  MAX_GAME_AMOUNT_DIGITS,
  OPEN_PUBLIC_GAME_STATUSES,
  isRecordAmbiguousGameMode,
  isRecordInGameMode,
  normalizeGameMode,
  sanitizeGameAmountInput,
} from "@/lib/matches/constants";
import {
  RunningBattleSummary,
  sanitizePublicAvatarUrl,
} from "@/lib/matches/runningBattles";
import { useRunningBattlesPool } from "@/lib/matches/useRunningBattlesPool";
import { calculateMatchFee } from "@/lib/utils/fee";
import CreateGameSection from "./CreateGameSection";

const OPEN_BATTLES_PAGE_SIZE = 12;

export interface OpenBattleItem {
  id: string;
  gameMode: GameMode;
  creatorId: string;
  creatorName: string;
  creatorAvatar: string | null;
  entryFee: number;
  winnerPrize: number;
  createdAt: number;
  expiresAt: number | null;
}

function formatRelativeTime(createdAt: number, nowMs: number): string {
  if (!createdAt || !Number.isFinite(createdAt)) return "Just now";
  const diffSec = Math.max(0, Math.floor((nowMs - createdAt) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(createdAt).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

export function CoinStackIcon({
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

export function PrizeTrophyIcon({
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

export function PlayerAvatar({
  name,
  avatarUrl,
  isOneKill = false,
  sizeClass = "w-7 h-7",
}: {
  name: string;
  avatarUrl?: string | null;
  isOneKill?: boolean;
  sizeClass?: string;
}) {
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`${sizeClass} rounded-full object-cover border shrink-0 ${
          isOneKill ? "border-[#49305F] bg-[#191124]" : "border-neon-purple/40 bg-[#0f0f13]"
        }`}
      />
    );
  }
  const initial = (name?.trim()?.charAt(0) || "P").toUpperCase();
  return (
    <span
      className={`${sizeClass} rounded-full border text-[11px] font-bold flex items-center justify-center shrink-0 ${
        isOneKill
          ? "border-[#49305F] bg-[#191124] text-[#E0B3FF]"
          : "border-neon-purple/40 bg-[#1b1b29] text-neon-cyan"
      }`}
    >
      {initial}
    </span>
  );
}

interface ThemePalette {
  cardBg: string;
  emptyCardBg: string;
  divider: string;
  prizeText: string;
  vsBadge: string;
  playBtn: string;
  mutedText: string;
  modeBadge: string;
}

function getBattleTheme(isOneKill: boolean): ThemePalette {
  if (isOneKill) {
    return {
      cardBg:
        "bg-[#140E1D] border-[#49305F] hover:border-[#B76CFF]/80 shadow-[0_0_20px_rgba(183,108,255,0.14)]",
      emptyCardBg: "bg-[#140E1D]/70 border-[#49305F]",
      divider: "border-[#49305F]/70",
      prizeText: "text-[#E0B3FF]",
      vsBadge: "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white shadow-[0_0_10px_rgba(183,108,255,0.4)]",
      playBtn:
        "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] hover:brightness-110 text-white shadow-[0_0_14px_rgba(183,108,255,0.45)]",
      mutedText: "text-[#A7A0B2]",
      modeBadge: "bg-[#191124] border-[#B76CFF]/45 text-[#E0B3FF]",
    };
  }
  return {
    cardBg:
      "bg-[#14141e] border-neon-purple/30 hover:border-neon-cyan/50 shadow-[0_4px_20px_rgba(0,0,0,0.45)]",
    emptyCardBg: "bg-[#14141e]/75 border-neon-purple/25",
    divider: "border-white/10",
    prizeText: "text-neon-cyan",
    vsBadge: "bg-gradient-to-r from-neon-purple to-neon-pink text-white shadow-[0_0_10px_rgba(255,0,127,0.35)]",
    playBtn:
      "bg-gradient-to-r from-neon-purple to-neon-pink hover:brightness-110 text-white shadow-[0_0_14px_rgba(255,0,127,0.45)]",
    mutedText: "text-gray-400",
    modeBadge: "bg-neon-cyan/10 border-neon-cyan/35 text-neon-cyan",
  };
}

export function RunningBattleCard({
  battle,
  isOneKill,
}: {
  battle: RunningBattleSummary;
  isOneKill: boolean;
}) {
  const theme = getBattleTheme(isOneKill);
  const isSimulated = Boolean(battle.isSimulated);
  const badgeStyle = isSimulated
    ? { wrap: "bg-amber-500/15 border-amber-400/45 text-amber-300", dot: "bg-amber-400", label: "SIMULATED" }
    : battle.badgeStatus === "CONFLICT"
      ? { wrap: "bg-rose-500/15 border-rose-400/40 text-rose-300", dot: "bg-rose-400", label: "RUNNING • CONFLICT" }
      : battle.badgeStatus === "PENDING"
        ? { wrap: "bg-amber-500/15 border-amber-400/40 text-amber-300", dot: "bg-amber-400", label: "RUNNING • PENDING" }
        : { wrap: "bg-emerald-500/15 border-emerald-400/40 text-emerald-300", dot: "bg-emerald-400", label: "RUNNING" };

  return (
    <article
      data-testid="running-battle-card"
      data-simulated={isSimulated ? "true" : "false"}
      data-game-mode={battle.gameMode}
      className={`border rounded-2xl px-4 py-3 transition-colors ${theme.cardBg}`}
    >
      {/* Top Row: Status badge with subtle running indicator left + Mode pill right */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-[3px] rounded-full border text-[10px] font-extrabold uppercase tracking-wide leading-none ${badgeStyle.wrap}`}
        >
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
            {battle.badgeStatus !== "CONFLICT" && (
              <span
                className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-70 ${badgeStyle.dot}`}
              />
            )}
            <span className={`relative inline-flex rounded-full h-2 w-2 ${badgeStyle.dot}`} />
          </span>
          {badgeStyle.label}
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`inline-flex items-center px-1.5 py-[2px] rounded-full border text-[9.5px] font-bold uppercase leading-none ${theme.modeBadge}`}>
            {isOneKill ? "1 KILL" : "CLASSIC"}
          </span>
        </div>
      </div>

      {/* Middle Row: Entry left, Winning Prize right */}
      <div className={`mt-2 pb-2.5 border-b ${theme.divider} flex items-center justify-between gap-2`}>
        <div>
          <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
            ENTRY
          </div>
          <div className="flex items-center gap-1.5">
            <CoinStackIcon className="w-4 h-4 shrink-0" isOneKill={isOneKill} />
            <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
              ₹{battle.entryAmount.toLocaleString("en-IN")}
            </span>
          </div>
        </div>

        <div className="text-right">
          <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
            WINNING PRIZE
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <PrizeTrophyIcon className="w-4 h-4 shrink-0" isOneKill={isOneKill} />
            <span className={`text-[15px] font-extrabold tabular-nums leading-none ${theme.prizeText}`}>
              ₹{battle.winnerPrize.toLocaleString("en-IN")}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Row: Player A - VS - Player B */}
      <div className="pt-2.5 flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0 flex items-center gap-2">
          <PlayerAvatar name={battle.playerAName} avatarUrl={battle.playerAAvatar} isOneKill={isOneKill} />
          <span className="text-xs font-semibold text-gray-100 truncate">{battle.playerAName}</span>
        </div>

        <span className={`shrink-0 px-2.5 py-[3px] rounded-md text-[10px] font-black tracking-wider leading-none ${theme.vsBadge}`}>
          VS
        </span>

        <div className="flex-1 min-w-0 flex items-center justify-end gap-2">
          <span className="text-xs font-semibold text-gray-100 truncate text-right">{battle.playerBName}</span>
          <PlayerAvatar name={battle.playerBName} avatarUrl={battle.playerBAvatar} isOneKill={isOneKill} />
        </div>
      </div>
    </article>
  );
}

export function RunningBattlesFeed({ gameMode }: { gameMode: GameMode }) {
  const activeMode = normalizeGameMode(gameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;
  const theme = getBattleTheme(isOneKill);

  const {
    config,
    visibleBattles,
    genuineCount,
    eligiblePool,
    isUsingSimulated,
    currentSet,
    totalSets,
    secondsLeft,
    progressPercent,
    isOffline,
    error,
    loaded,
    refreshing,
    refreshNow,
  } = useRunningBattlesPool({ gameMode: activeMode });

  return (
    <section
      aria-label="Running Battles"
      data-testid="running-battles-section"
      data-game-mode={activeMode}
      data-simulated-active={isUsingSimulated ? "true" : "false"}
      className="space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2 tracking-wide uppercase flex-wrap">
          <Flame size={18} className={isOneKill ? "text-[#B76CFF] shrink-0" : "text-neon-pink shrink-0"} />
          <span>Running Battles</span>
          <span
            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold normal-case ${theme.modeBadge}`}
          >
            {isOneKill ? "1 Kill" : "Classic"} • {visibleBattles.length}
            {eligiblePool.length > visibleBattles.length ? `/${eligiblePool.length}` : ""}{" "}
            {isUsingSimulated ? "Preview" : "Live"}
          </span>
          {isUsingSimulated && (
            <span className="px-2 py-0.5 rounded-full border border-amber-400/45 bg-amber-500/15 text-amber-300 text-[10px] font-black uppercase">
              SIMULATED
            </span>
          )}
        </h3>

        <div className="flex items-center gap-1.5 flex-wrap">
          {eligiblePool.length > 0 && (
            <>
              <span
                data-testid="running-battles-set-indicator"
                className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold uppercase tabular-nums ${
                  isOneKill
                    ? "bg-[#191124] border-[#49305F] text-[#E0B3FF]"
                    : "bg-[#14141e] border-white/10 text-gray-200"
                }`}
              >
                SET {currentSet}/{totalSets}
              </span>

              {totalSets > 1 && (
                <span
                  data-testid="running-battles-countdown"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold tabular-nums ${
                    config.autoRotateEnabled
                      ? isOneKill
                        ? "bg-[#191124] border-[#B76CFF]/40 text-[#E0B3FF]"
                        : "bg-neon-cyan/10 border-neon-cyan/30 text-neon-cyan"
                      : "bg-white/5 border-white/10 text-gray-400"
                  }`}
                >
                  <Clock size={10} />
                  {config.autoRotateEnabled ? `${secondsLeft}s` : "Paused"}
                </span>
              )}

              {config.shuffleEnabled && totalSets > 1 && (
                <span
                  title="Shuffle enabled"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                    isOneKill
                      ? "bg-[#191124] border-[#49305F] text-[#A7A0B2]"
                      : "bg-[#14141e] border-white/10 text-gray-400"
                  }`}
                >
                  <Shuffle size={10} />
                </span>
              )}
            </>
          )}

          <button
            type="button"
            onClick={refreshNow}
            disabled={refreshing}
            aria-label="Refresh running battles"
            title="Refresh running battles"
            className={`p-1.5 rounded-lg border transition-colors active:scale-95 disabled:opacity-50 ${
              isOneKill
                ? "bg-[#191124] border-[#49305F] text-[#E0B3FF] hover:border-[#B76CFF]"
                : "bg-[#14141e] border-white/10 text-gray-300 hover:border-neon-cyan/50 hover:text-neon-cyan"
            }`}
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Subtle rotation progress bar */}
      {totalSets > 1 && config.autoRotateEnabled && eligiblePool.length > 0 && (
        <div
          aria-hidden="true"
          data-testid="running-battles-progress"
          className="h-1 w-full rounded-full bg-white/5 overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-[width] duration-700 ease-linear ${
              isOneKill
                ? "bg-gradient-to-r from-[#7E22CE] to-[#E0B3FF]"
                : "bg-gradient-to-r from-neon-purple to-neon-cyan"
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      )}

      {isOffline && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 flex items-center gap-2 text-xs text-amber-200">
          <WifiOff size={14} className="shrink-0" />
          <span>You appear offline. Live matches will sync automatically once reconnected.</span>
        </div>
      )}

      {error && genuineCount === 0 && !isUsingSimulated && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={refreshNow}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-bold text-white"
          >
            Retry
          </button>
        </div>
      )}

      {!loaded ? (
        <div className={`border rounded-2xl p-6 flex items-center justify-center ${theme.cardBg}`}>
          <Loader2 size={22} className={`animate-spin ${isOneKill ? "text-[#B76CFF]" : "text-neon-pink"}`} />
        </div>
      ) : visibleBattles.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleBattles.map((battle) => (
            <RunningBattleCard key={battle.id} battle={battle} isOneKill={isOneKill} />
          ))}
        </div>
      ) : (
        <div className={`border border-dashed rounded-2xl px-4 py-4 text-center ${theme.emptyCardBg}`}>
          <p className={`text-xs sm:text-sm font-medium ${theme.mutedText}`}>
            No live games running in {isOneKill ? "1 Kill / 1 Goti" : "Ludo Classic"} right now.
          </p>
        </div>
      )}
    </section>
  );
}

export default function LiveBattleSystem({
  gameMode,
  matchPrices,
  onOpenCreateLobby,
}: {
  gameMode: GameMode;
  matchPrices?: any[];
  onOpenCreateLobby?: () => void;
}) {
  const { user, profile } = useAuth();
  const router = useRouter();
  const activeMode = normalizeGameMode(gameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;
  const theme = getBattleTheme(isOneKill);

  const [showCreateGame, setShowCreateGame] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortBy, setSortBy] = useState<"NEWEST" | "AMOUNT">("NEWEST");
  const [rawOpenDocs, setRawOpenDocs] = useState<Array<Record<string, any>>>([]);
  const [openLimit, setOpenLimit] = useState<number>(OPEN_BATTLES_PAGE_SIZE);
  const [openLoaded, setOpenLoaded] = useState<boolean>(false);
  const [hasMoreOpen, setHasMoreOpen] = useState<boolean>(false);
  const [useIndexFallback, setUseIndexFallback] = useState<boolean>(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  // Reset pagination, search & create drawer cleanly on mode switch without reloading page
  useEffect(() => {
    setShowCreateGame(false);
    setSearchQuery("");
    setRawOpenDocs([]);
    setOpenLimit(OPEN_BATTLES_PAGE_SIZE);
    setOpenLoaded(false);
    setHasMoreOpen(false);
  }, [activeMode]);

  useEffect(() => {
    if (!db || !user) return;
    const q = useIndexFallback
      ? query(
          collection(db, "publicGames"),
          where("status", "in", OPEN_PUBLIC_GAME_STATUSES)
        )
      : query(
          collection(db, "publicGames"),
          where("gameMode", "==", activeMode),
          where("status", "in", OPEN_PUBLIC_GAME_STATUSES),
          orderBy("createdAt", "desc"),
          limit(openLimit)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        setRawOpenDocs(docs);
        setOpenError(null);
        if (useIndexFallback) {
          const modeDocsCount = docs.filter((d) => isRecordInGameMode(d, activeMode)).length;
          setHasMoreOpen(modeDocsCount > openLimit);
        } else {
          setHasMoreOpen(snap.docs.length >= openLimit);
        }
        setOpenLoaded(true);
      },
      (err) => {
        if (!useIndexFallback && err?.code === "failed-precondition") {
          setUseIndexFallback(true);
          return;
        }
        setOpenError("Unable to load open battles right now.");
        setOpenLoaded(true);
      }
    );

    return () => unsub();
  }, [user, activeMode, openLimit, useIndexFallback]);

  const { totalOpenCount, openBattles, searchAmount, searchError } = useMemo(() => {
    const validModeDocs = rawOpenDocs.filter((docData) => {
      if (!docData) return false;
      if (docData.joinedBy) return false;
      if (docData.expiresAt && Number(docData.expiresAt) <= nowTick) return false;
      if (isRecordAmbiguousGameMode(docData)) return false;
      return isRecordInGameMode(docData, activeMode);
    });

    const trimmed = searchQuery.trim();
    const sanitized = trimmed.replace(/,/g, "");
    let targetAmount: number | null = null;
    let errorMsg: string | null = null;

    if (trimmed === "") {
      targetAmount = null;
    } else if (/^\d+$/.test(sanitized)) {
      const parsed = parseInt(sanitized, 10);
      if (parsed > MAX_GAME_AMOUNT) {
        targetAmount = MAX_GAME_AMOUNT;
        errorMsg = `Maximum amount is ${MAX_GAME_AMOUNT_DIGITS} digits (${MAX_GAME_AMOUNT.toLocaleString("en-IN")})`;
      } else if (parsed > 0) {
        targetAmount = parsed;
      } else {
        targetAmount = null;
        errorMsg = "Enter an amount greater than 0";
      }
    } else {
      targetAmount = null;
      errorMsg = "Please enter a valid numeric amount";
    }

    const amountFiltered = validModeDocs.filter((docData) => {
      if (targetAmount === null) return true;
      const fee = Number(docData.entryFee ?? docData.entryAmount ?? 0);
      return fee >= targetAmount;
    });

    amountFiltered.sort((a, b) => {
      const timeA = Number(a.createdAt || 0);
      const timeB = Number(b.createdAt || 0);
      if (sortBy === "AMOUNT") {
        const feeA = Number(a.entryFee ?? a.entryAmount ?? 0);
        const feeB = Number(b.entryFee ?? b.entryAmount ?? 0);
        if (feeA !== feeB) return feeA - feeB;
      }
      return timeB - timeA;
    });

    const items: OpenBattleItem[] = amountFiltered.slice(0, openLimit).map((d) => {
      const entryFee = Number(d.entryFee || 0);
      const computed = calculateMatchFee(entryFee, 2);
      const winnerPrize =
        typeof d.potentialWinnerPrize === "number" && d.potentialWinnerPrize > 0
          ? d.potentialWinnerPrize
          : computed.winnerPrize;

      return {
        id: String(d.gameId || d.id || ""),
        gameMode: activeMode,
        creatorId: String(d.creatorId || ""),
        creatorName: String(d.creatorName || "Challenger").trim() || "Challenger",
        creatorAvatar: sanitizePublicAvatarUrl(d.creatorAvatar),
        entryFee,
        winnerPrize,
        createdAt: Number(d.createdAt || 0),
        expiresAt: typeof d.expiresAt === "number" ? d.expiresAt : null,
      };
    });

    return {
      totalOpenCount: validModeDocs.length,
      openBattles: items,
      searchAmount: targetAmount,
      searchError: errorMsg,
    };
  }, [rawOpenDocs, activeMode, nowTick, openLimit, searchQuery, sortBy]);

  const handlePlayOpenBattle = async (battle: OpenBattleItem) => {
    if (!user || !profile) return;
    if (battle.creatorId === user.uid) {
      toast.error("You cannot join your own battle.");
      return;
    }

    const userBal = Number(profile.balance || 0);
    if (userBal < 0) {
      toast.error(
        `Outstanding penalty debt of ₹${Math.abs(userBal)}. Clear your negative balance before joining a battle.`
      );
      return;
    }
    if (userBal < battle.entryFee) {
      toast.error(`Insufficient balance. You need ₹${battle.entryFee} to play.`);
      return;
    }

    try {
      setJoiningId(battle.id);
      const token = await user.getIdToken();
      const res = await fetch("/api/public-games/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          gameId: battle.id,
          expectedGameMode: activeMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg =
          res.status === 409
            ? "This battle is no longer available — another player joined first."
            : data.error || "Unable to join battle.";
        toast.error(msg);
        return;
      }

      if (typeof window !== "undefined") {
        try {
          if (data.matchId) {
            window.sessionStorage.setItem(`kgf_redirected_match_${data.matchId}`, "true");
          }
          window.sessionStorage.setItem(`kgf_redirected_game_${battle.id}`, "true");
        } catch {
          // Non-critical
        }
      }

      toast.success(
        data.roomCodeReady
          ? "Battle joined! Opening Active Matches..."
          : "Battle joined! Redirecting to Matches..."
      );
      router.push(`/matches?mode=${activeMode}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to join battle.");
    } finally {
      setJoiningId(null);
    }
  };

  const handleCancelOwnBattle = async (battleId: string) => {
    if (!user) return;
    try {
      setCancellingId(battleId);
      const token = await user.getIdToken();
      const res = await fetch("/api/public-games/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ gameId: battleId, expectedGameMode: activeMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to cancel battle.");
      }
      toast.success("Open battle cancelled & coins refunded.");
    } catch (err: any) {
      toast.error(err?.message || "Unable to cancel battle.");
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="space-y-6" data-testid="live-battle-system" data-game-mode={activeMode}>
      {/* OPEN BATTLES SECTION */}
      <section aria-label="Open Battles" data-testid="open-battles-section" className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2 tracking-wide uppercase">
            <Swords size={18} className={isOneKill ? "text-[#B76CFF] shrink-0" : "text-neon-cyan shrink-0"} />
            <span>Open Battles</span>
            <span
              className={`px-2 py-0.5 rounded-full border text-[10px] font-bold normal-case ${theme.modeBadge}`}
            >
              {isOneKill ? "1 Kill" : "Ludo Classic"} • {totalOpenCount} Live
            </span>
          </h3>

          <button
            type="button"
            onClick={() => setSortBy((prev) => (prev === "NEWEST" ? "AMOUNT" : "NEWEST"))}
            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-colors active:scale-95 ${
              isOneKill
                ? "bg-[#191124] border-[#49305F] text-[#E0B3FF] hover:border-[#B76CFF]"
                : "bg-[#14141e] border-white/10 text-gray-300 hover:border-neon-purple/50"
            }`}
          >
            <ArrowUpDown size={13} className={isOneKill ? "text-[#B76CFF]" : "text-neon-cyan"} />
            <span>{sortBy === "AMOUNT" ? "Lowest Fee" : "Newest"}</span>
          </button>
        </div>

        {/* Search Amount Bar + Create Your Game Button */}
        <div className="space-y-2.5">
          <div className="flex flex-col min-[360px]:flex-row gap-2 sm:gap-2.5 items-stretch min-[360px]:items-center">
            <search className="relative flex-1 min-w-0 flex items-center">
              <div className="absolute left-3 sm:left-3.5 flex items-center pointer-events-none text-gray-400">
                <Search size={17} className={isOneKill ? "text-[#B76CFF]" : "text-neon-cyan/80"} />
              </div>
              <input
                id="game-amount-search"
                type="text"
                inputMode="numeric"
                pattern="\d{1,7}"
                maxLength={MAX_GAME_AMOUNT_DIGITS}
                enterKeyHint="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(sanitizeGameAmountInput(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setSearchQuery("");
                }}
                placeholder="Search amount"
                className={`w-full appearance-none border text-white placeholder-gray-500 pl-9 sm:pl-11 pr-10 sm:pr-24 py-2.5 sm:py-3 min-h-[46px] sm:min-h-[48px] rounded-xl text-sm sm:text-base font-medium transition-all shadow-inner focus:outline-none ${
                  isOneKill
                    ? "bg-[#191124] border-[#49305F] text-white placeholder-[#A7A0B2] hover:border-[#B76CFF]/70 focus:border-[#B76CFF] focus:ring-1 focus:ring-[#B76CFF]"
                    : "bg-[#14141e] border-gray-700/80 hover:border-gray-600 focus:border-neon-purple focus:ring-1 focus:ring-neon-purple"
                }`}
                aria-label="Search game amount"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  title="Clear search"
                  aria-label="Clear search"
                  className="absolute right-1.5 sm:right-3 px-2 sm:px-2.5 py-1.5 bg-white/5 hover:bg-neon-pink/20 text-gray-300 hover:text-neon-pink border border-white/10 hover:border-neon-pink/40 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all min-w-[34px] min-h-[34px] sm:min-w-[36px] sm:min-h-[36px] active:scale-95"
                >
                  <X size={15} />
                  <span className="hidden sm:inline">Clear</span>
                </button>
              )}
            </search>

            <button
              type="button"
              onClick={() => {
                if (onOpenCreateLobby) {
                  onOpenCreateLobby();
                } else {
                  setShowCreateGame((prev) => !prev);
                }
              }}
              className={`px-3 sm:px-4 py-2.5 sm:py-3 min-h-[46px] sm:min-h-[48px] rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 transition-all shrink-0 whitespace-nowrap active:scale-[0.98] ${
                showCreateGame
                  ? isOneKill
                    ? "bg-[#B76CFF] text-white border border-[#E0B3FF]"
                    : "bg-[#1a1a28] text-neon-cyan border border-neon-cyan/60"
                  : theme.playBtn
              }`}
            >
              {showCreateGame ? (
                <X className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
              ) : (
                <PlusCircle className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
              )}
              <span>{showCreateGame ? "Close Create" : "Create Your Game"}</span>
            </button>
          </div>

          {showCreateGame && (
            <div className="pt-1 animate-in fade-in slide-in-from-top-2 duration-200">
              <CreateGameSection
                gameMode={activeMode}
                matchPrices={matchPrices}
                initialFee={searchAmount}
                onCreated={() => setShowCreateGame(false)}
                onCancel={() => setShowCreateGame(false)}
              />
            </div>
          )}

          {searchError ? (
            <div className="flex items-center gap-1.5 text-xs text-yellow-400 bg-yellow-500/10 border border-yellow-500/20 px-3 py-2 rounded-lg">
              <AlertCircle size={14} className="shrink-0" />
              <span>{searchError} — showing all available games</span>
            </div>
          ) : searchAmount !== null ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-neon-cyan/5 border border-neon-cyan/30 px-3 py-2 rounded-lg text-gray-300">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-neon-cyan animate-pulse shrink-0" />
                <span>
                  Amount <strong className="text-neon-cyan font-bold">≥ ₹{searchAmount.toLocaleString("en-IN")}</strong>
                </span>
                <span className="text-gray-400 font-medium">
                  ({openBattles.length} {openBattles.length === 1 ? "battle" : "battles"})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-neon-pink hover:underline font-semibold flex items-center gap-1 shrink-0 min-h-[28px]"
              >
                <X size={12} /> Clear
              </button>
            </div>
          ) : null}
        </div>

        {openError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {openError}
          </div>
        )}

        {!openLoaded ? (
          <div className={`border rounded-2xl p-6 flex items-center justify-center ${theme.cardBg}`}>
            <Loader2 size={22} className={`animate-spin ${isOneKill ? "text-[#B76CFF]" : "text-neon-cyan"}`} />
          </div>
        ) : openBattles.length > 0 ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {openBattles.map((battle) => {
                const isOwnBattle = Boolean(user?.uid && battle.creatorId === user.uid);
                const isJoiningThis = joiningId === battle.id;
                const isCancellingThis = cancellingId === battle.id;

                return (
                  <article
                    key={battle.id}
                    data-testid="open-battle-card"
                    data-game-mode={battle.gameMode}
                    className={`border rounded-2xl px-4 py-3 transition-colors ${theme.cardBg}`}
                  >
                    {/* Top Row: Status badge left | Creator avatar & name right */}
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-[3px] rounded-full border text-[10px] font-extrabold uppercase tracking-wide leading-none ${
                          isOneKill
                            ? "bg-[#B76CFF]/15 border-[#B76CFF]/50 text-[#E0B3FF]"
                            : "bg-neon-cyan/15 border-neon-cyan/45 text-neon-cyan"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                            isOneKill ? "bg-[#E0B3FF]" : "bg-neon-cyan"
                          }`}
                        />
                        OPEN BATTLE
                      </span>

                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`text-[10px] font-semibold uppercase ${theme.mutedText}`}>
                          FROM
                        </span>
                        <PlayerAvatar
                          name={battle.creatorName}
                          avatarUrl={battle.creatorAvatar}
                          isOneKill={isOneKill}
                          sizeClass="w-5 h-5"
                        />
                        <span className="text-xs font-bold text-white truncate max-w-[115px] sm:max-w-[150px]">
                          {battle.creatorName}
                        </span>
                      </div>
                    </div>

                    {/* Middle Row: Entry left, Winning Prize right */}
                    <div className={`mt-2 pb-2.5 border-b ${theme.divider} flex items-center justify-between gap-2`}>
                      <div>
                        <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          ENTRY
                        </div>
                        <div className="flex items-center gap-1.5">
                          <CoinStackIcon className="w-4 h-4 shrink-0" isOneKill={isOneKill} />
                          <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                            ₹{battle.entryFee.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>

                      <div className="text-right">
                        <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          WINNING PRIZE
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <PrizeTrophyIcon className="w-4 h-4 shrink-0" isOneKill={isOneKill} />
                          <span className={`text-[15px] font-extrabold tabular-nums leading-none ${theme.prizeText}`}>
                            ₹{battle.winnerPrize.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Bottom Row: Time & mode left | PLAY button bottom right */}
                    <div className="pt-2.5 flex items-center justify-between gap-2">
                      <div className={`flex items-center gap-2 text-[11px] font-medium ${theme.mutedText}`}>
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} />
                          {formatRelativeTime(battle.createdAt, nowTick)}
                        </span>
                        <span className={`px-1.5 py-[1px] rounded border text-[9.5px] font-bold uppercase ${theme.modeBadge}`}>
                          {isOneKill ? "1 Kill" : "Classic"}
                        </span>
                      </div>

                      {isOwnBattle ? (
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/15 text-[11px] font-bold text-gray-300">
                            YOUR BATTLE
                          </span>
                          <button
                            type="button"
                            disabled={isCancellingThis}
                            onClick={() => void handleCancelOwnBattle(battle.id)}
                            className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-[11px] font-bold transition-colors disabled:opacity-50"
                          >
                            {isCancellingThis ? "..." : "Cancel"}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(joiningId)}
                          onClick={() => void handlePlayOpenBattle(battle)}
                          className={`px-5 py-1.5 rounded-lg text-xs font-black tracking-wide uppercase transition-all active:scale-95 disabled:opacity-50 flex items-center gap-1.5 ${theme.playBtn}`}
                        >
                          {isJoiningThis ? (
                            <>
                              <Loader2 size={13} className="animate-spin" />
                              JOINING...
                            </>
                          ) : (
                            <>
                              <Trophy size={12} />
                              PLAY
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {hasMoreOpen && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setOpenLimit((prev) => prev + OPEN_BATTLES_PAGE_SIZE)}
                  className={`px-5 py-2 rounded-xl border text-xs font-extrabold transition-colors ${theme.modeBadge} hover:brightness-125`}
                >
                  Load More Open Battles
                </button>
              </div>
            )}
          </div>
        ) : totalOpenCount > 0 && openBattles.length === 0 && searchAmount !== null ? (
          <div className={`border border-dashed rounded-2xl px-4 py-5 text-center space-y-2.5 ${theme.emptyCardBg}`}>
            <p className="text-sm font-bold text-white">No open battles found for ₹{searchAmount.toLocaleString("en-IN")}+</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {!showCreateGame && (
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenCreateLobby) {
                      onOpenCreateLobby();
                    } else {
                      setShowCreateGame(true);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold ${theme.playBtn}`}
                >
                  <PlusCircle size={14} /> Create ₹{searchAmount.toLocaleString("en-IN")} Game
                </button>
              )}
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 text-xs font-bold"
              >
                <X size={14} /> View All Battles
              </button>
            </div>
          </div>
        ) : (
          <div className={`border border-dashed rounded-2xl px-4 py-4 text-center space-y-2 ${theme.emptyCardBg}`}>
            <p className={`text-xs sm:text-sm font-medium ${theme.mutedText}`}>
              No open battles in {isOneKill ? "1 Kill / 1 Goti" : "Ludo Classic"} right now.
            </p>
          </div>
        )}
      </section>

      {/* RUNNING BATTLES SECTION (Max 10 per mode separately) */}
      <RunningBattlesFeed gameMode={activeMode} />
    </div>
  );
}
