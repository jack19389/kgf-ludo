"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  ChevronRight,
  Flame,
  Gamepad2,
  Gift,
  Headphones,
  HelpCircle,
  Home,
  Loader2,
  LogOut,
  Megaphone,
  Menu,
  ScrollText,
  Swords,
  User,
  Wallet,
  X,
} from "lucide-react";
import { signOut } from "firebase/auth";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  or,
  orderBy,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import toast from "react-hot-toast";
import { auth, db } from "@/lib/firebase/config";
import { useAuth } from "@/providers/AuthProvider";
import { useSettings } from "@/providers/SettingsProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import { useUnreadAnnouncements } from "@/lib/hooks/useUnreadNotifications";
import BrandLogo from "@/components/BrandLogo";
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
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="12" cy="7" rx="7" ry="3" fill={fillTop} stroke={stroke} strokeWidth="1.5" />
      <path
        d="M5 7v4c0 1.66 3.13 3 7 3s7-1.34 7-3V7"
        fill={fillMid}
        stroke={stroke}
        strokeWidth="1.5"
      />
      <path
        d="M5 11v4c0 1.66 3.13 3 7 3s7-1.34 7-3v-4"
        fill={fillBot}
        stroke={stroke}
        strokeWidth="1.5"
      />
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
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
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
        className={`w-[26px] h-[26px] rounded-full object-cover border shrink-0 ${
          isOneKill ? "border-[#49305F] bg-[#191124]" : "border-white/15 bg-[#0f0f13]"
        }`}
      />
    );
  }
  const initial = (name?.trim()?.charAt(0) || "P").toUpperCase();
  return (
    <span
      className={`w-[26px] h-[26px] rounded-full border text-[11px] font-bold flex items-center justify-center shrink-0 ${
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

export default function BattleArenaScreen() {
  const { user, profile } = useAuth();
  const { platformSettings } = useSettings();
  const { gameMode, setGameMode } = useGameMode();
  const unreadAnnouncements = useUnreadAnnouncements(user?.uid);
  const router = useRouter();
  const pathname = usePathname();

  const activeMode: GameMode = normalizeGameMode(gameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [amountInput, setAmountInput] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [openGamesRaw, setOpenGamesRaw] = useState<any[]>([]);
  const [openGamesLoaded, setOpenGamesLoaded] = useState(false);
  const [userMatches, setUserMatches] = useState<any[]>([]);
  const [runningBattles, setRunningBattles] = useState<RunningBattleSummary[]>([]);
  const [runningLoaded, setRunningLoaded] = useState(false);
  const [personalAnnouncements, setPersonalAnnouncements] = useState<
    { id: string; title: string; message: string; createdAt: number }[]
  >([]);
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());
  const autoExpiredIdsRef = useRef<Set<string>>(new Set());

  // Tick every 5s while open games exist to prune expired listings client-side
  useEffect(() => {
    if (openGamesRaw.length === 0) return;
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 5000);
    return () => clearInterval(timer);
  }, [openGamesRaw.length]);

  // Real-time Open Battles listener (`publicGames`)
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
        snap.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() });
        });
        setOpenGamesRaw(list);
        setOpenGamesLoaded(true);
      },
      (err) => {
        console.error("[BattleArena] publicGames listener error:", err);
        setOpenGamesLoaded(true);
      }
    );
    return () => unsub();
  }, [user]);

  // Real-time user's active matches (for "Active Match" banner back into /matches)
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

  // Real-time personal announcements listener
  useEffect(() => {
    if (!db || !user?.uid) {
      setPersonalAnnouncements([]);
      return;
    }
    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      orderBy("createdAt", "desc"),
      limit(15)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((item) => item.type === "ADMIN_ANNOUNCEMENT" && !item.read)
          .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        setPersonalAnnouncements(items);
      },
      () => {}
    );
    return () => unsub();
  }, [user?.uid]);

  // Auto-expire creator's own expired publicGames listings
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
      } catch {
        // Ignore transient token lookup issues
      }
    })();
  }, [openGamesRaw, currentTime, user, profile?.uid]);

  // Fetch up to 10 real Running Battles via authenticated endpoint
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
    } catch (err) {
      console.warn("[BattleArena] Running battles fetch warning:", err);
    } finally {
      setRunningLoaded(true);
    }
  }, [user, activeMode]);

  // Refresh Running Battles on mount, mode change, publicGames change, liveMatches snapshot, and 12s heartbeat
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

  // Also refresh running battles when publicGames or userMatches snapshots change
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

    // Own open listing first, then newest first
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

  const dismissPersonalAnnouncement = async (id: string) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, "notifications", id), { read: true });
    } catch {}
  };

  const handleLogout = async () => {
    if (auth) await signOut(auth);
    setIsDrawerOpen(false);
    router.push("/");
  };

  const balanceValue = Number(profile?.balance ?? 0);
  const lockedValue = Number(profile?.lockedBalance ?? 0);
  const platformAnnouncements = platformSettings.announcements || [];
  const feeConfig = platformSettings.feeConfig;

  const drawerLinks = [
    { name: "Battles", href: "/dashboard", icon: Home },
    { name: "My Matches", href: "/matches", icon: Gamepad2 },
    { name: "Wallet", href: "/wallet", icon: Wallet },
    { name: "Referrals", href: "/referrals", icon: Gift },
    { name: "Profile", href: "/profile", icon: User },
    { name: "Rules & Guidelines", href: "/rules", icon: ScrollText },
    { name: "Announcements", href: "/announcements", icon: Megaphone, badge: unreadAnnouncements },
    { name: "Help & Support", href: "/support", icon: HelpCircle },
  ];

  const bottomTabs = [
    { name: "Home", href: "/dashboard", icon: Home },
    { name: "Wallet", href: "/wallet", icon: Wallet },
    { name: "Support", href: "/support", icon: Headphones },
    { name: "Profile", href: "/profile", icon: User },
  ];

  const theme = isOneKill
    ? {
        pageBg: "bg-[#000000]",
        headerBg: "bg-[#140E1D] border-[#49305F]",
        cardBg: "bg-[#140E1D] border-[#49305F] shadow-[0_0_20px_rgba(183,108,255,0.12)]",
        emptyCardBg: "bg-[#140E1D]/70 border-[#49305F]",
        divider: "border-[#49305F]/60",
        inputBg: "bg-[#000000] border-[#49305F] text-white placeholder-[#A7A0B2] focus:border-[#B76CFF]",
        primaryBtn: "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] hover:brightness-110 text-white",
        bellBtn: "bg-[#7E22CE] hover:bg-[#6B21A8]",
        bellBadgeBorder: "border-[#140E1D]",
        openPill: "bg-[#191124] border-[#B76CFF]/50 text-[#E0B3FF]",
        prizeText: "text-[#E0B3FF]",
        vsBadge: "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white",
        navBg: "bg-[#140E1D] border-[#49305F]",
        navActivePill: "bg-[#B76CFF]/20 text-[#E0B3FF]",
        navActiveText: "text-[#E0B3FF]",
        navInactive: "text-[#A7A0B2]",
        drawerBg: "bg-[#140E1D] border-[#49305F]",
        drawerBox: "bg-[#191124] border-[#49305F]",
        mutedText: "text-[#A7A0B2]",
      }
    : {
        pageBg: "bg-[#0f0f13]",
        headerBg: "bg-[#14141e]/95 border-white/10",
        cardBg: "bg-[#14141e] border-white/10 shadow-[0_4px_20px_rgba(0,0,0,0.4)]",
        emptyCardBg: "bg-[#14141e]/70 border-white/15",
        divider: "border-white/10",
        inputBg: "bg-[#0a0a0f] border-white/15 text-white placeholder-gray-500 focus:border-neon-cyan",
        primaryBtn: "bg-gradient-to-r from-neon-purple to-neon-pink hover:opacity-95 text-white",
        bellBtn: "bg-neon-purple hover:bg-[#8b3fd1]",
        bellBadgeBorder: "border-[#14141e]",
        openPill: "bg-neon-cyan/10 border-neon-cyan/40 text-neon-cyan",
        prizeText: "text-neon-cyan",
        vsBadge: "bg-gradient-to-r from-neon-purple to-neon-pink text-white",
        navBg: "bg-[#14141e]/95 border-white/10",
        navActivePill: "bg-neon-purple/20 text-neon-cyan",
        navActiveText: "text-neon-cyan",
        navInactive: "text-gray-400",
        drawerBg: "bg-[#14141e] border-white/10",
        drawerBox: "bg-[#0a0a0f] border-white/10",
        mutedText: "text-gray-400",
      };

  return (
    <div className={`flex-1 flex flex-col ${theme.pageBg} text-white min-h-dvh pb-[74px] transition-colors duration-300`}>
      {/* Exact Reference Sticky Header in KGF Ludo Theme */}
      <header className={`sticky top-0 z-30 border-b h-[54px] px-3.5 flex items-center justify-between gap-2 shrink-0 backdrop-blur-md ${theme.headerBg}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="p-1.5 -ml-1 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <Menu size={21} strokeWidth={2.2} />
          </button>
          <Link
            href="/dashboard"
            className="flex items-center shrink-0 rounded-md"
            title="KGF Ludo"
          >
            <BrandLogo
              priority
              sizes="72px"
              className="h-[34px] w-auto rounded-md"
            />
            <span className="sr-only">KGF Ludo</span>
          </Link>
        </div>

        {/* Right Header Pills: Bell (Announcements) + Balance + Locked Coins */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Link
            href="/announcements"
            aria-label={
              unreadAnnouncements > 0
                ? `Announcements (${unreadAnnouncements} unread)`
                : "Announcements"
            }
            title="Announcements"
            className={`relative w-[34px] h-[32px] rounded-[8px] ${theme.bellBtn} text-white flex items-center justify-center transition-colors shrink-0`}
          >
            <Bell size={16} strokeWidth={2.3} />
            <span
              className={`absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-neon-pink text-white text-[9px] font-bold flex items-center justify-center border-[1.5px] ${theme.bellBadgeBorder} leading-none`}
            >
              {unreadAnnouncements > 99 ? "99+" : unreadAnnouncements}
            </span>
          </Link>

          <Link
            href="/wallet?tab=deposit"
            title="Available Coins"
            className={`h-[32px] min-w-[46px] px-2.5 rounded-[8px] border text-white flex items-center justify-center gap-1.5 transition-colors shrink-0 ${
              balanceValue < 0
                ? "bg-rose-600/90 border-rose-400/50 hover:bg-rose-500"
                : isOneKill
                  ? "bg-[#191124] border-[#B76CFF]/50 hover:border-[#B76CFF] text-[#E0B3FF]"
                  : "bg-[#1a1a28] border-neon-cyan/40 hover:border-neon-cyan text-neon-cyan"
            }`}
          >
            <Wallet size={14} strokeWidth={2.3} />
            <span className="text-[12.5px] font-bold tabular-nums leading-none text-white">
              {balanceValue}
            </span>
          </Link>

          <Link
            href="/wallet?tab=withdraw"
            title="In-Match / Locked Coins"
            className={`h-[32px] min-w-[46px] px-2.5 rounded-[8px] border flex items-center justify-center gap-1.5 transition-colors shrink-0 ${
              isOneKill
                ? "bg-[#191124] border-[#49305F] hover:border-[#B76CFF] text-[#E0B3FF]"
                : "bg-emerald-500/15 border-emerald-400/40 hover:bg-emerald-500/25 text-emerald-300"
            }`}
          >
            <span className="w-[14px] h-[14px] rounded-full border-[1.5px] border-current flex items-center justify-center text-[9px] font-extrabold leading-none">
              ₹
            </span>
            <span className="text-[12.5px] font-bold tabular-nums leading-none text-white">
              {lockedValue}
            </span>
          </Link>
        </div>
      </header>

      {/* Main Scrollable Battle Feed */}
      <div className="flex-1 px-3.5 pt-2.5 pb-4">
        {/* Alert / Notice Banner Card */}
        <section aria-label="Notice and Announcements" className="space-y-2">
          {personalAnnouncements.map((item) => (
            <div
              key={item.id}
              className="bg-rose-950/35 border border-rose-500/40 rounded-[12px] px-3 py-2 flex items-start justify-between gap-2 text-rose-200"
            >
              <p className="text-[11px] leading-[1.45] font-semibold flex-1">
                ⚠️ {item.title}: {item.message} 🚨
              </p>
              <button
                type="button"
                onClick={() => void dismissPersonalAnnouncement(item.id)}
                aria-label="Dismiss announcement"
                className="p-0.5 text-rose-300/80 hover:text-white shrink-0"
              >
                <X size={14} />
              </button>
            </div>
          ))}

          {platformAnnouncements.length > 0 ? (
            platformAnnouncements.map((a) => (
              <div
                key={a.id}
                className="bg-rose-950/35 border border-rose-500/40 rounded-[12px] px-3 py-2.5 text-center"
              >
                <p className="text-[11px] leading-[1.45] font-semibold text-rose-200">
                  ⚠️ {a.text} 🚨
                </p>
              </div>
            ))
          ) : personalAnnouncements.length === 0 ? (
            <div className="bg-rose-950/35 border border-rose-500/40 rounded-[12px] px-3 py-2.5 text-center">
              <p className="text-[11px] leading-[1.45] font-semibold text-rose-200">
                ⚠️ सभी भाइयों से हाथ जोड़कर निवेदन है 🚨 किसी भी नकली एजेंट या फर्जी ग्रुप के नाम पर पैसे न दें। सभी मैच और डिपॉजिट केवल आधिकारिक <strong className="text-white">KGF Ludo</strong> वेबसाइट पर ही करें। 🚨
              </p>
            </div>
          ) : null}

          {balanceValue < 0 && (
            <div className="bg-rose-950/50 border border-rose-500/60 rounded-[12px] px-3 py-2 flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-rose-300">
                Negative Balance (Debt: ₹{Math.abs(balanceValue)}). Clear debt before paid matches.
              </p>
              <Link
                href="/wallet?tab=deposit"
                className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold shrink-0"
              >
                Clear Debt
              </Link>
            </div>
          )}
        </section>

        {/* Compact Game Mode Switcher (Left) + Rules Button (Right) */}
        <div className="flex items-center justify-between gap-2 mt-2.5">
          <div
            role="tablist"
            aria-label="Game Mode"
            className={`inline-flex items-center border rounded-[9px] p-0.5 ${theme.cardBg}`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isOneKill}
              onClick={() => setGameMode(GAME_MODES.CLASSIC)}
              className={`px-2.5 py-1 rounded-[7px] text-[11px] font-bold transition-colors ${
                !isOneKill
                  ? "bg-neon-cyan text-black"
                  : `${theme.mutedText} hover:text-white`
              }`}
            >
              Ludo Classic
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isOneKill}
              onClick={() => setGameMode(GAME_MODES.ONE_KILL)}
              className={`px-2.5 py-1 rounded-[7px] text-[11px] font-bold flex items-center gap-1 transition-colors ${
                isOneKill
                  ? "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white"
                  : `${theme.mutedText} hover:text-white`
              }`}
            >
              <Flame size={11} />
              <span>1 Kill</span>
            </button>
          </div>

          <Link
            href="/rules"
            aria-label="Rules and Guidelines"
            className={`inline-flex items-center gap-1.5 border rounded-[9px] px-2.5 py-1.5 text-[11px] font-bold shrink-0 transition-colors ${
              isOneKill
                ? "bg-[#140E1D] border-[#49305F] text-[#E0B3FF] hover:border-[#B76CFF]"
                : "bg-[#14141e] border-neon-purple/40 text-gray-200 hover:border-neon-cyan hover:text-neon-cyan"
            }`}
          >
            <ScrollText size={13} className={isOneKill ? "text-[#B76CFF]" : "text-neon-pink"} />
            <span>Rules</span>
          </Link>
        </div>

        {/* Exact Reference Match Amount Selector Card ("Enter Amount" + "SET") */}
        <form
          onSubmit={handleSetBattle}
          className={`border rounded-[14px] p-3.5 mt-2 ${theme.cardBg}`}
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
              className={`flex-1 min-w-0 h-[44px] rounded-[12px] border px-4 text-[14px] font-medium focus:outline-none ${theme.inputBg}`}
            />
            <button
              type="submit"
              disabled={isCreating}
              className={`h-[44px] px-7 rounded-[12px] disabled:opacity-60 font-bold text-[13px] tracking-wide uppercase shrink-0 flex items-center justify-center transition-all ${theme.primaryBtn}`}
            >
              {isCreating ? <Loader2 size={16} className="animate-spin" /> : "SET"}
            </button>
          </div>
        </form>

        {/* Compact Active Match Banner (if user already has an active joined match in this mode) */}
        {activeUserMatch && (
          <Link
            href={`/matches?mode=${activeMode}`}
            className={`mt-2.5 flex items-center justify-between gap-2 border rounded-[12px] px-3 py-2 transition-colors ${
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
              <span className="text-[12px] font-bold truncate text-white">
                Active Battle (₹{Number(activeUserMatch.entryAmount || 0).toLocaleString("en-IN")})
              </span>
            </div>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-extrabold shrink-0">
              Open Match <ChevronRight size={14} />
            </span>
          </Link>
        )}

        {/* Open Battles Section */}
        <section aria-label="Open Battles" className="mt-4">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h2 className="text-[15px] font-bold text-white flex items-center gap-2 leading-tight">
              <Swords size={17} className={isOneKill ? "text-[#B76CFF] shrink-0" : "text-neon-cyan shrink-0"} />
              <span>Open Battles</span>
            </h2>
            {isOneKill && (
              <span className="px-2 py-0.5 rounded-full bg-[#191124] border border-[#B76CFF]/50 text-[#E0B3FF] text-[10px] font-bold uppercase">
                1 Kill Mode
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            {!openGamesLoaded ? (
              <div className={`border rounded-[14px] px-3.5 py-6 flex items-center justify-center ${theme.cardBg}`}>
                <Loader2 size={20} className={`animate-spin ${isOneKill ? "text-[#B76CFF]" : "text-neon-cyan"}`} />
              </div>
            ) : openBattles.length > 0 ? (
              openBattles.map((game) => {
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
                    className={`border rounded-[14px] px-3.5 py-2.5 ${theme.cardBg}`}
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
                        <span className={`text-[9.5px] font-semibold uppercase tracking-wider shrink-0 ${theme.mutedText}`}>
                          FROM
                        </span>
                        <span className="text-[12px] font-bold text-white truncate max-w-[165px]">
                          {game.creatorName || "Player"}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 flex items-start justify-between gap-2">
                      <div>
                        <div className={`text-[9.5px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          ENTRY
                        </div>
                        <div className="flex items-center gap-1">
                          <CoinStackIcon className="w-[15px] h-[15px] shrink-0" isOneKill={isOneKill} />
                          <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                            ₹{entryAmount.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>

                      <div className="text-right">
                        <div className={`text-[9.5px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          PRIZE
                        </div>
                        <div className="flex items-center justify-end gap-1">
                          <PrizeTrophyIcon className="w-[14px] h-[14px] shrink-0" isOneKill={isOneKill} />
                          <span className={`text-[15px] font-extrabold tabular-nums leading-none ${theme.prizeText}`}>
                            ₹{winnerPrize.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-2 flex justify-end">
                      {isOwnGame ? (
                        <button
                          type="button"
                          onClick={() => handleCancelOwnBattle(game.id)}
                          disabled={cancellingId === game.id}
                          className="h-[30px] min-w-[78px] px-4 rounded-[8px] bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-[12px] font-bold leading-none flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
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
                          className={`h-[30px] min-w-[78px] px-6 rounded-[8px] text-[12.5px] font-bold leading-none flex items-center justify-center transition-all disabled:opacity-50 shrink-0 ${theme.primaryBtn}`}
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
              })
            ) : (
              <>
                <div className={`border border-dashed rounded-[12px] px-3 py-2 text-center ${theme.emptyCardBg}`}>
                  <p className={`text-[11.5px] font-semibold ${theme.mutedText}`}>
                    No live open battles in {isOneKill ? "1 Kill" : "Ludo Classic"} right now — enter an amount above &amp; tap SET.
                  </p>
                </div>

                {/* Unjoinable DEMO previews shown only when zero real open battles exist */}
                {DEMO_OPEN_BATTLES.map((demo) => {
                  const demoPrize = calculateMatchFee(demo.entryFee, 2, feeConfig).winnerPrize;
                  return (
                    <article
                      key={demo.id}
                      aria-label={`Demo Open Battle ${demo.entryFee}`}
                      className={`border rounded-[14px] px-3.5 py-2.5 opacity-85 ${theme.cardBg}`}
                    >
                      <div className={`flex items-center justify-between gap-2 pb-2 border-b ${theme.divider}`}>
                        <span className="inline-flex items-center gap-1 px-2 py-[2px] rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px] font-bold uppercase tracking-wide leading-none">
                          DEMO
                        </span>
                        <div className="flex items-baseline gap-1 min-w-0 text-right">
                          <span className={`text-[9.5px] font-semibold uppercase tracking-wider ${theme.mutedText}`}>
                            FROM
                          </span>
                          <span className="text-[12px] font-bold text-white">
                            {demo.creatorName}
                          </span>
                        </div>
                      </div>
                      <div className="pt-2 flex items-start justify-between gap-2">
                        <div>
                          <div className={`text-[9.5px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                            ENTRY
                          </div>
                          <div className="flex items-center gap-1">
                            <CoinStackIcon className="w-[15px] h-[15px]" isOneKill={isOneKill} />
                            <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                              ₹{demo.entryFee.toLocaleString("en-IN")}
                            </span>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className={`text-[9.5px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                            PRIZE
                          </div>
                          <div className="flex items-center justify-end gap-1">
                            <PrizeTrophyIcon className="w-[14px] h-[14px]" isOneKill={isOneKill} />
                            <span className={`text-[15px] font-extrabold tabular-nums leading-none ${theme.prizeText}`}>
                              ₹{demoPrize.toLocaleString("en-IN")}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          disabled
                          aria-disabled="true"
                          className="h-[30px] min-w-[78px] px-4 rounded-[8px] bg-white/5 border border-white/15 text-gray-400 text-[11px] font-bold leading-none cursor-not-allowed shrink-0"
                        >
                          DEMO
                        </button>
                      </div>
                    </article>
                  );
                })}
              </>
            )}
          </div>
        </section>

        {/* Running Battles Section (Max 10 Real Matches) */}
        <section aria-label="Running Battles" className="mt-5">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h2 className="text-[15px] font-bold text-white flex items-center gap-2 leading-tight">
              <Flame size={17} className={isOneKill ? "text-[#B76CFF] shrink-0" : "text-neon-pink shrink-0"} />
              <span>Running Battles</span>
            </h2>
          </div>

          <div className="space-y-2.5">
            {!runningLoaded ? (
              <div className={`border rounded-[14px] px-3.5 py-6 flex items-center justify-center ${theme.cardBg}`}>
                <Loader2 size={20} className={`animate-spin ${isOneKill ? "text-[#B76CFF]" : "text-neon-pink"}`} />
              </div>
            ) : runningBattles.length > 0 ? (
              runningBattles.slice(0, MAX_RUNNING_BATTLES).map((battle) => {
                const badgeStyle =
                  battle.badgeStatus === "CONFLICT"
                    ? {
                        wrap: "bg-rose-500/15 border-rose-400/40 text-rose-300",
                        dot: "bg-rose-400",
                      }
                    : battle.badgeStatus === "PENDING"
                      ? {
                          wrap: "bg-amber-500/15 border-amber-400/40 text-amber-300",
                          dot: "bg-amber-400",
                        }
                      : {
                          wrap: "bg-emerald-500/15 border-emerald-400/40 text-emerald-300",
                          dot: "bg-emerald-400",
                        };

                return (
                  <article
                    key={battle.id}
                    className={`border rounded-[14px] px-3.5 py-2.5 ${theme.cardBg}`}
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
                        <div className={`text-[9.5px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          ENTRY
                        </div>
                        <div className="flex items-center gap-1">
                          <CoinStackIcon className="w-[15px] h-[15px] shrink-0" isOneKill={isOneKill} />
                          <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                            ₹{battle.entryAmount.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>

                      <div className="text-right">
                        <div className={`text-[9.5px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                          PRIZE
                        </div>
                        <div className="flex items-center justify-end gap-1">
                          <PrizeTrophyIcon className="w-[14px] h-[14px] shrink-0" isOneKill={isOneKill} />
                          <span className={`text-[15px] font-extrabold tabular-nums leading-none ${theme.prizeText}`}>
                            ₹{battle.winnerPrize.toLocaleString("en-IN")}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2.5 flex items-center justify-between gap-2">
                      <div className="flex-1 min-w-0 flex items-center gap-2">
                        <PlayerAvatar
                          name={battle.playerAName}
                          avatarUrl={battle.playerAAvatar}
                          isOneKill={isOneKill}
                        />
                        <span className="text-[11.5px] font-medium text-gray-200 truncate">
                          {battle.playerAName}
                        </span>
                      </div>

                      <span className={`shrink-0 px-2 py-[3px] rounded-[6px] text-[10px] font-extrabold tracking-wider leading-none ${theme.vsBadge}`}>
                        VS
                      </span>

                      <div className="flex-1 min-w-0 flex items-center justify-end gap-2">
                        <span className="text-[11.5px] font-medium text-gray-200 truncate text-right">
                          {battle.playerBName}
                        </span>
                        <PlayerAvatar
                          name={battle.playerBName}
                          avatarUrl={battle.playerBAvatar}
                          isOneKill={isOneKill}
                        />
                      </div>
                    </div>
                  </article>
                );
              })
            ) : (
              <>
                <div className={`border border-dashed rounded-[12px] px-3 py-2 text-center ${theme.emptyCardBg}`}>
                  <p className={`text-[11.5px] font-semibold ${theme.mutedText}`}>
                    No running battles in {isOneKill ? "1 Kill" : "Ludo Classic"} right now.
                  </p>
                </div>

                {/* Unjoinable DEMO previews shown only when zero real running battles exist */}
                {DEMO_RUNNING_BATTLES.map((demo) => {
                  const demoPrize = calculateMatchFee(demo.entryAmount, 2, feeConfig).winnerPrize;
                  const isPending = demo.badgeStatus === "PENDING";
                  return (
                    <article
                      key={demo.id}
                      aria-label={`Demo Running Battle ${demo.entryAmount}`}
                      className={`border rounded-[14px] px-3.5 py-2.5 opacity-85 ${theme.cardBg}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-[2px] rounded-full border text-[10px] font-bold uppercase tracking-wide leading-none ${
                            isPending
                              ? "bg-amber-500/15 border-amber-400/40 text-amber-300"
                              : "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isPending ? "bg-amber-400" : "bg-emerald-400"
                            }`}
                          />
                          {demo.badgeStatus}
                        </span>
                        <span className="inline-flex items-center px-2 py-[2px] rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[9.5px] font-bold uppercase leading-none">
                          DEMO
                        </span>
                      </div>

                      <div className={`mt-2 pb-2.5 border-b ${theme.divider} flex items-center justify-between gap-2`}>
                        <div>
                          <div className={`text-[9.5px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                            ENTRY
                          </div>
                          <div className="flex items-center gap-1">
                            <CoinStackIcon className="w-[15px] h-[15px]" isOneKill={isOneKill} />
                            <span className="text-[15px] font-extrabold text-white tabular-nums leading-none">
                              ₹{demo.entryAmount.toLocaleString("en-IN")}
                            </span>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className={`text-[9.5px] font-bold uppercase tracking-wider leading-none mb-1 ${theme.mutedText}`}>
                            PRIZE
                          </div>
                          <div className="flex items-center justify-end gap-1">
                            <PrizeTrophyIcon className="w-[14px] h-[14px]" isOneKill={isOneKill} />
                            <span className={`text-[15px] font-extrabold tabular-nums leading-none ${theme.prizeText}`}>
                              ₹{demoPrize.toLocaleString("en-IN")}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-2.5 flex items-center justify-between gap-2">
                        <div className="flex-1 min-w-0 flex items-center gap-2">
                          <PlayerAvatar name={demo.playerAName} isOneKill={isOneKill} />
                          <span className="text-[11.5px] font-medium text-gray-200 truncate">
                            {demo.playerAName}
                          </span>
                        </div>
                        <span className={`shrink-0 px-2 py-[3px] rounded-[6px] text-[10px] font-extrabold tracking-wider leading-none ${theme.vsBadge}`}>
                          VS
                        </span>
                        <div className="flex-1 min-w-0 flex items-center justify-end gap-2">
                          <span className="text-[11.5px] font-medium text-gray-200 truncate text-right">
                            {demo.playerBName}
                          </span>
                          <PlayerAvatar name={demo.playerBName} isOneKill={isOneKill} />
                        </div>
                      </div>
                    </article>
                  );
                })}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Exact Reference Fixed Bottom Navigation Bar (4 Tabs: Home, Wallet, Support, Profile) */}
      <nav
        aria-label="Battle Screen Navigation"
        className={`fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[576px] z-40 border-t backdrop-blur-xl shadow-[0_-4px_20px_rgba(0,0,0,0.5)] pb-[env(safe-area-inset-bottom,0px)] ${theme.navBg}`}
      >
        <div className="grid grid-cols-4 h-[60px] items-center px-2">
          {bottomTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl transition-colors"
              >
                <span
                  className={`px-3 py-1 rounded-full flex items-center justify-center ${
                    isActive ? theme.navActivePill : theme.navInactive
                  }`}
                >
                  <Icon size={18} strokeWidth={isActive ? 2.4 : 2} />
                </span>
                <span
                  className={`text-[11px] leading-none ${
                    isActive
                      ? `font-bold ${theme.navActiveText}`
                      : `font-medium ${theme.navInactive}`
                  }`}
                >
                  {tab.name}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Slide-out Navigation Drawer */}
      {isDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex justify-center"
          onClick={() => setIsDrawerOpen(false)}
        >
          <div className="w-full max-w-[576px] relative h-full pointer-events-none">
            <aside
              aria-label="KGF Ludo Menu"
              className={`pointer-events-auto w-[272px] max-w-[82vw] h-full border-r shadow-2xl p-4 flex flex-col justify-between overflow-y-auto ${theme.drawerBg}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div>
                <div className={`flex items-center justify-between pb-3.5 mb-3.5 border-b ${theme.divider}`}>
                  <BrandLogo sizes="96px" className="h-9 w-auto rounded-md" />
                  <button
                    type="button"
                    onClick={() => setIsDrawerOpen(false)}
                    aria-label="Close navigation menu"
                    className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/10"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className={`rounded-xl border p-3 mb-4 ${theme.drawerBox}`}>
                  <p className={`text-[11px] font-medium ${theme.mutedText}`}>Signed in as</p>
                  <p className="text-[13px] font-bold text-white truncate mt-0.5">
                    {profile?.displayName || user?.email || "Player"}
                  </p>
                  <p
                    className={`text-[12px] font-bold mt-1 ${
                      balanceValue < 0 ? "text-rose-400" : theme.prizeText
                    }`}
                  >
                    Balance: ₹{balanceValue.toLocaleString("en-IN")}
                  </p>
                </div>

                <nav className="space-y-1">
                  {drawerLinks.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setIsDrawerOpen(false)}
                        className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-[13px] font-semibold transition-colors ${
                          active
                            ? theme.navActivePill
                            : "text-gray-300 hover:text-white hover:bg-white/5"
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon size={17} className="shrink-0" />
                          <span className="truncate">{item.name}</span>
                        </span>
                        {typeof item.badge === "number" && item.badge > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-neon-pink text-white text-[10px] font-bold">
                            {item.badge > 99 ? "99+" : item.badge}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </nav>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="mt-4 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 hover:bg-rose-500/25 font-bold text-[13px]"
              >
                <LogOut size={16} />
                <span>Log Out</span>
              </button>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
