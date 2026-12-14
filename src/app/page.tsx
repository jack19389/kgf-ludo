"use client";

import { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import BrandLogo from "@/components/BrandLogo";
import { Trophy, Zap, ShieldCheck, ChevronRight, X, Gamepad2, Flame, Swords, Send, ExternalLink, Lock, LogIn, UserPlus } from "lucide-react";

const Login = dynamic(() => import("@/components/Login"), {
  ssr: false,
  loading: () => (
    <div className="glass-card p-8 rounded-2xl border border-white/10 text-center space-y-4">
      <div className="w-24 h-16 rounded-xl bg-white/10 animate-pulse mx-auto" />
      <div className="h-6 w-40 rounded bg-white/10 animate-pulse mx-auto" />
      <div className="h-11 w-full rounded-lg bg-white/5 animate-pulse" />
      <div className="h-11 w-full rounded-lg bg-white/5 animate-pulse" />
    </div>
  ),
});
import { useSettings } from "@/providers/SettingsProvider";
import { useAuth } from "@/providers/AuthProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import { GAME_MODES, GameMode } from "@/lib/matches/constants";
import { sanitizeHtml } from "@/lib/utils/sanitize";

export default function Home() {
  const { landingSettings, telegramSupportUrl, telegramHandle } = useSettings();
  const { user, loading: authLoading } = useAuth();
  const { setGameMode } = useGameMode();
  const router = useRouter();
  const [showLogin, setShowLogin] = useState(false);
  const [showSupportLockModal, setShowSupportLockModal] = useState(false);
  const [tickerIndex, setTickerIndex] = useState(0);

  const winners = landingSettings.winnersTicker;

  useEffect(() => {
    if (typeof window !== "undefined" && !authLoading && !user) {
      const params = new URLSearchParams(window.location.search);
      const refCode = params.get("ref");
      if (refCode && refCode.trim()) {
        sessionStorage.setItem("kgf_referral_code", refCode.trim().toUpperCase());
        setShowLogin(true);
      } else if (params.get("login") === "1") {
        setShowLogin(true);
      }
    }
  }, [authLoading, user]);

  useEffect(() => {
    if (user && showSupportLockModal) {
      setShowSupportLockModal(false);
    }
  }, [user, showSupportLockModal]);

  useEffect(() => {
    if (winners.length === 0) return;
    const interval = setInterval(() => {
      setTickerIndex((prev) => (prev + 1) % winners.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [winners.length]);



  const handlePlayMode = (mode: GameMode) => {
    setGameMode(mode);
    if (user) {
      router.push(`/dashboard?mode=${mode}`);
    } else {
      setShowLogin(true);
    }
  };

  return (
    <main className="min-h-dvh flex flex-col relative overflow-x-clip bg-[#0a0a0f]">
      {/* Lightweight CSS Ambient Glows (GPU-friendly, zero JS animation overhead) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-24 w-[420px] h-[420px] sm:w-[620px] sm:h-[620px] rounded-full opacity-20"
        style={{ background: "radial-gradient(circle, rgba(157,78,221,0.55) 0%, rgba(157,78,221,0) 70%)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -right-24 w-[420px] h-[420px] sm:w-[620px] sm:h-[620px] rounded-full opacity-20"
        style={{ background: "radial-gradient(circle, rgba(255,0,127,0.45) 0%, rgba(255,0,127,0) 70%)" }}
      />

      {/* Header */}
      <header className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-4 flex justify-between items-center gap-3 z-10">
        <Link
          href="/"
          className="flex items-center shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-purple"
          aria-label="KGF Ludo Home"
        >
          <BrandLogo
            priority
            sizes="(max-width: 640px) 96px, (max-width: 1024px) 120px, 144px"
            className="h-11 sm:h-14 lg:h-[72px] w-auto rounded-xl"
          />
          <span className="sr-only">KGF Ludo</span>
        </Link>
        <button
          onClick={() => (user ? router.push("/dashboard") : setShowLogin(true))}
          className="px-5 sm:px-6 py-2 min-h-[44px] rounded-full border border-purple-400/60 text-[#d8b4fe] text-sm sm:text-base font-bold hover:bg-neon-purple hover:text-white transition-colors shadow-[0_0_15px_rgba(157,78,221,0.3)] shrink-0"
        >
          {user ? "Dashboard" : "Login"}
        </button>
      </header>

      {/* Hero Section */}
      <div className="flex-1 flex flex-col items-center justify-center text-center px-4 z-10 mt-6 md:mt-0">
        <div className="w-full max-w-4xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-full bg-white/5 border border-white/10 mb-6 sm:mb-8 backdrop-blur-sm">
            <span className="relative flex h-2.5 w-2.5 sm:h-3 sm:w-3 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 sm:h-3 sm:w-3 bg-green-500"></span>
            </span>
            <span className="text-xs sm:text-sm font-medium text-gray-300">
              {landingSettings?.activePlayers || "Over 50,000+ Active Players"}
            </span>
          </div>

          <h1
            className="text-[clamp(2.125rem,6vw+0.875rem,4.75rem)] font-black tracking-tight mb-4 sm:mb-6 leading-[1.1]"
            dangerouslySetInnerHTML={{
              __html: sanitizeHtml(
                landingSettings?.heroHeadline || "Play Ludo. <br/> <span class=\"text-transparent bg-clip-text bg-gradient-to-r from-neon-purple to-neon-pink\">Win Real Cash.</span>"
              )
            }}
          />

          <p className="text-base sm:text-xl md:text-2xl text-gray-400 max-w-2xl mx-auto mb-6 sm:mb-8 leading-relaxed px-2">
            {landingSettings?.heroSubhead || "Play Ludo Classic & 1 Goti (1 Kill) Ludo. 100% Secure, Instant Withdrawals, No Bots."}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 mb-7 sm:mb-9 px-2">
            <button
              type="button"
              onClick={() => handlePlayMode(GAME_MODES.CLASSIC)}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-full bg-neon-cyan/10 border border-neon-cyan/40 text-neon-cyan text-xs sm:text-sm font-bold hover:bg-neon-cyan/20 transition-colors"
            >
              <Gamepad2 size={15} />
              <span>Ludo Classic</span>
            </button>
            <button
              type="button"
              onClick={() => handlePlayMode(GAME_MODES.ONE_KILL)}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-full bg-[#140E1D] border border-[#B76CFF]/60 text-[#E0B3FF] text-xs sm:text-sm font-bold shadow-[0_0_18px_rgba(183,108,255,0.28)] hover:border-[#B76CFF] hover:bg-[#191124] transition-colors"
            >
              <Flame size={15} className="text-[#D946EF]" />
              <span>1 Goti / 1 Kill Ludo</span>
              <span className="px-1.5 py-0.5 rounded-full bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white text-[10px] font-black uppercase tracking-wider">
                Live
              </span>
            </button>
          </div>

          <button
            onClick={() => (user ? router.push("/dashboard") : setShowLogin(true))}
            className="group relative inline-flex items-center justify-center gap-2.5 sm:gap-3 px-7 sm:px-8 py-3.5 sm:py-4 min-h-[48px] bg-gradient-to-r from-neon-purple to-neon-pink rounded-full text-white font-bold text-base sm:text-xl shadow-[0_0_30px_rgba(255,0,127,0.5)] overflow-hidden hover:scale-[1.03] active:scale-[0.97] transition-transform"
          >
            <span className="relative z-10">Start Playing Now</span>
            <ChevronRight className="relative z-10 group-hover:translate-x-1 transition-transform" />
            <div className="absolute inset-0 bg-white/20 translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-out" />
          </button>
        </div>
      </div>

      {/* Live Winners Ticker */}
      <div className="w-full bg-[#14141e]/80 backdrop-blur-md border-y border-gray-800 py-3 px-4 z-10 overflow-hidden relative mt-10 sm:mt-16">
        <div className="absolute left-0 top-0 bottom-0 w-8 sm:w-20 bg-gradient-to-r from-[#0a0a0f] to-transparent z-20 pointer-events-none"></div>
        <div className="absolute right-0 top-0 bottom-0 w-8 sm:w-20 bg-gradient-to-l from-[#0a0a0f] to-transparent z-20 pointer-events-none"></div>
        <div className="flex justify-center items-center gap-2.5 sm:gap-4">
          <Trophy className="text-yellow-500 shrink-0" size={18} />
          {winners.length > 0 && (
            <p
              key={tickerIndex}
              className="text-neon-cyan text-xs sm:text-sm font-bold tracking-wide text-center animate-in fade-in duration-300"
            >
              🎉 {winners[tickerIndex]}
            </p>
          )}
        </div>
      </div>

      {/* Game Arena Modes Preview */}
      <div className="z-10 pt-12 sm:pt-20 px-4 max-w-5xl mx-auto w-full">
        <div className="text-center mb-8 sm:mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold mb-2 sm:mb-4 flex items-center justify-center gap-2.5 sm:gap-3">
            <Gamepad2 className="text-neon-cyan shrink-0" size={28} /> Game Arena Modes
          </h2>
          <p className="text-sm sm:text-base text-gray-400">Choose your favorite way to play and win.</p>
        </div>
        <div className="grid md:grid-cols-2 gap-6">
          {/* Ludo Classic Mode */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => handlePlayMode(GAME_MODES.CLASSIC)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handlePlayMode(GAME_MODES.CLASSIC);
              }
            }}
            className="glass-card p-5 sm:p-6 rounded-2xl border border-neon-cyan/50 bg-[#1a1a24] text-center shadow-[0_0_20px_rgba(0,245,212,0.15)] relative overflow-hidden group hover:-translate-y-1 transition-transform cursor-pointer flex flex-col"
          >
            <div className="absolute top-0 right-0 bg-neon-cyan text-black text-xs font-bold px-3 py-1 rounded-bl-lg z-10">ACTIVE</div>
            <div className="relative w-full h-48 mb-4 rounded-xl overflow-hidden border border-white/10">
              <Image
                src="/images/ludo_classic.webp"
                alt="Ludo Classic"
                fill
                priority
                fetchPriority="high"
                quality={72}
                sizes="(max-width: 768px) 360px, 460px"
                className="object-cover group-hover:scale-105 transition-transform duration-500"
              />
            </div>
            <h3 className="text-xl sm:text-2xl font-bold text-white mt-1">Ludo Classic</h3>
            <p className="text-sm sm:text-base text-gray-400 mt-2">Play the original 4-token strategic Ludo battle</p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
              <span className="px-2.5 py-1 rounded-full bg-neon-cyan/10 border border-neon-cyan/30 text-neon-cyan text-xs font-semibold">4 Tokens</span>
              <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-gray-300 text-xs font-semibold">Classic Rules</span>
            </div>
            <div className="mt-5 pt-2">
              <span className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 min-h-[44px] rounded-xl bg-neon-cyan/15 border border-neon-cyan/40 text-neon-cyan text-sm font-bold group-hover:bg-neon-cyan group-hover:text-black transition-colors">
                Play Ludo Classic <ChevronRight size={16} />
              </span>
            </div>
          </div>

          {/* 1 Goti Ludo (1 Kill) */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => handlePlayMode(GAME_MODES.ONE_KILL)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handlePlayMode(GAME_MODES.ONE_KILL);
              }
            }}
            className="p-5 sm:p-6 rounded-2xl border border-[#B76CFF]/60 bg-[#140E1D] text-center shadow-[0_0_26px_rgba(183,108,255,0.24)] relative overflow-hidden group hover:-translate-y-1 hover:border-[#B76CFF] transition-all cursor-pointer flex flex-col"
          >
            <div className="absolute top-0 right-0 bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white text-xs font-bold px-3 py-1 rounded-bl-lg z-10 shadow-md">
              LIVE • 1 KILL
            </div>
            <div className="relative w-full h-48 mb-4 rounded-xl overflow-hidden border border-[#49305F]">
              <Image
                src="/images/one_goti.webp"
                alt="1 Goti Ludo (1 Kill)"
                fill
                quality={72}
                sizes="(max-width: 768px) 360px, 460px"
                className="object-cover group-hover:scale-105 transition-transform duration-500"
              />
            </div>
            <h3 className="text-xl sm:text-2xl font-bold text-white mt-1 flex items-center justify-center gap-2">
              <span>1 Goti Ludo</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-[#191124] border border-[#49305F] text-[#E0B3FF] font-bold">
                1 Kill
              </span>
            </h3>
            <p className="text-sm sm:text-base text-[#A7A0B2] mt-2">First kill wins instantly — fast-paced single-token action</p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
              <span className="px-2.5 py-1 rounded-full bg-[#191124] border border-[#49305F] text-[#E0B3FF] text-xs font-semibold">1 Token</span>
              <span className="px-2.5 py-1 rounded-full bg-[#D946EF]/15 border border-[#D946EF]/40 text-[#E0B3FF] text-xs font-semibold">First Kill Wins</span>
            </div>
            <div className="mt-5 pt-2">
              <span className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white text-sm font-bold shadow-[0_0_18px_rgba(183,108,255,0.35)] group-hover:brightness-110 transition-all">
                Play 1 Goti Ludo <ChevronRight size={16} />
              </span>
            </div>
          </div>
        </div>

        {/* 1 Goti / 1 Kill Highlight Strip */}
        <div className="mt-6 rounded-2xl border border-[#49305F] bg-[#140E1D] p-5 sm:p-6 shadow-[0_0_24px_rgba(183,108,255,0.12)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#191124] border border-[#49305F] flex items-center justify-center text-[#B76CFF] shrink-0">
                <Swords size={18} />
              </div>
              <div className="text-left">
                <h3 className="text-base sm:text-lg font-bold text-white">Why Players Love 1 Goti / 1 Kill Ludo</h3>
                <p className="text-xs sm:text-sm text-[#A7A0B2]">Dedicated arena with strict mode separation & fair-play protection</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handlePlayMode(GAME_MODES.ONE_KILL)}
              className="px-4 py-2 min-h-[40px] rounded-xl bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white text-xs sm:text-sm font-bold shadow-[0_0_16px_rgba(183,108,255,0.3)] hover:brightness-110 transition-all shrink-0"
            >
              Enter 1 Goti Lobby
            </button>
          </div>
          <div className="grid sm:grid-cols-3 gap-3 text-left">
            <div className="rounded-xl bg-[#191124] border border-[#49305F]/80 p-3.5">
              <p className="text-xs font-bold text-[#E0B3FF] mb-1">Fast 1-Kill Matches</p>
              <p className="text-xs text-[#A7A0B2] leading-relaxed">No long 4-token waits — capture your opponent&apos;s goti once to win.</p>
            </div>
            <div className="rounded-xl bg-[#191124] border border-[#49305F]/80 p-3.5">
              <p className="text-xs font-bold text-[#E0B3FF] mb-1">Separate Lobby & History</p>
              <p className="text-xs text-[#A7A0B2] leading-relaxed">1 Kill games stay 100% separate from Ludo Classic listings and results.</p>
            </div>
            <div className="rounded-xl bg-[#191124] border border-[#49305F]/80 p-3.5">
              <p className="text-xs font-bold text-[#E0B3FF] mb-1">Anti-Cheat Enforcement</p>
              <p className="text-xs text-[#A7A0B2] leading-relaxed">Strict official 1 Kill room-code verification protects every match.</p>
            </div>
          </div>
        </div>
      </div>

      {/* How It Works */}
      <div className="z-10 py-12 sm:py-20 px-4 max-w-6xl mx-auto w-full">
        <div className="text-center mb-10 sm:mb-16">
          <h2 className="text-2xl sm:text-3xl font-bold mb-2 sm:mb-4">How It Works</h2>
          <p className="text-sm sm:text-base text-gray-400">Three simple steps to start winning.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-8">
          {[
            { icon: Zap, title: "Add Coins", desc: "Add coin and play" },
            { icon: ShieldCheck, title: "Play Match", desc: "Get a room code for Classic or 1 Goti (1 Kill) and play on the official LudoKing app." },
            { icon: Trophy, title: "Win & Withdraw", desc: "Update your result and withdraw winnings instantly to your bank." }
          ].map((feature, i) => (
            <div
              key={i}
              className="glass-card p-6 sm:p-8 rounded-2xl text-center neon-border hover:-translate-y-2 transition-transform duration-300"
            >
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mx-auto mb-5 sm:mb-6 shadow-[0_0_15px_rgba(255,255,255,0.05)]">
                <feature.icon size={28} className={i === 0 ? "text-neon-cyan" : i === 1 ? "text-neon-purple" : "text-neon-pink"} />
              </div>
              <h3 className="text-lg sm:text-xl font-bold mb-2 sm:mb-3">{feature.title}</h3>
              <p className="text-sm sm:text-base text-gray-400 leading-relaxed">{feature.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Contact Admin Support */}
      <div className="z-10 pb-12 sm:pb-16 px-4 max-w-5xl mx-auto w-full">
        <div className="rounded-2xl border border-[#229ED9]/45 bg-[#0f1823]/90 p-5 sm:p-7 shadow-[0_0_26px_rgba(34,158,217,0.16)] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-start gap-3.5 text-left">
            <div className="w-11 h-11 rounded-xl bg-[#229ED9]/15 border border-[#229ED9]/40 flex items-center justify-center text-[#38bdf8] shrink-0">
              {user ? <Send size={21} /> : <Lock size={20} />}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg sm:text-xl font-bold text-white">
                  Need Help? Contact Admin Support
                </h3>
                {!user && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[11px] font-bold uppercase tracking-wider">
                    <Lock size={11} aria-hidden="true" />
                    Login Required
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-gray-300 mt-1 leading-relaxed">
                {user
                  ? `Message our Admin team directly on Telegram (${telegramHandle}) for instant support on matches, deposits, or withdrawals.`
                  : "Sign in to your KGF Ludo account to contact Admin Support on Telegram or open the Support Desk."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
            {user ? (
              <>
                <a
                  href={telegramSupportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white text-sm font-bold shadow-[0_0_18px_rgba(3,105,161,0.38)] transition-colors whitespace-nowrap"
                >
                  <Send size={15} /> Telegram Support <ExternalLink size={14} />
                </a>
                <Link
                  href="/support"
                  className="inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Support Desk
                </Link>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setShowSupportLockModal(true)}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0369a1] hover:bg-[#075985] text-white text-sm font-bold shadow-[0_0_18px_rgba(3,105,161,0.38)] transition-colors whitespace-nowrap"
                >
                  <Lock size={14} aria-hidden="true" /> Admin Support
                </button>
                <button
                  type="button"
                  onClick={() => setShowSupportLockModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Lock size={13} aria-hidden="true" /> Support Desk
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer className="z-10 border-t border-gray-800 bg-[#0f0f13] px-4 pt-8 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] text-center text-gray-400 text-xs sm:text-sm">
        <div className="flex justify-center mb-4">
          <Link href="/" aria-label="KGF Ludo" className="inline-flex rounded-xl">
            <BrandLogo
              sizes="120px"
              className="h-12 sm:h-14 w-auto rounded-xl"
            />
          </Link>
        </div>
        <div className="flex justify-center gap-4 sm:gap-6 mb-4 flex-wrap items-center">
          <a href="#" className="hover:text-white transition-colors py-1">Terms of Service</a>
          <a href="#" className="hover:text-white transition-colors py-1">Privacy Policy</a>
          <a href="#" className="hover:text-white transition-colors py-1">Responsible Gaming</a>
          {user ? (
            <>
              <Link href="/support" className="hover:text-neon-cyan transition-colors font-semibold py-1">Contact Support 24/7</Link>
              <a
                href={telegramSupportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sky-300 hover:text-white transition-colors font-bold py-1"
              >
                <Send size={13} /> Chat on Telegram
              </a>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowSupportLockModal(true)}
              className="inline-flex items-center gap-1.5 text-sky-300 hover:text-white transition-colors font-bold py-1"
            >
              <Lock size={12} aria-hidden="true" />
              <span>Admin Support</span>
              <span className="text-[11px] font-semibold text-amber-200">(Login Required)</span>
            </button>
          )}
        </div>
        <p>© 2026 KGF Ludo. All rights reserved.</p>
      </footer>

      {/* Login Required Popup for Admin Support */}
      {showSupportLockModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="support-lock-title"
          onClick={() => setShowSupportLockModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md glass-card p-6 sm:p-7 rounded-2xl border border-neon-purple/45 bg-[#12121c] shadow-[0_0_32px_rgba(157,78,221,0.28)] text-center"
          >
            <button
              type="button"
              onClick={() => setShowSupportLockModal(false)}
              aria-label="Close popup"
              className="absolute top-3 right-3 min-w-[40px] min-h-[40px] flex items-center justify-center text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 rounded-full transition-colors"
            >
              <X size={18} />
            </button>
            <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300 mx-auto mb-4 shadow-[0_0_20px_rgba(245,158,11,0.2)]">
              <Lock size={26} />
            </div>
            <h3 id="support-lock-title" className="text-xl font-extrabold text-white mb-2">
              Login Required
            </h3>
            <p className="text-sm text-gray-300 leading-relaxed mb-6">
              Please log in or create an account to contact Admin Support.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowSupportLockModal(false);
                  setShowLogin(true);
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-gradient-to-r from-neon-purple to-neon-pink text-white text-sm font-bold hover:opacity-95 transition-opacity shadow-[0_0_18px_rgba(157,78,221,0.35)]"
              >
                <LogIn size={16} /> Login
              </button>
              <Link
                href="/register?mode=register"
                onClick={() => setShowSupportLockModal(false)}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-white text-sm font-bold transition-colors"
              >
                <UserPlus size={16} /> Sign Up
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Login Modal */}
      {showLogin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] bg-black/80 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
        >
          <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl">
            <button
              type="button"
              onClick={() => setShowLogin(false)}
              aria-label="Close login modal"
              className="absolute top-3 right-3 z-20 min-w-[44px] min-h-[44px] flex items-center justify-center text-white hover:text-neon-pink transition-colors bg-white/10 hover:bg-white/20 p-2 rounded-full"
            >
              <X size={20} />
            </button>
            <Login />
          </div>
        </div>
      )}
    </main>
  );
}
