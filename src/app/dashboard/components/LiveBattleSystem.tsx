"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { Clock, Flame, Loader2, ShieldAlert, Swords, Trophy } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/providers/AuthProvider";
import {
  GAME_MODES,
  GameMode,
  OPEN_PUBLIC_GAME_STATUSES,
  isRecordAmbiguousGameMode,
  isRecordInGameMode,
  normalizeGameMode,
} from "@/lib/matches/constants";
import {
  LIVE_MATCHES_COLLECTION,
  MAX_RUNNING_BATTLES,
  RunningBattleSummary,
  mergeAndCapRunningBattles,
  sanitizePublicAvatarUrl,
} from "@/lib/matches/runningBattles";
import { calculateMatchFee } from "@/lib/utils/fee";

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
  idText: string;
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
      idText: "text-[#C084FC]/80",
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
    idText: "text-gray-400",
  };
}

function RunningBattleCard({
  battle,
  isOneKill,
  isDemo = false,
}: {
  battle: RunningBattleSummary;
  isOneKill: boolean;
  isDemo?: boolean;
}) {
  const theme = getBattleTheme(isOneKill);
  const badgeStyle =
    battle.badgeStatus === "CONFLICT"
      ? { wrap: "bg-rose-500/15 border-rose-400/40 text-rose-300", dot: "bg-rose-400", label: "RUNNING • CONFLICT" }
      : battle.badgeStatus === "PENDING"
        ? { wrap: "bg-amber-500/15 border-amber-400/40 text-amber-300", dot: "bg-amber-400", label: "RUNNING • PENDING" }
        : { wrap: "bg-emerald-500/15 border-emerald-400/40 text-emerald-300", dot: "bg-emerald-400", label: "RUNNING • LIVE" };

  return (
    <article
      data-testid={isDemo ? "demo-running-battle-card" : "running-battle-card"}
      data-game-mode={battle.gameMode}
      className={`border rounded-2xl px-4 py-3 transition-colors ${theme.cardBg}`}
    >
      {/* Top Row: Status badge left + Match ID & Demo/Mode pill right */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-[3px] rounded-full border text-[10px] font-extrabold uppercase tracking-wide leading-none ${badgeStyle.wrap}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${badgeStyle.dot} ${battle.badgeStatus === "LIVE" && !isDemo ? "animate-pulse" : ""}`} />
          {badgeStyle.label}
        </span>

        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`font-mono text-[10px] truncate ${theme.idText}`}>#{battle.id}</span>
          {isDemo ? (
            <span className="inline-flex items-center px-2 py-[2px] rounded-full bg-amber-500/15 border border-amber-400/45 text-amber-300 text-[9.5px] font-extrabold uppercase leading-none">
              DEMO PREVIEW
            </span>
          ) : (
            <span className={`inline-flex items-center px-1.5 py-[2px] rounded-full border text-[9.5px] font-bold uppercase leading-none ${theme.modeBadge}`}>
              {isOneKill ? "1 KILL" : "CLASSIC"}
            </span>
          )}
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

const DEMO_RUNNING_BY_MODE: Record<GameMode, RunningBattleSummary[]> = {
  CLASSIC: [
    {
      id: "DEMO_CL_01",
      gameMode: GAME_MODES.CLASSIC,
      entryAmount: 500,
      winnerPrize: 900,
      playerAName: "Demo Player A",
      playerBName: "Demo Player B",
      playerAAvatar: null,
      playerBAvatar: null,
      badgeStatus: "LIVE",
      rawStatus: "PLAYING",
      createdAt: 0,
      updatedAt: 0,
    },
    {
      id: "DEMO_CL_02",
      gameMode: GAME_MODES.CLASSIC,
      entryAmount: 1000,
      winnerPrize: 1880,
      playerAName: "Demo Player C",
      playerBName: "Demo Player D",
      playerAAvatar: null,
      playerBAvatar: null,
      badgeStatus: "PENDING",
      rawStatus: "WAITING_FOR_ROOM_CODE",
      createdAt: 0,
      updatedAt: 0,
    },
  ],
  ONE_KILL: [
    {
      id: "DEMO_OK_01",
      gameMode: GAME_MODES.ONE_KILL,
      entryAmount: 500,
      winnerPrize: 900,
      playerAName: "Demo 1Kill A",
      playerBName: "Demo 1Kill B",
      playerAAvatar: null,
      playerBAvatar: null,
      badgeStatus: "LIVE",
      rawStatus: "PLAYING",
      createdAt: 0,
      updatedAt: 0,
    },
  ],
};

const DEMO_OPEN_BY_MODE: Record<GameMode, OpenBattleItem[]> = {
  CLASSIC: [
    {
      id: "DEMO_OPEN_CL",
      gameMode: GAME_MODES.CLASSIC,
      creatorId: "DEMO_CREATOR",
      creatorName: "Demo Challenger",
      creatorAvatar: null,
      entryFee: 500,
      winnerPrize: 900,
      createdAt: 0,
      expiresAt: null,
    },
  ],
  ONE_KILL: [
    {
      id: "DEMO_OPEN_OK",
      gameMode: GAME_MODES.ONE_KILL,
      creatorId: "DEMO_CREATOR",
      creatorName: "Demo 1Kill Pro",
      creatorAvatar: null,
      entryFee: 500,
      winnerPrize: 900,
      createdAt: 0,
      expiresAt: null,
    },
  ],
};

export function RunningBattlesFeed({
  gameMode,
  showDemoWhenEmpty = false,
}: {
  gameMode: GameMode;
  showDemoWhenEmpty?: boolean;
}) {
  const { user } = useAuth();
  const activeMode = normalizeGameMode(gameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;
  const theme = getBattleTheme(isOneKill);

  const [apiBattles, setApiBattles] = useState<RunningBattleSummary[]>([]);
  const [liveDocs, setLiveDocs] = useState<Array<Record<string, any>>>([]);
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
      if (Array.isArray(data.battles) && data.gameMode === activeMode) {
        setApiBattles(data.battles.slice(0, MAX_RUNNING_BATTLES));
      }
    } catch {
      // Transient fetch issue
    } finally {
      setRunningLoaded(true);
    }
  }, [user, activeMode]);

  useEffect(() => {
    if (!user) return;
    setApiBattles([]);
    setLiveDocs([]);
    setRunningLoaded(false);
    void fetchRunningBattles();

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void fetchRunningBattles();
      }, 250);
    };

    let unsubLive: (() => void) | undefined;
    if (db) {
      unsubLive = onSnapshot(
        query(
          collection(db, LIVE_MATCHES_COLLECTION),
          where("gameMode", "==", activeMode),
          limit(30)
        ),
        (snap) => {
          const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
          setLiveDocs(items);
          setRunningLoaded(true);
          scheduleRefresh();
        },
        () => {
          scheduleRefresh();
        }
      );
    }

    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void fetchRunningBattles();
      }
    }, 8000);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (unsubLive) unsubLive();
      clearInterval(interval);
    };
  }, [user, activeMode, fetchRunningBattles]);

  const runningBattles = useMemo(() => {
    return mergeAndCapRunningBattles(apiBattles, liveDocs, {
      gameMode: activeMode,
      limit: MAX_RUNNING_BATTLES,
    });
  }, [apiBattles, liveDocs, activeMode]);

  return (
    <section
      aria-label="Running Battles"
      data-testid="running-battles-section"
      data-game-mode={activeMode}
      className="space-y-3"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2 tracking-wide uppercase">
          <Flame size={18} className={isOneKill ? "text-[#B76CFF] shrink-0" : "text-neon-pink shrink-0"} />
          <span>Running Battles</span>
          <span
            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold normal-case ${theme.modeBadge}`}
          >
            {isOneKill ? "1 Kill" : "Classic"} • {runningBattles.length}/{MAX_RUNNING_BATTLES}
          </span>
        </h3>
      </div>

      {!runningLoaded ? (
        <div className={`border rounded-2xl p-6 flex items-center justify-center ${theme.cardBg}`}>
          <Loader2 size={22} className={`animate-spin ${isOneKill ? "text-[#B76CFF]" : "text-neon-pink"}`} />
        </div>
      ) : runningBattles.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {runningBattles.map((battle) => (
            <RunningBattleCard key={battle.id} battle={battle} isOneKill={isOneKill} />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <div className={`border border-dashed rounded-2xl px-4 py-4 text-center ${theme.emptyCardBg}`}>
            <p className={`text-xs sm:text-sm font-medium ${theme.mutedText}`}>
              No live games running in {isOneKill ? "1 Kill / 1 Goti" : "Ludo Classic"} right now.
            </p>
          </div>
          {showDemoWhenEmpty && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {DEMO_RUNNING_BY_MODE[activeMode].map((demoBattle) => (
                <RunningBattleCard
                  key={demoBattle.id}
                  battle={demoBattle}
                  isOneKill={isOneKill}
                  isDemo
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function LiveBattleSystem({
  gameMode,
  onOpenCreateLobby,
}: {
  gameMode: GameMode;
  onOpenCreateLobby?: () => void;
}) {
  const { user, profile } = useAuth();
  const router = useRouter();
  const activeMode = normalizeGameMode(gameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;
  const theme = getBattleTheme(isOneKill);

  const [rawOpenDocs, setRawOpenDocs] = useState<Array<Record<string, any>>>([]);
  const [openLimit, setOpenLimit] = useState<number>(OPEN_BATTLES_PAGE_SIZE);
  const [openLoaded, setOpenLoaded] = useState<boolean>(false);
  const [hasMoreOpen, setHasMoreOpen] = useState<boolean>(false);
  const [useIndexFallback, setUseIndexFallback] = useState<boolean>(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  // Reset pagination cleanly on mode switch without reloading page
  useEffect(() => {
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
        setOpenLoaded(true);
      }
    );

    return () => unsub();
  }, [user, activeMode, openLimit, useIndexFallback]);

  const openBattles = useMemo<OpenBattleItem[]>(() => {
    const filtered = rawOpenDocs
      .filter((docData) => {
        if (!docData) return false;
        if (docData.joinedBy) return false;
        if (docData.expiresAt && Number(docData.expiresAt) <= nowTick) return false;
        if (isRecordAmbiguousGameMode(docData)) return false;
        return isRecordInGameMode(docData, activeMode);
      })
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
      .slice(0, openLimit);

    return filtered.map((d) => {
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
  }, [rawOpenDocs, activeMode, nowTick, openLimit]);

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
              {isOneKill ? "1 Kill" : "Ludo Classic"} • {openBattles.length} Live
            </span>
          </h3>

          {onOpenCreateLobby && (
            <button
              type="button"
              onClick={onOpenCreateLobby}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all active:scale-95 ${theme.playBtn}`}
            >
              + Create Battle
            </button>
          )}
        </div>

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
                    {/* Top Row: Status badge + Match ID left | Creator avatar & name right */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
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
                        <span className={`font-mono text-[10px] truncate ${theme.idText}`}>
                          #{battle.id}
                        </span>
                      </div>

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
        ) : (
          <div className="space-y-3">
            <div className={`border border-dashed rounded-2xl px-4 py-4 text-center space-y-2 ${theme.emptyCardBg}`}>
              <p className={`text-xs sm:text-sm font-medium ${theme.mutedText}`}>
                No real open battles in {isOneKill ? "1 Kill / 1 Goti" : "Ludo Classic"} right now.
              </p>
              {onOpenCreateLobby && (
                <button
                  type="button"
                  onClick={onOpenCreateLobby}
                  className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-extrabold ${theme.playBtn}`}
                >
                  Create {isOneKill ? "1 Kill" : "Classic"} Battle
                </button>
              )}
            </div>

            {/* Clearly labelled non-joinable Demo Preview only when 0 real matches exist */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {DEMO_OPEN_BY_MODE[activeMode].map((demo) => (
                <article
                  key={demo.id}
                  data-testid="demo-open-battle-card"
                  data-game-mode={demo.gameMode}
                  className={`border rounded-2xl px-4 py-3 opacity-80 ${theme.cardBg}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 px-2 py-[3px] rounded-full bg-amber-500/15 border border-amber-400/45 text-amber-300 text-[10px] font-extrabold uppercase leading-none">
                      <ShieldAlert size={11} />
                      DEMO PREVIEW
                    </span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`text-[10px] font-semibold uppercase ${theme.mutedText}`}>FROM</span>
                      <PlayerAvatar name={demo.creatorName} isOneKill={isOneKill} sizeClass="w-5 h-5" />
                      <span className="text-xs font-bold text-gray-200 truncate">{demo.creatorName}</span>
                    </div>
                  </div>

                  <div className={`mt-2 pb-2.5 border-b ${theme.divider} flex items-center justify-between gap-2`}>
                    <div>
                      <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                        ENTRY
                      </div>
                      <div className="flex items-center gap-1.5">
                        <CoinStackIcon className="w-4 h-4 shrink-0" isOneKill={isOneKill} />
                        <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                          ₹{demo.entryFee.toLocaleString("en-IN")}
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
                          ₹{demo.winnerPrize.toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2.5 flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-medium ${theme.mutedText}`}>
                      Preview only — not joinable
                    </span>
                    <button
                      type="button"
                      disabled
                      className="px-4 py-1.5 rounded-lg bg-white/10 text-gray-400 text-xs font-extrabold uppercase cursor-not-allowed"
                    >
                      DEMO
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* RUNNING BATTLES SECTION (Max 10 per mode separately) */}
      <RunningBattlesFeed gameMode={activeMode} showDemoWhenEmpty />
    </div>
  );
}
