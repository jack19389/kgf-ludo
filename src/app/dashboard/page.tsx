"use client";

import { useAuth } from "@/providers/AuthProvider";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Minus, Trophy, Clock, AlertCircle, Loader2, Users, Gamepad2 } from "lucide-react";
import toast from "react-hot-toast";
import { motion } from "framer-motion";
import { useSettings } from "@/providers/SettingsProvider";
import { calculateMatchFee } from "@/lib/utils/fee";
import CreateGameSection from "./components/CreateGameSection";
import PublicGamesLobby from "./components/PublicGamesLobby";
import MyGamesSection from "./components/MyGamesSection";
export default function Dashboard() {
  const { user, profile, loading } = useAuth();
  const { platformSettings } = useSettings();
  const router = useRouter();
  const [isJoining, setIsJoining] = useState<number | null>(null);

  const handleJoinMatch = async (entryAmount: number) => {
    if (!profile) return;
    if (profile.balance < entryAmount) {
      toast.error("Insufficient balance. Please add coins.");
      return;
    }

    try {
      setIsJoining(entryAmount);
      const token = await user?.getIdToken();
      
      const res = await fetch('/api/matches/join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ entryAmount })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to join match');
      }

      toast.success("Joined match successfully!");
      router.push('/matches');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsJoining(null);
    }
  };

  useEffect(() => {
    if (!loading && !user) {
      router.push("/");
    }
  }, [user, loading, router]);

  // Mock live players counter
  const [livePlayers, setLivePlayers] = useState(1452);
  useEffect(() => {
    const interval = setInterval(() => {
      setLivePlayers(prev => prev + Math.floor(Math.random() * 5) - 2);
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  if (loading || !profile) {
    return (
      <div className="flex items-center justify-center h-[80vh]">
        <div className="w-12 h-12 border-4 border-neon-purple border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  const matchPrices = platformSettings.matchPricing;

  return (
    <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      
      {/* Header Profile Section */}
      <div className="flex flex-col md:flex-row gap-6 items-start md:items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-neon-purple to-neon-pink p-1">
            <div className="w-full h-full bg-[#14141e] rounded-full flex items-center justify-center text-2xl font-bold">
              {profile.displayName?.charAt(0) || "U"}
            </div>
          </div>
          <div>
            <h2 className="text-2xl font-bold">{profile.displayName}</h2>
            <p className="text-gray-400 text-sm">Welcome back, let's play!</p>
          </div>
        </div>

        {/* Balance Card */}
        <div className="glass-card p-4 flex items-center gap-6 w-full md:w-auto">
          <div>
            <p className="text-gray-400 text-sm font-medium">Available Coins</p>
            <p className="text-3xl font-extrabold text-neon-cyan drop-shadow-[0_0_8px_rgba(0,245,212,0.5)]">
              🪙 {profile.balance}
            </p>
          </div>
          <div className="flex gap-3">
            <Link href="/wallet?tab=withdraw" className="bg-[#14141e] border-2 border-neon-purple text-neon-purple p-3 rounded-xl hover:bg-neon-purple/10 transition-colors flex items-center justify-center" title="Withdraw Coins">
              <Minus size={24} />
            </Link>
            <Link href="/wallet?tab=deposit" className="bg-gradient-to-r from-neon-purple to-neon-pink p-3 rounded-xl hover:opacity-90 transition-opacity text-white flex items-center justify-center" title="Add Coins">
              <Plus size={24} />
            </Link>
          </div>
        </div>
      </div>

      {/* Announcements */}
      {platformSettings.announcements && platformSettings.announcements.length > 0 && (
        <div className="space-y-3">
          {platformSettings.announcements.map((announcement) => (
            <div key={announcement.id} className="bg-yellow-500/10 border border-yellow-500/30 rounded-xl p-4 flex items-start gap-3">
              <AlertCircle className="text-yellow-500 shrink-0 mt-0.5" size={20} />
              <div>
                <h4 className="font-semibold text-yellow-500">Announcement</h4>
                <p className="text-sm text-yellow-500/80 mt-1">{announcement.text}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Game Arena Modes */}
      <div>
        <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
          <Gamepad2 className="text-neon-cyan" /> Game Arena Mode
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
           {/* Ludo Classic Mode */}
           <div className="glass-card p-4 rounded-xl border border-neon-cyan/50 bg-[#1a1a24] text-center cursor-pointer shadow-[0_0_15px_rgba(0,245,212,0.15)] relative overflow-hidden">
             <div className="absolute top-0 right-0 bg-neon-cyan text-black text-[10px] font-bold px-2 py-0.5 rounded-bl-lg">ACTIVE</div>
             <h4 className="font-bold text-white mt-2">Ludo Classic</h4>
             <p className="text-xs text-gray-400 mt-1">Play the original game</p>
           </div>
           
           {/* 1 Goti Ludo */}
           <div className="glass-card p-4 rounded-xl border border-gray-800 text-center opacity-60 cursor-not-allowed relative overflow-hidden">
             <div className="absolute top-0 right-0 bg-gray-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-bl-lg">COMING SOON</div>
             <h4 className="font-bold text-white mt-2">1 Goti Ludo</h4>
             <p className="text-xs text-gray-400 mt-1">Fast paced single token</p>
           </div>
        </div>
      </div>

      {/* Match Selection (Admin Tiers) */}
      <div>
        <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
          <Trophy className="text-neon-pink" /> Quick Play (Admin Tiers)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {matchPrices.map((match, i) => {
            const feeDetails = calculateMatchFee(match.entryFee, 2, platformSettings?.feeConfig);
            const totalStack = feeDetails.totalStack;
            const platformFee = match.platformFee || feeDetails.totalPlatformFee;
            const pool = match.pool || feeDetails.winnerPrize;

            return (
              <motion.div 
                key={match.id} 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.1 }}
                className="glass-card p-6 neon-border group cursor-pointer hover:bg-[#1a1a24] transition-all relative overflow-hidden"
              >
                <div className="absolute top-0 right-0 bg-white/10 px-3 py-1 rounded-bl-lg text-xs font-bold text-gray-300">
                  <Users size={12} className="inline mr-1 text-neon-cyan"/> 
                  {Math.floor(Math.random() * 50) + 10} Waiting
                </div>
                
                <div className="text-center mb-6 mt-4">
                  <p className="text-gray-400 text-sm font-medium mb-1">ENTRY FEE</p>
                  <h4 className="text-3xl font-bold text-white">🪙 {match.entryFee}</h4>
                </div>
                <div className="space-y-2 mb-6 bg-black/20 p-4 rounded-xl border border-white/5">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-400">Prize Pool</span>
                    <span className="font-semibold text-gray-200">🪙 {totalStack}</span>
                  </div>
                  <div className="w-full h-px bg-gray-800/50 my-1"></div>
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-400">Winner Takes</span>
                    <span className="font-bold text-neon-cyan drop-shadow-[0_0_5px_rgba(0,245,212,0.5)]">🪙 {pool}</span>
                  </div>
                </div>
                <motion.button 
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={async () => {
                    if (profile.balance < match.entryFee) {
                      toast.error(`Insufficient balance. You need ${match.entryFee} coins.`);
                      return;
                    }
                    try {
                      setIsJoining(match.entryFee);
                      const token = await user?.getIdToken();
                      const res = await fetch('/api/matches/join', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                        body: JSON.stringify({ entryAmount: match.entryFee })
                      });
                      const data = await res.json();
                      if (!res.ok) throw new Error(data.error || 'Failed to join match');
                      
                      toast.success(data.status === 'MATCHED' ? "Match found! Joining game..." : "Searching for opponent...");
                      router.push('/matches');
                    } catch (err: any) {
                      toast.error(err.message);
                    } finally {
                      setIsJoining(null);
                    }
                  }}
                  disabled={isJoining !== null}
                  className="w-full bg-white/5 hover:bg-gradient-to-r hover:from-neon-purple hover:to-neon-pink border border-white/10 group-hover:border-transparent transition-all py-3 rounded-lg font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isJoining === match.entryFee ? <Loader2 className="animate-spin" size={20} /> : "Play Now"}
                </motion.button>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* New Game Lobby System */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-8">
        <div className="lg:col-span-1 space-y-8">
          <CreateGameSection matchPrices={matchPrices} />
          <MyGamesSection />
        </div>
        <div className="lg:col-span-2">
          <PublicGamesLobby />
        </div>
      </div>

      {/* Refer a Friend Banner */}
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.3 }}
        className="bg-gradient-to-r from-neon-purple/20 to-neon-pink/20 border border-neon-pink/30 rounded-2xl p-6 flex flex-col md:flex-row items-center justify-between gap-4"
      >
        <div>
          <h3 className="text-xl font-bold text-white mb-1">Refer a Friend, Get 🪙 50!</h3>
          <p className="text-gray-300 text-sm">Invite your friends to LUDOX and earn free coins when they play their first match.</p>
        </div>
        <button className="whitespace-nowrap px-6 py-3 bg-neon-pink text-white font-bold rounded-lg hover:bg-pink-600 transition-colors shadow-[0_0_15px_rgba(236,72,153,0.4)]">
          Copy Referral Link
        </button>
      </motion.div>

      {/* Recent Matches */}
      <div>
        <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
          <Clock className="text-neon-cyan" /> Recent Matches
        </h3>
        <div className="glass-card p-8 text-center border-dashed border-2 border-gray-700/50">
          <p className="text-gray-500">No recent matches found.</p>
          <button className="mt-4 text-neon-purple text-sm font-semibold hover:underline">Play your first match</button>
        </div>
      </div>

    </div>
  );
}
