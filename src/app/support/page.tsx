"use client";

import Link from "next/link";
import { HelpCircle, Send, ExternalLink, Lock, LogIn, UserPlus } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useSettings } from "@/providers/SettingsProvider";

export default function SupportPage() {
  const { user, loading } = useAuth();
  const { telegramSupportUrl, telegramHandle } = useSettings();

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 animate-pulse">
        <div className="h-10 w-56 bg-white/10 rounded-xl" />
        <div className="h-36 w-full bg-white/5 rounded-2xl border border-white/10" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto py-8 px-2 animate-in fade-in duration-300">
        <div className="glass-card p-6 sm:p-8 rounded-2xl border border-neon-purple/45 bg-[#12121c] shadow-[0_0_32px_rgba(157,78,221,0.22)] text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300 mx-auto mb-4">
            <Lock size={26} />
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[11px] font-bold uppercase tracking-wider mb-3">
            <Lock size={11} aria-hidden="true" /> Login Required
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold text-white mb-2">
            Admin Support
          </h2>
          <p className="text-sm text-gray-300 leading-relaxed mb-6">
            Please log in or create an account to contact Admin Support.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <Link
              href="/?login=1"
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-gradient-to-r from-neon-purple to-neon-pink text-white text-sm font-bold hover:opacity-95 transition-opacity"
            >
              <LogIn size={16} /> Login
            </Link>
            <Link
              href="/register?mode=register"
              className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-white text-sm font-bold transition-colors"
            >
              <UserPlus size={16} /> Sign Up
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in duration-500">
      <div className="flex items-center gap-3 mb-4 sm:mb-6">
        <HelpCircle className="text-blue-400 shrink-0" size={28} />
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold">Help &amp; Support</h2>
          <p className="text-xs sm:text-sm text-gray-400 mt-0.5">
            Contact our admin team directly on Telegram for match, deposit, or withdrawal support.
          </p>
        </div>
      </div>

      {/* Telegram Support (Admin Direct Contact) */}
      <a
        href={telegramSupportUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="glass-card p-5 sm:p-7 border border-[#229ED9]/45 bg-[#0f1924]/90 hover:bg-[#132231] hover:border-[#229ED9] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-5 shadow-[0_0_24px_rgba(34,158,217,0.16)] group"
      >
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#229ED9]/15 border border-[#229ED9]/40 flex items-center justify-center text-[#38bdf8] shrink-0">
            <Send size={22} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <h3 className="text-lg sm:text-xl font-bold text-white">Telegram Support</h3>
              <span className="px-2.5 py-0.5 rounded-full bg-[#229ED9]/20 border border-[#229ED9]/40 text-[#7dd3fc] text-[11px] font-bold uppercase tracking-wider">
                24/7 Admin Support
              </span>
            </div>
            <p className="text-sm text-gray-300 leading-relaxed max-w-xl">
              Chat directly with an admin on Telegram ({telegramHandle}) to resolve match disputes, deposits, or account issues fast.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[44px] rounded-xl bg-[#229ED9] group-hover:bg-[#1d8ec4] text-white text-sm font-bold transition-colors shrink-0">
          <Send size={15} /> Contact Admin on Telegram <ExternalLink size={14} />
        </span>
      </a>
    </div>
  );
}
