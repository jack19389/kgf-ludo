"use client";

import { Megaphone, Calendar } from "lucide-react";

export default function AnnouncementsPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500">
      <div className="flex items-center gap-3 mb-6">
        <Megaphone className="text-yellow-500" size={32} />
        <h2 className="text-3xl font-bold">Announcements</h2>
      </div>

      <div className="space-y-6">
        <div className="glass-card p-6 border-l-4 border-l-yellow-500">
          <div className="flex justify-between items-start mb-4">
            <h3 className="text-2xl font-bold text-white">Platform Update v2.0</h3>
            <span className="flex items-center gap-1 text-xs text-gray-500 bg-gray-900 px-2 py-1 rounded">
              <Calendar size={12} /> Oct 1, 2026
            </span>
          </div>
          <p className="text-gray-300 leading-relaxed mb-4">
            We are excited to announce a major update to LUDOX! We've improved matchmaking speeds and introduced a new 🪙 5000 high-roller tier. Make sure your Ludo app is updated to the latest version to avoid connectivity issues.
          </p>
          <div className="text-sm font-bold text-yellow-500">
            Read more...
          </div>
        </div>

        <div className="glass-card p-6 border-l-4 border-l-neon-purple opacity-80">
          <div className="flex justify-between items-start mb-4">
            <h3 className="text-xl font-bold text-white">Weekend Bonus Tournament</h3>
            <span className="flex items-center gap-1 text-xs text-gray-500 bg-gray-900 px-2 py-1 rounded">
              <Calendar size={12} /> Sep 25, 2026
            </span>
          </div>
          <p className="text-gray-400 leading-relaxed">
            Join us this weekend for a 20% bonus on all winnings for matches over 1000 coins!
          </p>
        </div>
      </div>
    </div>
  );
}
