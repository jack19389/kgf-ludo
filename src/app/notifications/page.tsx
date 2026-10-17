"use client";

import { Bell } from "lucide-react";

export default function NotificationsPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500">
      <div className="flex items-center gap-3 mb-6">
        <Bell className="text-neon-cyan" size={32} />
        <h2 className="text-3xl font-bold">Notifications</h2>
      </div>

      <div className="space-y-4">
        {/* Placeholder Notifications */}
        <div className="glass-card p-4 flex gap-4 items-start border-l-4 border-l-neon-pink">
          <div className="mt-1 bg-neon-pink/20 p-2 rounded-full">
            <Bell size={16} className="text-neon-pink" />
          </div>
          <div>
            <h4 className="font-bold text-white text-lg">Match #M_A8F29C Settled</h4>
            <p className="text-gray-400 mt-1">You won 🪙 900 in your recent match. The coins have been added to your wallet.</p>
            <p className="text-xs text-gray-500 mt-2">2 hours ago</p>
          </div>
        </div>

        <div className="glass-card p-4 flex gap-4 items-start border-l-4 border-l-green-500">
          <div className="mt-1 bg-green-500/20 p-2 rounded-full">
            <Bell size={16} className="text-green-500" />
          </div>
          <div>
            <h4 className="font-bold text-white text-lg">Deposit Successful</h4>
            <p className="text-gray-400 mt-1">Your deposit of ₹500 via PhonePe was successful. 500 Coins have been credited.</p>
            <p className="text-xs text-gray-500 mt-2">1 day ago</p>
          </div>
        </div>
      </div>
    </div>
  );
}
