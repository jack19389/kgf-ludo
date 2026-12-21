"use client";

import { useAuth } from "@/providers/AuthProvider";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Plus, Minus, AlertCircle, Gamepad2, Gift, ChevronRight, Flame, Megaphone, X, Bell } from "lucide-react";
import { useSettings } from "@/providers/SettingsProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import { useUnreadAnnouncements } from "@/lib/hooks/useUnreadNotifications";
import { db } from "@/lib/firebase/config";
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc, where } from "firebase/firestore";
import { GAME_MODES, OPEN_PUBLIC_GAME_STATUSES, isRecordInGameMode } from "@/lib/matches/constants";
import BrandLogo from "@/components/BrandLogo";

const LudoClassicSection = dynamic(() => import("./components/LudoClassicSection"), {
  loading: () => (
    <div className="glass-card border-2 border-white/10 rounded-xl sm:rounded-2xl p-4 sm:p-6 space-y-4 animate-pulse">
      <div className="h-10 w-48 bg-white/10 rounded-lg" />
      <div className="h-28 w-full bg-white/5 rounded-xl" />
      <div className="h-36 w-full bg-white/5 rounded-xl" />
    </div>
  ),
});

const LiveMatchesSection = dynamic(() => import("./components/LiveMatchesSection"), {
  loading: () => (
    <div className="glass-card border border-white/10 rounded-2xl p-4 sm:p-6 space-y-3 animate-pulse">
      <div className="h-6 w-40 bg-white/10 rounded" />
      <div className="h-24 w-full bg-white/5 rounded-xl" />
    </div>
  ),
});

