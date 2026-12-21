"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Flame, Loader2, Swords } from "lucide-react";
import { collection, onSnapshot, or, query, where } from "firebase/firestore";
import toast from "react-hot-toast";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/providers/AuthProvider";
import { useSettings } from "@/providers/SettingsProvider";
import { calculateMatchFee } from "@/lib/utils/fee";
import {
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  GameMode,
  MAX_GAME_AMOUNT_DIGITS,
  OPEN_PUBLIC_GAME_STATUSES,
  doesMatchBlockNewGameForUser,
  getVerifiedGameMode,
  hasUserSubmittedEvidence,
  isRecordInGameMode,
  normalizeGameMode,
  sanitizeGameAmountInput,
  validateGameEntryAmount,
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

const DEMO_OPEN_BATTLES = [
  { id: "DEMO_OPEN_1", creatorName: "Demo Player 1", entryFee: 500 },
  { id: "DEMO_OPEN_2", creatorName: "Demo Player 2", entryFee: 1000 },
];

const DEMO_RUNNING_BATTLES: Array<{
  id: string;
  badgeStatus: "LIVE" | "PENDING";
  entryAmount: number;
  playerAName: string;
  playerBName: string;
}> = [
  {
    id: "DEMO_RUN_1",
    badgeStatus: "LIVE",
    entryAmount: 500,
    playerAName: "Demo Player A",
    playerBName: "Demo Player B",
  },
  {
    id: "DEMO_RUN_2",
    badgeStatus: "PENDING",
    entryAmount: 1000,
    playerAName: "Demo Player C",
    playerBName: "Demo Player D",
  },
];

export default function BattlesArenaPanel({ gameMode }: { gameMode: GameMode }) {
  const { user, profile } = useAuth();
  const { platformSettings } = useSettings();
  const router = useRouter();

  const activeMode = normalizeGameMode(gameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;

  const [amountInput, setAmountInput] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [openGamesRaw, setOpenGamesRaw] = useState<any[]>([]);
  const [openGamesLoaded, setOpenGamesLoaded] = useState(false);
  const [userMatches, setUserMatches] = useState<any[]>([]);
  const [runningBattles, setRunningBattles] = useState<RunningBattleSummary[]>([]);
  const [runningLoaded, setRunningLoaded] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());
  const autoExpiredIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (openGamesRaw.length === 0) return;
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 5000);
    return () => clearInterval(timer);
  }, [openGamesRaw.length]);

  useEffect(() => {
    if (!db || !user) return;
    const q = query(
      collection(db, "publicGames"),
      where("status", "in", OPEN_PUBLIC_GAME_STATUSES)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: any[] = [];
        snap.forEach((docSnap) => list.push({ id: docSnap.id, ...docSnap.data() }));
        setOpenGamesRaw(list);
        setOpenGamesLoaded(true);
      },
      () => {
        setOpenGamesLoaded(true);
      }
    );
    return () => unsub();
  }, [user]);

  useEffect(() => {
    if (!db || !profile?.uid) return;
    const uid = profile.uid;
    const q = query(
      collection(db, "matches"),
      or(where("playerA", "==", uid), where("playerB", "==", uid))
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: any[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setUserMatches(list);
      },
      () => {}
    );
    return () => unsub();
  }, [profile?.uid]);

  useEffect(() => {
    if (!user || !profile?.uid || openGamesRaw.length === 0) return;
    const expiredOwn = openGamesRaw.filter(
      (g) =>
        g.creatorId === profile.uid &&
        OPEN_PUBLIC_GAME_STATUSES.includes(g.status) &&
        !g.joinedBy &&
        g.expiresAt &&
        Number(g.expiresAt) <= currentTime &&
        !autoExpiredIdsRef.current.has(g.id)
    );
    if (expiredOwn.length === 0) return;

    (async () => {
      try {
        const token = await user.getIdToken();
        for (const game of expiredOwn) {
          autoExpiredIdsRef.current.add(game.id);
          const gm = getVerifiedGameMode(game.gameMode);
          await fetch("/api/public-games/expire", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              gameId: game.id,
              ...(gm ? { expectedGameMode: gm } : {}),
            }),
          }).catch(() => {
            autoExpiredIdsRef.current.delete(game.id);
          });
        }
      } catch {}
    })();
  }, [openGamesRaw, currentTime, user, profile?.uid]);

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

    let unsubLive: (() => void) | undefined;
    if (db) {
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
      if (unsubLive) unsubLive();
      clearInterval(interval);
    };
  }, [user, fetchRunningBattles]);

  useEffect(() => {
    if (!user || (!openGamesLoaded && userMatches.length === 0)) return;
    const timer = setTimeout(() => {
      void fetchRunningBattles();
    }, 350);
    return () => clearTimeout(timer);
  }, [openGamesRaw.length, userMatches.length, user, openGamesLoaded, fetchRunningBattles]);

  const openBattles = useMemo(() => {
    const filtered = openGamesRaw.filter((game) => {
      if (!OPEN_PUBLIC_GAME_STATUSES.includes(game.status)) return false;
      if (game.joinedBy) return false;
      if (game.expiresAt && Number(game.expiresAt) <= currentTime) return false;
      return isRecordInGameMode(game, activeMode);
    });

    filtered.sort((a, b) => {
      const aOwn = a.creatorId === profile?.uid ? 1 : 0;
      const bOwn = b.creatorId === profile?.uid ? 1 : 0;
      if (aOwn !== bOwn) return bOwn - aOwn;
      return Number(b.createdAt || 0) - Number(a.createdAt || 0);
    });

    return filtered;
  }, [openGamesRaw, currentTime, activeMode, profile?.uid]);

  const activeUserMatch = useMemo(() => {
    if (!profile?.uid) return null;
    const active = userMatches
      .filter((m) => {
        if (m.temporaryMatchmakingOnly) return false;
        if (m.settled || m.decisionFinalized || FINALIZED_MATCH_STATUSES.includes(m.status)) {
          return false;
        }
        if (!isRecordInGameMode(m, activeMode)) return false;
        if (hasUserSubmittedEvidence(m, profile.uid)) return false;
        return Boolean(m.playerB) || doesMatchBlockNewGameForUser(m, profile.uid, currentTime);
      })
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    return active[0] || null;
  }, [userMatches, profile?.uid, activeMode, currentTime]);

  const handleSetBattle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !user) return;
    const numericAmount = Number(amountInput);
    const feeCheck = validateGameEntryAmount(numericAmount);
    if (!feeCheck.valid) {
      toast.error(feeCheck.error || "Enter a valid amount (10 – 9,999,999 coins).");
      return;
    }

    const userBal = Number(profile.balance || 0);
    if (userBal < 0) {
      toast.error(
        `Outstanding penalty debt of ${Math.abs(userBal)} coins. Clear your negative balance before creating a match.`
      );
      return;
    }
    if (userBal < numericAmount) {
      toast.error(`Insufficient balance. You need ₹${numericAmount}.`);
      return;
    }

    try {
      setIsCreating(true);
      const token = await user.getIdToken();
      const res = await fetch("/api/public-games/create", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          entryFee: numericAmount,
          gameMode: activeMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create battle");
      }
      setAmountInput("");
      toast.success(
        isOneKill
          ? "1 Kill battle created! Enter room code once opponent joins."
          : "Battle created! Enter room code once opponent joins."
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to create battle");
    } finally {
      setIsCreating(false);
    }
  };

  const handlePlayOpenBattle = async (game: any) => {
    if (!profile || !user) return;
    const entryFee = Number(game.entryFee ?? game.entryAmount ?? 0);
    const userBal = Number(profile.balance || 0);
    if (userBal < 0) {
      toast.error(
        `Outstanding penalty debt of ${Math.abs(userBal)} coins. Clear your negative balance before joining a match.`
      );
      return;
    }
    if (userBal < entryFee) {
      toast.error(`Insufficient balance. You need ₹${entryFee}.`);
      return;
    }

    try {
      setJoiningId(game.id);
      const token = await user.getIdToken();
      const res = await fetch("/api/public-games/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          gameId: game.id,
          expectedGameMode: activeMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to join battle");
      }

      try {
        if (data.matchId) {
          window.sessionStorage.setItem(`kgf_redirected_match_${data.matchId}`, "true");
        }
        window.sessionStorage.setItem(`kgf_redirected_game_${game.id}`, "true");
      } catch {}

      toast.success(
        data.roomCodeReady
          ? "Joined battle! Room code is ready in Matches."
          : "Joined battle! Redirecting to Matches..."
      );
      router.push(`/matches?mode=${activeMode}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to join battle");
    } finally {
      setJoiningId(null);
    }
  };

  const handleCancelOwnBattle = async (gameId: string) => {
    if (!user) return;
    try {
      setCancellingId(gameId);
      const token = await user.getIdToken();
      const res = await fetch("/api/public-games/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          gameId,
          expectedGameMode: activeMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to cancel battle");
      }
      toast.success(
        data.refundedAmount
          ? `Battle cancelled. ₹${data.refundedAmount} refunded!`
          : "Battle cancelled."
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to cancel battle");
    } finally {
      setCancellingId(null);
    }
  };

  const feeConfig = platformSettings.feeConfig;
  const theme = isOneKill
    ? {
        cardBg: "bg-[#140E1D] border-[#49305F] shadow-[0_0_20px_rgba(183,108,255,0.12)]",
        emptyCardBg: "bg-[#140E1D]/70 border-[#49305F]",
        divider: "border-[#49305F]/60",
        inputBg: "bg-[#000000] border-[#49305F] text-white placeholder-[#A7A0B2] focus:border-[#B76CFF]",
        primaryBtn: "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] hover:brightness-110 text-white shadow-[0_0_14px_rgba(183,108,255,0.3)]",
        openPill: "bg-[#191124] border-[#B76CFF]/50 text-[#E0B3FF]",
        prizeText: "text-[#E0B3FF]",
        vsBadge: "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white",
        mutedText: "text-[#A7A0B2]",
      }
    : {
        cardBg: "bg-[#14141e] border-white/10 shadow-[0_4px_20px_rgba(0,0,0,0.35)]",
        emptyCardBg: "bg-[#14141e]/70 border-white/15",
        divider: "border-white/10",
        inputBg: "bg-[#0a0a0f] border-white/15 text-white placeholder-gray-500 focus:border-neon-cyan",
        primaryBtn: "bg-gradient-to-r from-neon-purple to-neon-pink hover:opacity-95 text-white shadow-[0_0_14px_rgba(157,78,221,0.3)]",
        openPill: "bg-neon-cyan/10 border-neon-cyan/40 text-neon-cyan",
        prizeText: "text-neon-cyan",
        vsBadge: "bg-gradient-to-r from-neon-purple to-neon-pink text-white",
        mutedText: "text-gray-400",
      };

  return (
    <div className="space-y-5">
      {/* Quick Battle Amount Selector ("Enter Amount" + "SET") */}
      <form
        onSubmit={handleSetBattle}
        className={`border rounded-2xl p-3.5 ${theme.cardBg}`}
      >
        <div className="flex items-center gap-2.5">
          <input
            type="text"
            inputMode="numeric"
            pattern="\d{1,7}"
            maxLength={MAX_GAME_AMOUNT_DIGITS}
            value={amountInput}
            onChange={(e) => setAmountInput(sanitizeGameAmountInput(e.target.value))}
            placeholder="Enter Amount"
            aria-label="Enter battle entry amount"
            className={`flex-1 min-w-0 h-[44px] rounded-xl border px-4 text-sm font-medium focus:outline-none ${theme.inputBg}`}
          />
          <button
            type="submit"
            disabled={isCreating}
            className={`h-[44px] px-6 sm:px-7 rounded-xl disabled:opacity-60 font-bold text-xs sm:text-sm tracking-wide uppercase shrink-0 flex items-center justify-center transition-all ${theme.primaryBtn}`}
          >
            {isCreating ? <Loader2 size={16} className="animate-spin" /> : "SET"}
          </button>
        </div>
      </form>

      {/* Active Match Shortcut Banner */}
      {activeUserMatch && (
        <Link
          href={`/matches?mode=${activeMode}`}
          className={`flex items-center justify-between gap-2 border rounded-xl px-3.5 py-2.5 transition-colors ${
            isOneKill
              ? "bg-[#191124] border-[#B76CFF]/50 text-[#E0B3FF] hover:border-[#B76CFF]"
              : "bg-neon-cyan/10 border-neon-cyan/40 text-neon-cyan hover:bg-neon-cyan/15"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isOneKill ? "bg-[#B76CFF]" : "bg-neon-cyan"
              }`}
            />
            <span className="text-xs sm:text-sm font-bold truncate text-white">
              Active Battle (₹{Number(activeUserMatch.entryAmount || 0).toLocaleString("en-IN")})
            </span>
          </div>
          <span className="inline-flex items-center gap-0.5 text-xs font-extrabold shrink-0">
            Open Match <ChevronRight size={14} />
          </span>
        </Link>
      )}

      {/* Open Battles */}
      <section aria-label="Open Battles" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Swords size={18} className={isOneKill ? "text-[#B76CFF] shrink-0" : "text-neon-cyan shrink-0"} />
            <span>Open Battles</span>
          </h3>
          {isOneKill && (
            <span className="px-2.5 py-0.5 rounded-full bg-[#191124] border border-[#B76CFF]/50 text-[#E0B3FF] text-[10px] font-bold uppercase">
              1 Kill Mode
            </span>
          )}
        </div>

        {!openGamesLoaded ? (
          <div className={`border rounded-2xl p-6 flex items-center justify-center ${theme.cardBg}`}>
            <Loader2 size={22} className={`animate-spin ${isOneKill ? "text-[#B76CFF]" : "text-neon-cyan"}`} />
          </div>
        ) : openBattles.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {openBattles.map((game) => {
              const entryAmount = Number(game.entryFee ?? game.entryAmount ?? 0);
              const winnerPrize =
                typeof game.potentialWinnerPrize === "number" && game.potentialWinnerPrize > 0
                  ? game.potentialWinnerPrize
                  : typeof game.winnerPrize === "number" && game.winnerPrize > 0
                    ? game.winnerPrize
                    : calculateMatchFee(entryAmount, 2, feeConfig).winnerPrize;
              const isOwnGame = game.creatorId === profile?.uid;

              return (
                <article
                  key={game.id}
                  className={`border rounded-2xl px-4 py-3 ${theme.cardBg}`}
                >
                  <div className={`flex items-center justify-between gap-2 pb-2 border-b ${theme.divider}`}>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`inline-flex items-center gap-1 px-2 py-[2px] rounded-full border text-[10px] font-bold uppercase tracking-wide leading-none ${theme.openPill}`}>
                        <span className="w-1.5 h-1.5 rounded-full border-[1.5px] border-current" />
                        OPEN
                      </span>
                      {isOneKill && (
                        <span className="inline-flex items-center px-1.5 py-[2px] rounded-full bg-[#191124] border border-[#B76CFF]/40 text-[#E0B3FF] text-[9.5px] font-bold uppercase leading-none">
                          1 KILL
                        </span>
                      )}
                    </div>
                    <div className="flex items-baseline gap-1 min-w-0 text-right">
                      <span className={`text-[10px] font-semibold uppercase tracking-wider shrink-0 ${theme.mutedText}`}>
                        FROM
                      </span>
                      <span className="text-xs font-bold text-white truncate max-w-[165px]">
                        {game.creatorName || "Player"}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2.5 flex items-start justify-between gap-2">
                    <div>
                      <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                        ENTRY
                      </div>
                      <div className="flex items-center gap-1">
                        <CoinStackIcon className="w-4 h-4 shrink-0" isOneKill={isOneKill} />
                        <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                          ₹{entryAmount.toLocaleString("en-IN")}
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
                          ₹{winnerPrize.toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex justify-end">
                    {isOwnGame ? (
                      <button
                        type="button"
                        onClick={() => handleCancelOwnBattle(game.id)}
                        disabled={cancellingId === game.id}
                        className="h-[32px] min-w-[82px] px-4 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold leading-none flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
                      >
                        {cancellingId === game.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          "Cancel"
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handlePlayOpenBattle(game)}
                        disabled={joiningId !== null}
                        className={`h-[32px] min-w-[82px] px-6 rounded-lg text-xs font-bold leading-none flex items-center justify-center transition-all disabled:opacity-50 shrink-0 ${theme.primaryBtn}`}
                      >
                        {joiningId === game.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          "Play"
                        )}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            <div className={`border border-dashed rounded-xl px-3.5 py-2.5 text-center ${theme.emptyCardBg}`}>
              <p className={`text-xs font-semibold ${theme.mutedText}`}>
                No live open battles in {isOneKill ? "1 Kill" : "Ludo Classic"} right now — enter an amount above &amp; tap SET.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {DEMO_OPEN_BATTLES.map((demo) => {
                const demoPrize = calculateMatchFee(demo.entryFee, 2, feeConfig).winnerPrize;
                return (
                  <article
                    key={demo.id}
                    aria-label={`Demo Open Battle ${demo.entryFee}`}
                    className={`border rounded-2xl px-4 py-3 opacity-80 ${theme.cardBg}`}
                  >
                    <div className={`flex items-center justify-between gap-2 pb-2 border-b ${theme.divider}`}>
                      <span className="inline-flex items-center gap-1 px-2 py-[2px] rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px] font-bold uppercase tracking-wide leading-none">
                        DEMO
                      </span>
                      <div className="flex items-baseline gap-1 min-w-0 text-right">
                        <span className={`text-[10px] font-semibold uppercase tracking-wider ${theme.mutedText}`}>
                          FROM
                        </span>
                        <span className="text-xs font-bold text-white">{demo.creatorName}</span>
                      </div>
                    </div>
                    <div className="pt-2.5 flex items-start justify-between gap-2">
                      <div>
                        <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          ENTRY
                        </div>
                        <div className="flex items-center gap-1">
                          <CoinStackIcon className="w-4 h-4" isOneKill={isOneKill} />
                          <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                            ₹{demo.entryFee.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          PRIZE
                        </div>
                        <div className="flex items-center justify-end gap-1">
                          <PrizeTrophyIcon className="w-4 h-4" isOneKill={isOneKill} />
                          <span className={`text-[15px] font-extrabold tabular-nums leading-none ${theme.prizeText}`}>
                            ₹{demoPrize.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="mt-2.5 flex justify-end">
                      <button
                        type="button"
                        disabled
                        aria-disabled="true"
                        className="h-[32px] min-w-[82px] px-4 rounded-lg bg-white/5 border border-white/15 text-gray-400 text-xs font-bold leading-none cursor-not-allowed shrink-0"
                      >
                        DEMO
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Running Battles (Max 10 Real Matches) */}
      <section aria-label="Running Battles" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Flame size={18} className={isOneKill ? "text-[#B76CFF] shrink-0" : "text-neon-pink shrink-0"} />
            <span>Running Battles</span>
          </h3>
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
          <div className="space-y-3">
            <div className={`border border-dashed rounded-xl px-3.5 py-2.5 text-center ${theme.emptyCardBg}`}>
              <p className={`text-xs font-semibold ${theme.mutedText}`}>
                No running battles in {isOneKill ? "1 Kill" : "Ludo Classic"} right now.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {DEMO_RUNNING_BATTLES.map((demo) => {
                const demoPrize = calculateMatchFee(demo.entryAmount, 2, feeConfig).winnerPrize;
                const isPending = demo.badgeStatus === "PENDING";
                return (
                  <article
                    key={demo.id}
                    aria-label={`Demo Running Battle ${demo.entryAmount}`}
                    className={`border rounded-2xl px-4 py-3 opacity-80 ${theme.cardBg}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-[2px] rounded-full border text-[10px] font-bold uppercase tracking-wide leading-none ${
                          isPending
                            ? "bg-amber-500/15 border-amber-400/40 text-amber-300"
                            : "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${isPending ? "bg-amber-400" : "bg-emerald-400"}`} />
                        {demo.badgeStatus}
                      </span>
                      <span className="inline-flex items-center px-2 py-[2px] rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[9.5px] font-bold uppercase leading-none">
                        DEMO
                      </span>
                    </div>

                    <div className={`mt-2 pb-2.5 border-b ${theme.divider} flex items-center justify-between gap-2`}>
                      <div>
                        <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          ENTRY
                        </div>
                        <div className="flex items-center gap-1">
                          <CoinStackIcon className="w-4 h-4" isOneKill={isOneKill} />
                          <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                            ₹{demo.entryAmount.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className={`text-[10px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          PRIZE
                        </div>
                        <div className="flex items-center justify-end gap-1">
                          <PrizeTrophyIcon className="w-4 h-4" isOneKill={isOneKill} />
                          <span className={`text-[15px] font-extrabold tabular-nums leading-none ${theme.prizeText}`}>
                            ₹{demoPrize.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2.5 flex items-center justify-between gap-2">
                      <div className="flex-1 min-w-0 flex items-center gap-2">
                        <PlayerAvatar name={demo.playerAName} isOneKill={isOneKill} />
                        <span className="text-xs font-medium text-gray-200 truncate">{demo.playerAName}</span>
                      </div>
                      <span className={`shrink-0 px-2 py-[3px] rounded-md text-[10px] font-extrabold tracking-wider leading-none ${theme.vsBadge}`}>
                        VS
                      </span>
                      <div className="flex-1 min-w-0 flex items-center justify-end gap-2">
                        <span className="text-xs font-medium text-gray-200 truncate text-right">{demo.playerBName}</span>
                        <PlayerAvatar name={demo.playerBName} isOneKill={isOneKill} />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
