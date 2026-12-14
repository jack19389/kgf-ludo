"use client";

import { useSettings } from "@/providers/SettingsProvider";
import { useAuth } from "@/providers/AuthProvider";
import { usePathname } from "next/navigation";
import { AlertTriangle, Hammer, Megaphone } from "lucide-react";
import BrandLogo from "@/components/BrandLogo";

export default function MaintenanceGuard({ children }: { children: React.ReactNode }) {
  const { platformSettings, loading: settingsLoading } = useSettings();
  const { profile, loading: authLoading } = useAuth();
  const pathname = usePathname();

  const isMaintenanceMode = Boolean(
    platformSettings?.maintenanceMode || platformSettings?.emergencyFreezes?.platform
  );
  const isAdmin = profile?.role === "ADMIN" || profile?.role === "SUPER_ADMIN";
  const isAdminRoute = pathname?.startsWith("/admin");
  const announcements = Array.isArray(platformSettings?.announcements)
    ? platformSettings.announcements.filter((item) => item && typeof item.text === "string" && item.text.trim())
    : [];

  // Only block with loader if maintenance mode is active and we are still verifying admin status
  if (isMaintenanceMode && (settingsLoading || authLoading)) {
    return <div className="min-h-dvh flex items-center justify-center bg-[#0f0f13] text-white">Loading...</div>;
  }

  if (isMaintenanceMode && !isAdmin && !isAdminRoute) {
    return (
      <div className="min-h-dvh flex flex-col bg-[#0f0f13] text-white animate-in fade-in duration-500">
        {/* Top Broadcast Announcements */}
        {announcements.length > 0 && (
          <div className="w-full sticky top-0 z-20 border-b border-yellow-500/30 bg-[#17141d]/95 backdrop-blur-md px-4 pt-[max(0.875rem,env(safe-area-inset-top,0px))] pb-3.5 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
            <div className="max-w-3xl mx-auto space-y-2">
              {announcements.map((item) => (
                <div
                  key={item.id}
                  className="bg-yellow-500/10 border border-yellow-500/35 rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-left"
                >
                  <Megaphone className="text-yellow-400 shrink-0 mt-0.5" size={17} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-yellow-400">
                        Announcement
                      </span>
                      {item.date && (
                        <span className="text-[11px] text-gray-400">{item.date}</span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-yellow-100/95 mt-0.5 leading-relaxed break-words">
                      {item.text}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Maintenance Status Centerpiece */}
        <div
          className={`flex-1 flex flex-col items-center justify-center text-center px-5 py-8 ${
            announcements.length === 0 ? "pt-[max(2rem,env(safe-area-inset-top,0px))]" : ""
          } pb-[max(2rem,env(safe-area-inset-bottom,0px))]`}
        >
          <BrandLogo
            priority
            sizes="140px"
            className="h-14 sm:h-16 w-auto rounded-xl mb-5"
          />
          <div className="w-20 h-20 sm:w-24 sm:h-24 bg-neon-purple/20 rounded-full flex items-center justify-center mb-6 border border-neon-purple/50 shadow-[0_0_30px_rgba(139,92,246,0.3)]">
            <Hammer className="text-neon-purple w-10 h-10 sm:w-12 sm:h-12" />
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-black text-white mb-4 tracking-tight">
            UNDER <span className="text-transparent bg-clip-text bg-gradient-to-r from-neon-purple to-neon-pink">MAINTENANCE</span>
          </h1>
          <p className="text-gray-400 max-w-md mx-auto text-sm sm:text-lg mb-8 leading-relaxed">
            We are currently upgrading the platform to bring you a better Ludo experience. Please check back shortly.
          </p>
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-yellow-500/10 text-yellow-500 rounded-lg border border-yellow-500/20 text-sm font-bold">
            <AlertTriangle size={16} /> All matches &amp; payments are paused
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