export default function Dashboard() {
  const { user, profile, loading } = useAuth();
  const { platformSettings, referralSettings } = useSettings();
  const { gameMode, setGameMode, isOneKillMode } = useGameMode();
  const unreadAnnouncements = useUnreadAnnouncements(user?.uid);
  const router = useRouter();
  const [isLobbyOpen, setIsLobbyOpen] = useState(false);
  const classicSectionRef = useRef<HTMLDivElement | null>(null);
  const referralCommission = referralSettings?.commissionPercentage ?? 2;

  useEffect(() => {
    if (!loading && !user) {
      router.push("/");
    }
  }, [user, loading, router]);

  // Mock live players counter
  const [livePlayers, setLivePlayers] = useState(1452);
  const [openModeCounts, setOpenModeCounts] = useState<{ CLASSIC: number; ONE_KILL: number }>({
    CLASSIC: 0,
    ONE_KILL: 0,
  });
  const [personalAnnouncements, setPersonalAnnouncements] = useState<
    { id: string; title: string; message: string; createdAt: number }[]
  >([]);

  useEffect(() => {
    const interval = setInterval(() => {
      setLivePlayers((prev) => prev + Math.floor(Math.random() * 5) - 2);
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!db || !user) return;
    const q = query(
      collection(db, "publicGames"),
      where("status", "in", OPEN_PUBLIC_GAME_STATUSES)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const now = Date.now();
        let classic = 0;
        let oneKill = 0;
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.joinedBy) return;
          if (data.expiresAt && Number(data.expiresAt) <= now) return;
          if (isRecordInGameMode(data, GAME_MODES.ONE_KILL)) {
            oneKill += 1;
          } else if (isRecordInGameMode(data, GAME_MODES.CLASSIC)) {
            classic += 1;
          }
        });
        setOpenModeCounts({ CLASSIC: classic, ONE_KILL: oneKill });
      },
      () => { }
    );
    return () => unsub();
  }, [user]);

  useEffect(() => {
    if (!db || !user?.uid) {
      setPersonalAnnouncements([]);
      return;
    }
    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      orderBy("createdAt", "desc"),
      limit(25)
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
      () => { }
    );
    return () => unsub();
  }, [user?.uid]);

  const dismissPersonalAnnouncement = async (id: string) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, "notifications", id), { read: true });
    } catch {
      // Non-critical
    }
  };

  const handleSelectGameMode = (targetMode: typeof GAME_MODES.CLASSIC | typeof GAME_MODES.ONE_KILL) => {
    if (gameMode === targetMode) {
      setIsLobbyOpen((prev) => {
        const next = !prev;
        if (next) {
          requestAnimationFrame(() => {
            classicSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          });
        }
        return next;
      });
    } else {
      setGameMode(targetMode);
      setIsLobbyOpen(true);
      requestAnimationFrame(() => {
        classicSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  };

  if (loading || !profile) {
    return (
      <div className="flex items-center justify-center h-[80vh]">
        <div className="w-12 h-12 border-4 border-neon-purple border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  const matchPrices = platformSettings.matchPricing;

  return (
    <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Header Profile Section */}
      <div className="flex flex-col md:flex-row gap-4 sm:gap-6 items-start md:items-center justify-between">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <Link href="/dashboard" className="hidden md:flex items-center shrink-0 rounded-xl" title="KGF Ludo">
            <BrandLogo
              priority
              sizes="120px"
              className="h-12 lg:h-14 w-auto rounded-xl"
            />
          </Link>
          <div className="hidden md:block h-9 w-px bg-white/10 shrink-0" aria-hidden="true" />
          <div
            className={`w-12 h-12 sm:w-16 sm:h-16 rounded-full bg-gradient-to-tr p-0.5 sm:p-1 shrink-0 ${isOneKillMode ? "from-[#7E22CE] to-[#C026D3]" : "from-neon-purple to-neon-pink"
              }`}
          >
            <div className="w-full h-full bg-[#14141e] rounded-full flex items-center justify-center text-lg sm:text-2xl font-bold">
              {profile.displayName?.charAt(0) || "U"}
            </div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg sm:text-2xl font-bold truncate">
                {profile.displayName}
              </h2>
              {isOneKillMode && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#191124] border border-[#B76CFF]/60 text-[10px] font-extrabold text-[#E0B3FF] uppercase">
                  <Flame size={11} className="text-[#B76CFF]" /> 1 Kill Theme
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
              <p className="text-gray-400 text-xs sm:text-sm">Online • {livePlayers} in Arena</p>
            </div>
          </div>
        </div>

        {/* Announcement Notification Button (Left of Coin Bar on Tablet/Laptop) + Rules Button + Balance Card */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3 w-full md:w-auto">
          <Link
            href="/rules"
            aria-label="Rules and Guidelines"
            title="Rules & Guidelines"
            className={`inline-flex items-center justify-center gap-1.5 h-11 sm:h-12 px-3.5 sm:px-4 rounded-2xl border font-bold text-xs sm:text-sm transition-all active:scale-95 shrink-0 ${
              isOneKillMode
                ? "bg-[#140E1D] border-[#49305F] text-[#E0B3FF] hover:border-[#B76CFF] shadow-[0_0_18px_rgba(183,108,255,0.16)]"
                : "bg-[#14141e] border-neon-purple/35 text-white hover:border-neon-cyan hover:text-neon-cyan shadow-[0_0_15px_rgba(157,78,221,0.12)]"
            }`}
          >
            <span aria-hidden="true">📜</span>
            <span>Rules</span>
          </Link>
          <Link
            href="/announcements"
            aria-label={
              unreadAnnouncements > 0
                ? `Announcements (${unreadAnnouncements} unread)`
                : "Announcements"
            }
            title="Announcements"
            className={`hidden md:inline-flex relative items-center justify-center w-12 h-12 rounded-2xl border transition-all active:scale-95 shrink-0 ${isOneKillMode
              ? "bg-[#140E1D] border-[#49305F] text-[#E0B3FF] hover:border-[#B76CFF] shadow-[0_0_18px_rgba(183,108,255,0.16)]"
              : "bg-[#14141e] border-neon-cyan/25 text-neon-cyan hover:border-neon-cyan/60 shadow-[0_0_15px_rgba(0,245,212,0.08)]"
              }`}
          >
            <Bell size={20} />
            {unreadAnnouncements > 0 && (
              <span
                className={`absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full text-[10px] font-black flex items-center justify-center border-2 border-[#0f0f13] ${isOneKillMode ? "bg-[#D946EF] text-white" : "bg-neon-pink text-white"
                  }`}
              >
                {unreadAnnouncements > 99 ? "99+" : unreadAnnouncements}
              </span>
            )}
          </Link>

          <div
            className={`glass-card p-3.5 sm:p-4 flex items-center justify-between flex-1 md:w-auto gap-4 border ${Number(profile.balance || 0) < 0
              ? "border-rose-500/60 bg-rose-950/25 shadow-[0_0_20px_rgba(244,63,94,0.2)]"
              : isOneKillMode
                ? "border-[#49305F] bg-[#140E1D] shadow-[0_0_20px_rgba(183,108,255,0.16)]"
                : "border-neon-cyan/20 shadow-[0_0_15px_rgba(0,245,212,0.08)]"
              }`}
          >
            <div>
              <p className="text-gray-400 text-xs sm:text-sm font-medium">
                {Number(profile.balance || 0) < 0 ? "Wallet Balance" : "Available Coins"}
              </p>
              <p
                className={`text-2xl sm:text-3xl font-extrabold ${Number(profile.balance || 0) < 0
                  ? "text-rose-400 drop-shadow-[0_0_8px_rgba(244,63,94,0.45)]"
                  : isOneKillMode
                    ? "text-[#E0B3FF] drop-shadow-[0_0_8px_rgba(183,108,255,0.45)]"
                    : "text-neon-cyan drop-shadow-[0_0_8px_rgba(0,245,212,0.5)]"
                  }`}
              >
                🪙 {profile.balance ?? 0}
              </p>
              {Number(profile.balance || 0) < 0 && (
                <p className="text-[11px] font-bold text-rose-300 mt-0.5">
                  Outstanding Debt: 🪙 {Math.abs(Number(profile.balance || 0))}
                </p>
              )}
            </div>
            <div className="flex gap-2.5 sm:gap-3 shrink-0">
              <Link
                href="/wallet?tab=withdraw"
                className={`bg-[#14141e] border p-2.5 sm:p-3 min-w-[44px] min-h-[44px] rounded-xl transition-colors flex items-center justify-center active:scale-95 ${isOneKillMode
                  ? "border-[#49305F] bg-[#191124] text-[#E0B3FF] hover:border-[#B76CFF] hover:text-white"
                  : "border-neon-purple/60 text-neon-purple hover:bg-neon-purple/10"
                  }`}
                title="Withdraw Coins"
                aria-label="Withdraw Coins"
              >
                <Minus size={20} className="sm:w-6 sm:h-6" />
              </Link>
              <Link
                href="/wallet?tab=deposit"
                className={`bg-gradient-to-r p-2.5 sm:p-3 min-w-[44px] min-h-[44px] rounded-xl hover:opacity-90 transition-opacity text-white flex items-center justify-center active:scale-95 ${isOneKillMode
                  ? "from-[#7E22CE] to-[#C026D3] shadow-[0_0_14px_rgba(183,108,255,0.35)]"
                  : "from-neon-purple to-neon-pink shadow-[0_0_12px_rgba(255,0,127,0.4)]"
                  }`}
                title="Add Coins"
                aria-label="Add Coins"
              >
                <Plus size={20} className="sm:w-6 sm:h-6" />
              </Link>
            </div>
          </div>
        </div>
      </div>

      {Number(profile.balance || 0) < 0 && (
        <div className="rounded-xl border border-rose-500/50 bg-rose-950/30 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-extrabold text-rose-300">
              Negative Coin Balance — Outstanding Debt: 🪙 {Math.abs(Number(profile.balance || 0))}
            </p>
            <p className="text-xs text-rose-100/80">
              Your wallet has a penalty debt of 🪙 {Math.abs(Number(profile.balance || 0))} (Available balance: 🪙 0). Paid match entry and withdrawals are locked until cleared. Deposits, refunds, or winnings will recover this debt first.
            </p>
          </div>
          <Link
            href="/wallet?tab=deposit"
            className="shrink-0 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold text-center transition-colors"
          >
            Deposit to Clear Debt
          </Link>
        </div>
      )}

      {/* Announcements (Personal + Global) */}
      {(personalAnnouncements.length > 0 || (platformSettings.announcements && platformSettings.announcements.length > 0)) && (
        <div className="space-y-3">
          {personalAnnouncements.map((item) => (
            <div
              key={item.id}
              className={`border rounded-xl p-3.5 sm:p-4 flex items-start justify-between gap-3 ${isOneKillMode
                ? "bg-[#140E1D] border-[#B76CFF]/60 shadow-[0_0_18px_rgba(183,108,255,0.16)]"
                : "bg-neon-cyan/10 border-neon-cyan/40"
                }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <Megaphone
                  className={`shrink-0 mt-0.5 ${isOneKillMode ? "text-[#E0B3FF]" : "text-neon-cyan"}`}
                  size={18}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-semibold text-white text-sm sm:text-base">{item.title}</h4>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isOneKillMode
                        ? "bg-[#191124] border border-[#B76CFF]/50 text-[#E0B3FF]"
                        : "bg-neon-cyan/20 text-neon-cyan"
                        }`}
                    >
                      Personal Message
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-gray-200 mt-1 break-words">{item.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void dismissPersonalAnnouncement(item.id)}
                aria-label="Mark announcement as read"
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                title="Mark as read"
              >
                <X size={16} />
              </button>
            </div>
          ))}
          {platformSettings.announcements?.map((announcement) => (
            <div
              key={announcement.id}
              className="bg-yellow-500/10 border border-yellow-500/30 rounded-xl p-3.5 sm:p-4 flex items-start gap-3"
            >
              <AlertCircle className="text-yellow-500 shrink-0 mt-0.5" size={18} />
              <div>
                <h4 className="font-semibold text-yellow-500 text-sm sm:text-base">Announcement</h4>
                <p className="text-xs sm:text-sm text-yellow-500/80 mt-1">{announcement.text}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Game Arena Modes */}
      <div>
        <h3 className="text-lg sm:text-xl font-bold mb-3 sm:mb-4 flex items-center gap-2">
          {isOneKillMode ? (
            <Flame className="text-[#B76CFF]" size={20} />
          ) : (
            <Gamepad2 className="text-neon-cyan" size={20} />
          )}{" "}
          Game Arena Mode
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:gap-5 max-w-3xl">
          {/* Ludo Classic Mode Tab/Button */}
          <button
            type="button"
            onClick={() => handleSelectGameMode(GAME_MODES.CLASSIC)}
            aria-expanded={gameMode === GAME_MODES.CLASSIC && isLobbyOpen}
            className={`glass-card px-3 pt-6 pb-3.5 sm:px-4 sm:pt-7 sm:pb-4 rounded-xl border-2 text-center cursor-pointer relative overflow-hidden active:scale-98 transition-all min-h-[92px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan ${gameMode === GAME_MODES.CLASSIC
              ? "border-neon-cyan bg-[#1c2330] shadow-[0_0_24px_rgba(0,245,212,0.28)]"
              : "border-neon-cyan/35 bg-[#1a1a24]/80 hover:border-neon-cyan opacity-85 hover:opacity-100"
              }`}
          >
            <div className="absolute top-0 right-0 bg-neon-cyan text-black text-[10px] font-bold px-2.5 py-0.5 rounded-bl-lg">
              {gameMode === GAME_MODES.CLASSIC
                ? isLobbyOpen
                  ? "OPEN"
                  : "SELECTED"
                : "CLASSIC"}
            </div>
            <h4 className="font-bold text-white text-[13px] sm:text-base leading-snug">Ludo Classic</h4>
            <p className="text-[11px] sm:text-xs text-neon-cyan/90 font-medium mt-1 flex items-center justify-center gap-1 leading-tight">
              <span>
                {gameMode === GAME_MODES.CLASSIC && isLobbyOpen
                  ? "Lobby sections open"
                  : `${openModeCounts.CLASSIC} Open • Classic`}
              </span>
              <ChevronRight
                size={12}
                className={`transition-transform shrink-0 ${gameMode === GAME_MODES.CLASSIC && isLobbyOpen ? "rotate-90" : ""
                  }`}
              />
            </p>
          </button>

          {/* 1 Goti Ludo / 1 Kill Ludo Mode Tab/Button */}
          <button
            type="button"
            onClick={() => handleSelectGameMode(GAME_MODES.ONE_KILL)}
            aria-expanded={gameMode === GAME_MODES.ONE_KILL && isLobbyOpen}
            className={`glass-card px-3 pt-6 pb-3.5 sm:px-4 sm:pt-7 sm:pb-4 rounded-xl border-2 text-center cursor-pointer relative overflow-hidden active:scale-98 transition-all min-h-[92px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B76CFF] ${gameMode === GAME_MODES.ONE_KILL
              ? "border-[#B76CFF] bg-[#140E1D] shadow-[0_0_24px_rgba(183,108,255,0.28)]"
              : "border-[#49305F] bg-[#191124] hover:border-[#B76CFF] shadow-[0_0_16px_rgba(183,108,255,0.14)]"
              }`}
          >
            <div className="absolute top-0 right-0 bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-bl-lg">
              {gameMode === GAME_MODES.ONE_KILL
                ? isLobbyOpen
                  ? "OPEN"
                  : "ACTIVE"
                : "1 KILL"}
            </div>
            <h4 className="font-bold text-white text-[13px] sm:text-base leading-snug flex items-center justify-center gap-1.5">
              <Flame size={15} className="text-[#B76CFF] shrink-0" /> <span>1 Goti / 1 Kill</span>
            </h4>
            <p className="text-[11px] sm:text-xs text-[#E0B3FF] font-medium mt-1 flex items-center justify-center gap-1 leading-tight">
              <span>
                {gameMode === GAME_MODES.ONE_KILL && isLobbyOpen
                  ? "1 Kill lobby open"
                  : `${openModeCounts.ONE_KILL} Open • 1 Kill`}
              </span>
              <ChevronRight
                size={12}
                className={`transition-transform shrink-0 ${gameMode === GAME_MODES.ONE_KILL && isLobbyOpen ? "rotate-90" : ""
                  }`}
              />
            </p>
          </button>
        </div>
      </div>

      {/* Dedicated Mode Hub (Quick Play, Live Public Games & My Games shown together for active mode) */}
      <div ref={classicSectionRef}>
        {isLobbyOpen && (
          <LudoClassicSection
            key={gameMode}
            gameMode={gameMode}
            matchPrices={matchPrices}
            onClose={() => setIsLobbyOpen(false)}
          />
        )}
      </div>

      {/* Real-Time Live Matches Feed (Max 10 newest active matches) */}
      <LiveMatchesSection
        isOneKillTheme={isOneKillMode}
        onPlayNow={() => {
          setIsLobbyOpen(true);
          requestAnimationFrame(() => {
            classicSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          });
        }}
      />

      {/* Refer a Friend Banner */}
      {referralSettings?.enabled !== false && (
        <Link
          href="/referrals"
          className="block group"
          aria-label={`Get ${referralCommission}% Referral - Go to Referral Section`}
        >
          <div
            className={`bg-gradient-to-r rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 transition-all cursor-pointer active:scale-[0.99] ${isOneKillMode
              ? "from-[#140E1D] to-[#191124] border border-[#49305F] group-hover:border-[#B76CFF] shadow-[0_0_22px_rgba(183,108,255,0.16)]"
              : "from-neon-purple/20 to-neon-pink/20 border border-neon-pink/30 group-hover:border-neon-pink/60 shadow-[0_0_20px_rgba(236,72,153,0.1)] group-hover:shadow-[0_0_25px_rgba(236,72,153,0.25)]"
              }`}
          >
            <div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider mb-2 ${isOneKillMode
                  ? "bg-[#191124] border border-[#B76CFF]/50 text-[#E0B3FF]"
                  : "bg-neon-pink/15 border border-neon-pink/30 text-neon-pink"
                  }`}
              >
                <Gift size={12} /> {referralCommission}% Lifetime Referral
              </span>
              <h3
                className={`text-lg sm:text-xl font-bold text-white mb-1 transition-colors ${isOneKillMode ? "group-hover:text-[#E0B3FF]" : "group-hover:text-neon-cyan"
                  }`}
              >
                Refer a Friend, Get {referralCommission}% Referral!
              </h3>
              <p className="text-gray-300 text-xs sm:text-sm">
                Invite your friends to KGF Ludo and earn {referralCommission}% commission on every
                winning profit they make.
              </p>
            </div>
            <span
              className={`w-full sm:w-auto whitespace-nowrap px-6 py-2.5 sm:py-3 text-white font-bold text-xs sm:text-sm rounded-lg transition-colors text-center flex items-center justify-center gap-2 shrink-0 ${isOneKillMode
                ? "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] group-hover:brightness-110 shadow-[0_0_15px_rgba(183,108,255,0.32)]"
                : "bg-neon-pink group-hover:bg-pink-600 shadow-[0_0_15px_rgba(236,72,153,0.4)]"
                }`}
            >
              Get {referralCommission}% Referral{" "}
              <ChevronRight
                size={16}
                className="group-hover:translate-x-0.5 transition-transform"
              />
            </span>
          </div>
        </Link>
      )}
    </div>
  );
}
