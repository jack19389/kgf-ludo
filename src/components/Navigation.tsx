"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Home,
  Wallet,
  Gamepad2,
  User,
  LogOut,
  Menu,
  X,
  Gift,
  HelpCircle,
  Megaphone,
  Flame,
  Bell,
  ScrollText,
} from "lucide-react";
import { auth } from "@/lib/firebase/config";
import { signOut } from "firebase/auth";
import { useAuth } from "@/providers/AuthProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import {
  useUnreadAnnouncements,
} from "@/lib/hooks/useUnreadNotifications";
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import BrandLogo from "@/components/BrandLogo";

export default function Navigation() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile } = useAuth();
  const { isOneKillMode } = useGameMode();
  const unreadAnnouncements = useUnreadAnnouncements(user?.uid);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Don't render navigation on the main landing page if not logged in
  if (pathname === "/" && !user) return null;

  const handleLogout = async () => {
    if (auth) await signOut(auth);
    setIsMobileMenuOpen(false);
    router.push("/");
  };

  const navItems = [
    { name: "Dashboard", shortName: "Home", href: "/dashboard", icon: Home },
    { name: "Matches", shortName: "Matches", href: "/matches", icon: Gamepad2 },
    { name: "Wallet", shortName: "Wallet", href: "/wallet", icon: Wallet },
    { name: "Referrals", shortName: "Refer", href: "/referrals", icon: Gift },
    { name: "Profile", shortName: "Profile", href: "/profile", icon: User },
  ];

  const utilityItems = [
    { name: "Rules & Guidelines", shortName: "Rules", href: "/rules", icon: ScrollText },
    { name: "Help & Support", shortName: "Support", href: "/support", icon: HelpCircle },
    { name: "Announcements", shortName: "News", href: "/announcements", icon: Megaphone },
  ];

  return (
    <>
      {/* Laptop / Desktop Full Sidebar (>= 1024px) */}
      <aside
        className={`hidden lg:flex flex-col w-64 h-dvh fixed kgf-sidebar border-r p-6 z-50 transition-colors duration-300 ${isOneKillMode ? "border-[#49305F] bg-[#140E1D]" : "border-gray-800"
          }`}
      >
        <div className="mb-8 flex items-center justify-between gap-2">
          <Link href="/dashboard" className="min-w-0 flex items-center rounded-xl" title="KGF Ludo">
            <BrandLogo
              priority
              sizes="140px"
              className="h-14 xl:h-16 w-auto max-w-full rounded-xl"
            />
            <span className="sr-only">KGF Ludo</span>
          </Link>
          {isOneKillMode && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#191124] border border-[#49305F] text-[10px] font-extrabold text-[#E0B3FF] uppercase shrink-0">
              <Flame size={11} className="text-[#B76CFF]" /> 1 Kill
            </span>
          )}
        </div>

        {/* User Balance Snapshot */}
        <Link
          href="/wallet?tab=deposit"
          className={`border rounded-xl p-4 mb-6 relative overflow-hidden group block transition-all ${isOneKillMode
            ? "bg-[#191124] border-[#49305F] hover:border-[#B76CFF]"
            : "bg-black/40 border-white/5 hover:border-neon-purple/40"
            }`}
        >
          <div
            className={`absolute inset-0 bg-gradient-to-r opacity-0 group-hover:opacity-100 transition-opacity ${isOneKillMode
              ? "from-[#B76CFF]/15 to-[#D946EF]/15"
              : "from-neon-purple/10 to-neon-pink/10"
              }`}
          />
          <p
            className={`text-xs uppercase tracking-widest mb-1 relative z-10 ${isOneKillMode ? "text-[#A7A0B2]" : "text-gray-500"
              }`}
          >
            Balance
          </p>
          <div className="flex items-center justify-between gap-2 relative z-10">
            <div className="min-w-0">
              <p className={`text-xl font-bold tracking-tight truncate ${Number(profile?.balance || 0) < 0 ? "text-rose-400" : "text-white"}`}>
                🪙 {profile?.balance ?? 0}
              </p>
              {Number(profile?.balance || 0) < 0 && (
                <p className="text-[10px] font-bold text-rose-300">
                  Debt: 🪙 {Math.abs(Number(profile?.balance || 0))}
                </p>
              )}
            </div>
            <span
              className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${isOneKillMode
                ? "bg-[#B76CFF]/20 text-[#E0B3FF]"
                : "bg-neon-purple/20 text-neon-cyan"
                }`}
            >
              + Add
            </span>
          </div>
        </Link>

        <nav className="flex-1 space-y-1.5 overflow-y-auto pr-1 custom-scrollbar">
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`flex items-center gap-4 px-4 py-3 rounded-xl transition-all relative overflow-hidden group ${isActive
                  ? "text-white"
                  : isOneKillMode
                    ? "text-[#A7A0B2] hover:text-white hover:bg-[#191124]"
                    : "text-gray-400 hover:text-white hover:bg-white/5"
                  }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="activeNavIndicatorDesktop"
                    className={`absolute inset-0 bg-gradient-to-r to-transparent border-l-2 z-0 ${isOneKillMode
                      ? "from-[#B76CFF]/25 border-[#B76CFF]"
                      : "from-neon-purple/20 border-neon-purple"
                      }`}
                    transition={{ type: "spring", stiffness: 300, damping: 30 }}
                  />
                )}
                <Icon
                  size={20}
                  className={`relative z-10 shrink-0 ${isActive
                    ? isOneKillMode
                      ? "text-[#E0B3FF] drop-shadow-[0_0_8px_rgba(183,108,255,0.85)]"
                      : "text-neon-cyan drop-shadow-[0_0_8px_rgba(0,245,212,0.8)]"
                    : ""
                    }`}
                />
                <span className="font-semibold relative z-10">{item.name}</span>
              </Link>
            );
          })}

          <div
            className={`pt-3 mt-3 border-t space-y-1 ${isOneKillMode ? "border-[#49305F]/60" : "border-white/10"
              }`}
          >
            {utilityItems.map((item) => {
              const isActive = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`flex items-center gap-4 px-4 py-2.5 rounded-xl text-sm transition-all ${isActive
                    ? isOneKillMode
                      ? "bg-[#191124] text-[#E0B3FF] font-semibold"
                      : "bg-white/10 text-neon-cyan font-semibold"
                    : isOneKillMode
                      ? "text-[#A7A0B2] hover:text-white hover:bg-[#191124]"
                      : "text-gray-400 hover:text-white hover:bg-white/5"
                    }`}
                >
                  <Icon size={18} className="shrink-0" />
                  <span className="flex-1">{item.name}</span>
                  {item.href === "/announcements" && unreadAnnouncements > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                        isOneKillMode
                          ? "bg-[#B76CFF] text-white"
                          : "bg-neon-pink text-white"
                      }`}
                    >
                      {unreadAnnouncements > 99 ? "99+" : unreadAnnouncements}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </nav>

        <button
          onClick={handleLogout}
          className="flex items-center gap-4 px-4 py-3 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-xl transition-all w-full mt-4"
        >
          <LogOut size={20} />
          <span className="font-semibold">Logout</span>
        </button>
      </aside>

      {/* Tablet Compact Navigation Rail (768px - 1023px) */}
      <aside
        aria-label="Tablet Navigation"
        className={`hidden md:flex lg:hidden flex-col items-center w-20 h-dvh fixed kgf-sidebar border-r py-5 px-2 z-50 transition-colors duration-300 ${isOneKillMode ? "border-[#49305F] bg-[#140E1D]" : "border-gray-800"
          }`}
      >
        <Link
          href="/dashboard"
          className="mb-4 flex flex-col items-center gap-1.5 w-full rounded-xl"
          title="KGF Ludo"
        >
          <BrandLogo
            sizes="64px"
            className="w-16 h-auto rounded-lg"
          />
          <span className="sr-only">KGF Ludo</span>
          {isOneKillMode && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#191124] border border-[#49305F] text-[9px] font-extrabold text-[#E0B3FF]">
              <Flame size={9} className="text-[#B76CFF]" /> 1K
            </span>
          )}
        </Link>

        {/* Compact Tablet Balance Pill */}
        <Link
          href="/wallet?tab=deposit"
          title={
            Number(profile?.balance || 0) < 0
              ? `Wallet Balance: ${profile?.balance || 0} Coins (Debt: ${Math.abs(Number(profile?.balance || 0))})`
              : `Wallet Balance: ${profile?.balance || 0} Coins`
          }
          className={`w-full py-1.5 px-1 rounded-xl border text-center mb-5 transition-colors ${
            Number(profile?.balance || 0) < 0
              ? "bg-rose-950/30 border-rose-500/50 text-rose-300"
              : isOneKillMode
                ? "bg-[#191124] border-[#49305F] text-[#E0B3FF]"
                : "bg-black/40 border-white/10 text-neon-cyan"
            }`}
        >
          <span className="block text-[10px] text-gray-400 leading-none">🪙</span>
          <span className={`block text-[11px] font-extrabold truncate mt-0.5 ${Number(profile?.balance || 0) < 0 ? "text-rose-400" : "text-white"}`}>
            {profile?.balance ?? 0}
          </span>
        </Link>

        <nav className="flex-1 w-full space-y-1.5 overflow-y-auto no-scrollbar">
          {[...navItems, ...utilityItems].map((item) => {
            const isActive = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.name}
                className={`relative flex flex-col items-center justify-center py-2.5 px-1 min-h-[52px] rounded-xl transition-all ${
                  isActive
                    ? isOneKillMode
                      ? "bg-[#B76CFF]/20 text-[#E0B3FF] border border-[#B76CFF]/50"
                      : "bg-neon-purple/20 text-neon-cyan border border-neon-purple/40"
                    : isOneKillMode
                    ? "text-[#A7A0B2] hover:text-white hover:bg-[#191124]"
                    : "text-gray-400 hover:text-white hover:bg-white/5"
                }`}
              >
                <Icon size={19} />
                {item.href === "/announcements" && unreadAnnouncements > 0 && (
                  <span
                    className={`absolute top-1.5 right-2 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-black flex items-center justify-center ${
                      isOneKillMode ? "bg-[#D946EF] text-white" : "bg-neon-pink text-white"
                    }`}
                  >
                    {unreadAnnouncements > 9 ? "9+" : unreadAnnouncements}
                  </span>
                )}
                <span className="text-[10px] font-semibold mt-1 truncate max-w-full">
                  {item.shortName}
                </span>
              </Link>
            );
          })}
        </nav>

        <button
          onClick={handleLogout}
          title="Logout"
          aria-label="Logout"
          className="flex flex-col items-center justify-center py-2.5 px-1 min-h-[48px] w-full text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-xl transition-colors mt-3"
        >
          <LogOut size={18} />
          <span className="text-[10px] font-semibold mt-0.5">Exit</span>
        </button>
      </aside>

      {/* Phone Navigation (< 768px: Top Bar + Floating Bottom Nav + Drawer) */}
      <div className="md:hidden">
        {/* Floating Header */}
        <header
          className={`fixed top-0 left-0 right-0 z-40 kgf-mobile-header backdrop-blur-md border-b shadow-lg pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pt-[env(safe-area-inset-top,0px)] h-[calc(3.75rem+env(safe-area-inset-top,0px))] flex items-center justify-between gap-2 transition-colors duration-300 ${isOneKillMode ? "border-[#49305F] bg-[#140E1D]" : "border-gray-800/80"
            }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Link href="/dashboard" className="flex items-center shrink-0 rounded-lg" title="KGF Ludo">
              <BrandLogo
                priority
                sizes="90px"
                className="h-10 w-auto rounded-lg"
              />
              <span className="sr-only">KGF Ludo</span>
            </Link>
            {isOneKillMode && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#191124] border border-[#49305F] text-[9px] font-extrabold text-[#E0B3FF] uppercase shrink-0">
                <Flame size={10} className="text-[#B76CFF]" /> 1 Kill
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Notification Bell on Left Side of Top Coin Bar (Shows Announcements Only) */}
            <Link
              href="/announcements"
              aria-label={
                unreadAnnouncements > 0
                  ? `Announcements (${unreadAnnouncements} unread)`
                  : "Announcements"
              }
              title="Announcements"
              className={`relative min-w-[38px] min-h-[38px] w-[38px] h-[38px] rounded-full border flex items-center justify-center active:scale-95 transition-all ${
                pathname === "/announcements"
                  ? isOneKillMode
                    ? "bg-[#B76CFF]/25 border-[#B76CFF] text-[#E0B3FF]"
                    : "bg-neon-purple/25 border-neon-cyan text-neon-cyan"
                  : isOneKillMode
                  ? "bg-[#191124] border-[#49305F] text-[#E0B3FF] hover:border-[#B76CFF]"
                  : "bg-black/50 border-neon-purple/30 text-gray-200 hover:text-white"
              }`}
            >
              <Bell size={17} />
              {unreadAnnouncements > 0 && (
                <span
                  className={`absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full text-[9px] font-black flex items-center justify-center border border-[#0f0f13] ${
                    isOneKillMode ? "bg-[#D946EF] text-white" : "bg-neon-pink text-white"
                  }`}
                >
                  {unreadAnnouncements > 9 ? "9+" : unreadAnnouncements}
                </span>
              )}
            </Link>

            <Link
              href="/wallet?tab=deposit"
              className={`px-3 py-1.5 min-h-[38px] rounded-full border active:scale-95 transition-transform flex items-center gap-1.5 ${
                Number(profile?.balance || 0) < 0
                  ? "bg-rose-950/40 border-rose-500/60 shadow-[0_0_12px_rgba(244,63,94,0.25)]"
                  : isOneKillMode
                    ? "bg-[#191124] border-[#49305F] shadow-[0_0_12px_rgba(183,108,255,0.22)]"
                    : "bg-black/50 border-neon-purple/30 shadow-[0_0_10px_rgba(157,78,221,0.2)]"
                }`}
            >
              <span className={`font-bold text-xs sm:text-sm ${Number(profile?.balance || 0) < 0 ? "text-rose-300" : "text-white"}`}>
                🪙 {profile?.balance ?? 0}
              </span>
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${isOneKillMode
                  ? "bg-[#B76CFF]/25 text-[#E0B3FF]"
                  : "bg-neon-purple/30 text-neon-purple"
                  }`}
              >
                +
              </span>
            </Link>
            <button
              onClick={() => setIsMobileMenuOpen(true)}
              className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-gray-300 hover:text-white active:bg-white/10"
              aria-label="Open navigation menu"
            >
              <Menu size={22} />
            </button>
          </div>
        </header>

        {/* Mobile Drawer Menu */}
        <AnimatePresence>
          {isMobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm"
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <motion.div
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={{ type: "spring", damping: 25, stiffness: 200 }}
                className={`absolute right-0 top-0 bottom-0 w-72 max-w-[85vw] kgf-mobile-drawer border-l p-5 pt-[calc(1.25rem+env(safe-area-inset-top,0px))] pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] shadow-2xl flex flex-col ${isOneKillMode ? "border-[#49305F] bg-[#140E1D]" : "border-gray-800"
                  }`}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  className={`flex justify-between items-center mb-5 pb-3 border-b ${isOneKillMode ? "border-[#49305F]" : "border-gray-800"
                    }`}
                >
                  <Link href="/dashboard" onClick={() => setIsMobileMenuOpen(false)} className="flex items-center gap-2 rounded-lg" title="KGF Ludo">
                    <BrandLogo
                      sizes="96px"
                      className="h-10 w-auto rounded-lg"
                    />
                    <span className="sr-only">KGF Ludo Navigation Menu</span>
                  </Link>
                  <button
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="p-2 text-gray-400 hover:text-white bg-white/5 rounded-full min-w-[44px] min-h-[44px] flex items-center justify-center active:scale-95"
                    aria-label="Close menu"
                  >
                    <X size={20} />
                  </button>
                </div>

                <div className="space-y-4 flex-1 overflow-y-auto">
                  <div
                    className={`p-3.5 rounded-xl border ${isOneKillMode ? "bg-[#191124] border-[#49305F]" : "bg-white/5 border-white/5"
                      }`}
                  >
                    <p
                      className={`text-xs ${isOneKillMode ? "text-[#A7A0B2]" : "text-gray-400"
                        }`}
                    >
                      Signed in as
                    </p>
                    <p className="font-mono text-white font-medium text-sm mt-0.5 truncate">
                      {user?.phoneNumber || profile?.displayName || "Guest"}
                    </p>
                    <div
                      className={`mt-2 text-xs font-semibold ${
                        Number(profile?.balance || 0) < 0
                          ? "text-rose-300"
                          : isOneKillMode
                            ? "text-[#E0B3FF]"
                            : "text-neon-cyan"
                        }`}
                    >
                      🪙 Balance: {profile?.balance ?? 0}
                      {Number(profile?.balance || 0) < 0 && (
                        <span className="block text-[11px] font-bold text-rose-400 mt-0.5">
                          Outstanding Debt: 🪙 {Math.abs(Number(profile?.balance || 0))}
                        </span>
                      )}
                    </div>
                  </div>

                  <nav className="space-y-1">
                    {[...navItems, ...utilityItems].map((item) => {
                      const isActive = pathname === item.href;
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setIsMobileMenuOpen(false)}
                          className={`flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-sm font-semibold transition-colors ${isActive
                            ? isOneKillMode
                              ? "bg-[#B76CFF]/20 text-[#E0B3FF] border border-[#B76CFF]/40"
                              : "bg-neon-purple/20 text-neon-cyan"
                            : isOneKillMode
                              ? "text-[#A7A0B2] hover:text-white hover:bg-[#191124]"
                              : "text-gray-300 hover:bg-white/5"
                            }`}
                        >
                          <Icon size={18} />
                          <span>{item.name}</span>
                        </Link>
                      );
                    })}
                  </nav>
                </div>

                <button
                  onClick={handleLogout}
                  className="flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-red-500/10 text-red-400 hover:bg-red-500/20 active:bg-red-500/30 w-full transition-colors font-semibold text-sm min-h-[44px] mt-4"
                >
                  <LogOut size={18} />
                  <span>Log Out</span>
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Floating Bottom Nav */}
        <nav
          aria-label="Mobile Navigation"
          className={`fixed bottom-[calc(0.625rem+env(safe-area-inset-bottom,0px))] left-[max(0.75rem,env(safe-area-inset-left,0px))] right-[max(0.75rem,env(safe-area-inset-right,0px))] sm:max-w-lg sm:mx-auto z-40 kgf-mobile-bottom-nav backdrop-blur-xl border rounded-2xl shadow-[0_12px_40px_rgba(0,0,0,0.85)] transition-colors duration-300 ${isOneKillMode ? "border-[#49305F] bg-[#140E1D]" : "border-white/10"
            }`}
        >
          <div className="flex items-center gap-0.5 px-1.5 py-1">
            {navItems.map((item) => {
              const isActive = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="relative flex-1 min-w-0 flex flex-col items-center justify-center min-h-[48px] py-1 rounded-xl active:scale-95 transition-transform"
                >
                  {isActive && (
                    <motion.div
                      layoutId="mobileNavIndicator"
                      className={`absolute inset-0 border rounded-xl ${isOneKillMode
                        ? "bg-[#B76CFF]/20 border-[#B76CFF]/60 shadow-[0_0_12px_rgba(183,108,255,0.28)]"
                        : "bg-neon-purple/20 border-neon-purple/30"
                        }`}
                      transition={{ type: "spring", stiffness: 350, damping: 30 }}
                    />
                  )}
                  <Icon
                    size={20}
                    className={`relative z-10 transition-colors ${isActive
                      ? isOneKillMode
                        ? "text-[#E0B3FF] drop-shadow-[0_0_8px_rgba(183,108,255,0.85)]"
                        : "text-neon-cyan drop-shadow-[0_0_8px_rgba(0,245,212,0.8)]"
                      : isOneKillMode
                        ? "text-[#A7A0B2]"
                        : "text-gray-400"
                      }`}
                  />
                  <span
                    className={`text-[11px] leading-tight mt-0.5 relative z-10 font-semibold tracking-tight truncate max-w-full px-0.5 ${isActive
                      ? "text-white font-bold"
                      : isOneKillMode
                        ? "text-[#A7A0B2]"
                        : "text-gray-400"
                      }`}
                  >
                    {item.name}
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </>
  );
}
