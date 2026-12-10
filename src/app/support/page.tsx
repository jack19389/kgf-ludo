"use client";

import { HelpCircle, Send, ExternalLink } from "lucide-react";
import { useSettings } from "@/providers/SettingsProvider";

export default function SupportPage() {
  const { telegramSupportUrl, telegramHandle } = useSettings();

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
