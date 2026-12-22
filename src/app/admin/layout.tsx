"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { 
  LayoutDashboard, Users, CreditCard, Swords, AlertOctagon, Settings, LogOut,
  LineChart, ScrollText, ShieldAlert, UserCog, Activity, LifeBuoy, FileClock,
  Gift, DownloadCloud, FileSignature, HardDrive, Flame, ArrowDownToLine, Share2,
  Menu, X, Lock, IndianRupee, RefreshCw
} from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useCallback, useEffect, useRef, useState } from "react";
import { signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import toast from "react-hot-toast";
import { auth, db } from "@/lib/firebase/config";
import { useAdminSectionBadges } from "@/lib/admin/useAdminSectionBadges";
import {
  AdminBadgeHref,
  formatAdminBadgeCount,
  isAuthorizedAdminRole,
} from "@/lib/admin/sectionBadges";
import { isSuperAdminAccount } from "@/lib/admin/sessions";
import {
  clearStoredAdminSessionId,
  logoutAdminSessionWithServer,
  registerAdminSessionWithServer,
  sendAdminSessionHeartbeat,
} from "@/lib/admin/clientSession";
import BrandLogo from "@/components/BrandLogo";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, profile, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const drawerRef = useRef<HTMLDialogElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const hasEnteredRef = useRef(false);

  useEffect(() => {
    if (!loading && pathname !== '/admin/login') {
      if (!profile || !['ADMIN', 'SUPER_ADMIN'].includes(profile.role)) {
        router.push("/admin/login");
      }
    }
  }, [profile, loading, router, pathname]);

  const closeDrawer = useCallback(() => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !drawer.open) return;
    if (scroller && hasEnteredRef.current) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' });
    } else {
      drawer.close();
      setMobileMenuOpen(false);
    }
  }, []);

  const openDrawer = useCallback(async () => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !scroller) return;

    hasEnteredRef.current = false;
    if (!drawer.open) {
      drawer.showModal();
    }

    if (typeof CSS !== 'undefined' && !CSS.supports('scroll-initial-target', 'nearest')) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'instant' as ScrollBehavior });
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r))
      );
    }

    scroller.scrollTo({ left: 0, behavior: 'auto' });
    closeBtnRef.current?.focus({ preventScroll: true });
  }, []);

  const isAuthorized =
    pathname !== '/admin/login' &&
    !loading &&
    !!profile &&
    isAuthorizedAdminRole(profile.role);

  const isSuperAdmin = isSuperAdminAccount({
    role: profile?.role,
    email: profile?.email || user?.email || null,
  });

  const [sessionReady, setSessionReady] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const kickingOutRef = useRef(false);

  const forceRemoteSignOut = useCallback(
    async (message: string) => {
      if (kickingOutRef.current) return;
      kickingOutRef.current = true;
      clearStoredAdminSessionId();
      setSessionReady(false);
      setActiveSessionId(null);
      toast.error(message);
      try {
        await fetch('/api/admin/sessions/logout', { method: 'POST' });
      } catch {}
      try {
        if (auth) await signOut(auth);
      } catch {}
      router.replace('/admin/login');
    },
    [router]
  );

  // Register/verify device session on mount & periodically check revocation
  useEffect(() => {
    if (!isAuthorized || !user) {
      setSessionReady(false);
      setActiveSessionId(null);
      return;
    }

    let cancelled = false;
    kickingOutRef.current = false;

    const verifySession = async () => {
      try {
        const token = await user.getIdToken();
        const res = await registerAdminSessionWithServer({
          idToken: token,
          explicitLogin: false,
        });
        if (cancelled) return;
        if (!res.ok) {
          await forceRemoteSignOut(
            res.error || 'Your admin session was revoked or expired. Please sign in again.'
          );
          return;
        }
        setActiveSessionId(res.sessionId);
        setSessionReady(true);
      } catch {
        if (!cancelled) {
          await forceRemoteSignOut('Unable to verify admin session. Please log in again.');
        }
      }
    };

    verifySession();

    const runHeartbeat = async () => {
      if (cancelled || kickingOutRef.current || !auth?.currentUser) return;
      try {
        const token = await auth.currentUser.getIdToken();
        const hb = await sendAdminSessionHeartbeat(token);
        if (!cancelled && !hb.active) {
          await forceRemoteSignOut(
            hb.error || 'This device has been remotely logged out by the Super Admin.'
          );
        }
      } catch {
        // ignore transient offline checks
      }
    };

    const intervalId = setInterval(runHeartbeat, 20000);
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        runHeartbeat();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [isAuthorized, user, forceRemoteSignOut]);

  // Real-time Firestore listener on current admin session for instant (<500ms) remote logout
  useEffect(() => {
    if (!isAuthorized || !sessionReady || !activeSessionId || !db) return;

    const sessionRef = doc(db, 'adminSessions', activeSessionId);
    const unsubscribe = onSnapshot(
      sessionRef,
      (snap) => {
        if (!snap.exists()) {
          forceRemoteSignOut('Your admin session no longer exists. Please sign in again.');
          return;
        }
        const data = snap.data();
        if (data?.status === 'REVOKED') {
          forceRemoteSignOut('This device was remotely logged out by the Super Admin.');
        } else if (data?.status === 'EXPIRED' || (data?.expiresAt && Number(data.expiresAt) <= Date.now())) {
          forceRemoteSignOut('Your admin session has expired. Please sign in again.');
        }
      },
      () => {
        // Fallback heartbeat handles verification if listener is unavailable
      }
    );

    return () => unsubscribe();
  }, [isAuthorized, sessionReady, activeSessionId, forceRemoteSignOut]);

  const { counts: sectionBadges, totalPendingCount } = useAdminSectionBadges({
    enabled: isAuthorized && sessionReady,
    adminUid: user?.uid || profile?.uid || null,
  });

  // Track swipe/snap position via IntersectionObserver and fallback backdrop opacity
  useEffect(() => {
    if (!isAuthorized) return;
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!drawer || !scroller || !sheet) return;

    const visibleThreshold = Math.max(0.01, 1 / Math.max(window.innerWidth, 320));
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        if (entry.intersectionRatio >= visibleThreshold) {
          hasEnteredRef.current = true;
          setMobileMenuOpen(true);
        } else if (drawer.open && hasEnteredRef.current) {
          hasEnteredRef.current = false;
          drawer.close();
          setMobileMenuOpen(false);
        }
      },
      { root: drawer, threshold: [visibleThreshold, 1] }
    );
    observer.observe(sheet);

    const handleScrollFallback = () => {
      if (typeof CSS !== 'undefined' && !CSS.supports('animation-timeline: scroll()')) {
        const width = sheet.offsetWidth || 1;
        const ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / width));
        drawer.style.setProperty('--drawer-backdrop', String(ratio));
      }
    };

    const handleCancel = (e: Event) => {
      if (e.cancelable) {
        e.preventDefault();
        closeDrawer();
      }
    };

    const handleDialogClose = () => {
      hasEnteredRef.current = false;
      setMobileMenuOpen(false);
    };

    const mql = window.matchMedia('(min-width: 1024px)');
    const handleMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches && drawer.open) {
        hasEnteredRef.current = false;
        drawer.close();
        setMobileMenuOpen(false);
      }
    };

    scroller.addEventListener('scroll', handleScrollFallback, { passive: true });
    drawer.addEventListener('cancel', handleCancel);
    drawer.addEventListener('close', handleDialogClose);
    mql.addEventListener('change', handleMediaChange);

    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', handleScrollFallback);
      drawer.removeEventListener('cancel', handleCancel);
      drawer.removeEventListener('close', handleDialogClose);
      mql.removeEventListener('change', handleMediaChange);
    };
  }, [isAuthorized, closeDrawer]);

  // Close mobile drawer automatically on route transitions
  useEffect(() => {
    closeDrawer();
  }, [pathname, closeDrawer]);

  if (pathname === '/admin/login') {
    return <main className="min-h-screen bg-[#0a0a0f] font-sans">{children}</main>;
  }

  if (loading || !profile || !['ADMIN', 'SUPER_ADMIN'].includes(profile.role) || !sessionReady) {
    return <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f] text-white">Verifying Access...</div>;
  }

  const modules = [
    {
      title: "Analytics & Ledger",
      items: [
        { name: "Dashboard", href: "/admin", icon: LayoutDashboard },
        { name: "Platform Fee Earnings", href: "/admin/platform-fees", icon: IndianRupee },
        { name: "Transaction Ledger", href: "/admin/ledger", icon: ScrollText },
        { name: "Platform Analytics", href: "/admin/analytics", icon: LineChart },
        { name: "Export Reports", href: "/admin/reports", icon: DownloadCloud },
      ]
    },
    {
      title: "Users & Risk",
      items: [
        { name: "User Management", href: "/admin/users", icon: Users },
        { name: "Fraud Monitoring", href: "/admin/fraud", icon: ShieldAlert },
        { name: "Admin Roles", href: "/admin/roles", icon: UserCog },
        ...(isSuperAdmin
          ? [{ name: "🔐 Admin Login & Devices", href: "/admin/devices", icon: Lock }]
          : []),
      ]
    },
    {
      title: "Payments & Matches",
      items: [
        { name: "Payments & Refunds", href: "/admin/payments", icon: CreditCard },
        { name: "Withdrawal Requests", href: "/admin/withdrawals", icon: ArrowDownToLine },
        { name: "Match Settlement", href: "/admin/matches", icon: Swords },
        { name: "Public Games", href: "/admin/public-games", icon: Flame },
        { name: "Running Battles Control", href: "/admin/running-battles", icon: RefreshCw },
        { name: "Disputes & Evidence", href: "/admin/disputes", icon: AlertOctagon },
        { name: "Wrong Mode Disputes", href: "/admin/one-kill-disputes", icon: ShieldAlert },
      ]
    },
    {
      title: "Growth & Content",
      items: [
        { name: "Promotions & Bonus", href: "/admin/promotions", icon: Gift },
        { name: "Referral Program", href: "/admin/referrals", icon: Share2 },
        { name: "CMS & Legal Pages", href: "/admin/cms", icon: FileSignature },
      ]
    },
    {
      title: "System & Operations",
      items: [
        { name: "API Management", href: "/admin/api-management", icon: Activity },
        { name: "Support Tickets", href: "/admin/support", icon: LifeBuoy },
        { name: "System Health & DB", href: "/admin/health", icon: HardDrive },
        { name: "Master Audit Logs", href: "/admin/audit-logs", icon: FileClock },
        { name: "Settings", href: "/admin/settings", icon: Settings },
      ]
    }
  ];

  const currentPageName =
    modules.flatMap((m) => m.items).find((item) => item.href === pathname)?.name || "Admin Panel";

  const renderSidebarNav = (onNavigate?: () => void) => (
    <>
      <nav className="flex-1 px-4 space-y-6 mt-2 md:mt-4 overflow-y-auto pb-4 custom-scrollbar">
        {modules.map((module) => (
          <div key={module.title}>
            <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 px-4">{module.title}</p>
            <div className="space-y-1">
              {module.items.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                const badgeCount = sectionBadges[item.href as AdminBadgeHref] || 0;
                const badgeText = formatAdminBadgeCount(badgeCount);
                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    onClick={onNavigate}
                    className={`flex items-center gap-3 px-4 py-2.5 md:py-2 rounded-lg transition-colors text-sm min-h-[44px] md:min-h-0 ${active ? (item.name === "Emergency Controls" ? "bg-red-500/20 text-red-500 font-bold border border-red-500/30" : "bg-neon-purple/20 text-neon-purple font-bold border border-neon-purple/30") : (item.name === "Emergency Controls" ? "text-red-400/70 hover:text-red-400 hover:bg-gray-800" : "text-gray-400 hover:text-white hover:bg-gray-800")}`}
                  >
                    <Icon size={18} className="shrink-0" />
                    <span className="truncate flex-1">{item.name}</span>
                    {badgeCount > 0 && (
                      <span
                        aria-label={`${badgeCount} pending items in ${item.name}`}
                        className="ml-auto inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-black shadow-[0_0_10px_rgba(239,68,68,0.45)] shrink-0"
                      >
                        {badgeText}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
      <div className="p-4 border-t border-gray-800">
        <button
          type="button"
          onClick={async () => {
            onNavigate?.();
            try {
              const token = auth?.currentUser ? await auth.currentUser.getIdToken() : null;
              await logoutAdminSessionWithServer(token);
            } catch {}
            if (auth) await signOut(auth);
          }}
          className="flex items-center gap-3 text-gray-500 hover:text-red-400 w-full px-4 py-2.5 rounded-lg hover:bg-gray-800/60 transition-colors min-h-[44px] md:min-h-0"
        >
          <LogOut size={18} className="shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="flex flex-col lg:flex-row min-h-dvh bg-[#0a0a0f] text-gray-200 font-sans overflow-x-clip">
      {/* Phone & Tablet Sticky Top Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-[#111118]/95 backdrop-blur-md border-b border-gray-800 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-3 safe-top">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={openDrawer}
            aria-label="Open admin menu"
            aria-expanded={mobileMenuOpen}
            aria-controls="admin-mobile-drawer"
            className="relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl bg-gray-800/80 border border-gray-700 text-gray-200 hover:text-white hover:border-neon-purple/50 active:scale-95 transition-all shrink-0"
          >
            <Menu size={22} />
            {totalPendingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center shadow-[0_0_8px_rgba(239,68,68,0.6)]">
                {formatAdminBadgeCount(totalPendingCount)}
              </span>
            )}
          </button>
          <Link href="/admin" className="flex items-center gap-2 min-w-0">
            <BrandLogo
              priority
              sizes="84px"
              className="h-9 sm:h-10 w-auto rounded-lg shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[10px] font-black text-neon-pink tracking-wider uppercase leading-none">
                ADMIN
              </p>
              <p className="text-[11px] font-medium text-neon-purple truncate mt-0.5">{currentPageName}</p>
            </div>
          </Link>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-neon-purple/15 text-neon-purple border border-neon-purple/30 shrink-0">
            {profile.role === 'SUPER_ADMIN' ? 'Super' : 'Admin'}
          </span>
        </div>
      </header>

      {/* Mobile Modal Navigation Drawer */}
      <dialog
        id="admin-mobile-drawer"
        ref={drawerRef}
        aria-label="Admin navigation drawer"
        onClick={(e) => {
          if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
            closeDrawer();
          }
        }}
        className="admin-drawer lg:hidden"
      >
        <div ref={scrollerRef} className="admin-drawer-scroller">
          <aside ref={sheetRef} className="admin-drawer-sheet bg-[#111118] border-r border-gray-800 flex flex-col">
            <div className="px-4 py-4 border-b border-gray-800 flex items-center justify-between gap-2">
              <Link href="/admin" onClick={closeDrawer} className="flex items-center gap-2.5 min-w-0">
                <BrandLogo
                  sizes="96px"
                  className="h-10 w-auto rounded-lg shrink-0"
                />
                <span className="px-2 py-0.5 rounded-md bg-neon-pink/15 border border-neon-pink/35 text-[10px] font-black text-neon-pink tracking-wider uppercase">
                  ADMIN
                </span>
              </Link>
              <button
                ref={closeBtnRef}
                type="button"
                onClick={closeDrawer}
                autoFocus
                aria-label="Close navigation menu"
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl bg-gray-800/70 text-gray-300 hover:text-white hover:bg-gray-700 transition-colors"
              >
                <X size={20} />
              </button>
            </div>
            {renderSidebarNav(closeDrawer)}
          </aside>
        </div>
      </dialog>

      {/* Laptop / Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 bg-[#111118] border-r border-gray-800 flex-col lg:sticky lg:top-0 lg:h-dvh">
        <div className="p-5 pb-4 border-b border-gray-800/80">
          <Link href="/admin" className="flex items-center justify-between gap-2 min-w-0">
            <BrandLogo
              priority
              sizes="128px"
              className="h-12 w-auto rounded-xl shrink-0"
            />
            <span className="px-2 py-0.5 rounded-md bg-neon-pink/15 border border-neon-pink/35 text-[10px] font-black text-neon-pink tracking-widest uppercase shrink-0">
              ADMIN
            </span>
          </Link>
        </div>
        {renderSidebarNav()}
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 w-full overflow-y-auto">
        {children}
      </main>
    </div>
  );
}
