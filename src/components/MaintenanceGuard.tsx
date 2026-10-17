"use client";

import { useSettings } from "@/providers/SettingsProvider";
import { useAuth } from "@/providers/AuthProvider";
import { usePathname } from "next/navigation";
import { AlertTriangle, Hammer } from "lucide-react";

export default function MaintenanceGuard({ children }: { children: React.ReactNode }) {
  const { platformSettings, loading: settingsLoading } = useSettings();
  const { profile, loading: authLoading } = useAuth();
  const pathname = usePathname();

  const isMaintenanceMode = platformSettings?.maintenanceMode || platformSettings?.emergencyFreezes?.platform;
  const isAdmin = profile?.role === 'ADMIN';
  const isAdminRoute = pathname?.startsWith('/admin');

  // Only block with loader if maintenance mode is active and we are still verifying admin status
  if (isMaintenanceMode && (settingsLoading || authLoading)) {
    return <div className="min-h-screen flex items-center justify-center bg-[#0f0f13] text-white">Loading...</div>;
  }

  if (isMaintenanceMode && !isAdmin && !isAdminRoute) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-center p-8 bg-[#0f0f13] text-white animate-in fade-in duration-500">
        <div className="w-24 h-24 bg-neon-purple/20 rounded-full flex items-center justify-center mb-6 border border-neon-purple/50 shadow-[0_0_30px_rgba(139,92,246,0.3)]">
          <Hammer className="text-neon-purple" size={48} />
        </div>
        <h1 className="text-4xl md:text-5xl font-black text-white mb-4 tracking-tight">
          UNDER <span className="text-transparent bg-clip-text bg-gradient-to-r from-neon-purple to-neon-pink">MAINTENANCE</span>
        </h1>
        <p className="text-gray-400 max-w-md mx-auto text-lg mb-8">
          We are currently upgrading the platform to bring you a better Ludo experience. Please check back shortly.
        </p>
        <div className="inline-flex items-center gap-2 px-4 py-2 bg-yellow-500/10 text-yellow-500 rounded-lg border border-yellow-500/20 text-sm font-bold">
          <AlertTriangle size={16} /> All matches & payments are paused
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
