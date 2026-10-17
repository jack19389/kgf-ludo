"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { Loader2, Users, Flame } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firebase/config";
import { collection, query, where, orderBy, onSnapshot } from "firebase/firestore";
import { useRouter } from "next/navigation";

export default function PublicGamesLobby() {
  const { user, profile } = useAuth();
  const router = useRouter();
  const [games, setGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  useEffect(() => {
    if (!db) return;
    
    // Create an index in Firestore: collection('publicGames'), fields: status (ASC), createdAt (DESC)
    const q = query(
      collection(db, 'publicGames'), 
      where('status', '==', 'WAITING')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const activeGames: any[] = [];
      const now = Date.now();
      
      snapshot.forEach((doc) => {
        const data = doc.data();
        // Client-side filter for expired games just in case
        if (data.expiresAt > now) {
          activeGames.push({ id: doc.id, ...data });
        }
      });
      
      activeGames.sort((a, b) => b.createdAt - a.createdAt);
      
      setGames(activeGames);
      setLoading(false);
    }, (error) => {
      console.error("Public Lobby Error:", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const handleJoinGame = async (gameId: string, entryFee: number) => {
    if (!profile) return;
    if (profile.balance < entryFee) {
      toast.error(`Insufficient balance. You need ${entryFee} coins.`);
      return;
    }

    try {
      setJoiningId(gameId);
      const token = await user?.getIdToken();
      
      const res = await fetch('/api/public-games/join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ gameId })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to join game');
      }

      toast.success("Joined game successfully! Match starting...");
      router.push('/matches');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setJoiningId(null);
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-xl font-bold flex items-center gap-2 text-white">
        <Flame className="text-orange-500" /> LIVE PUBLIC GAMES
      </h3>
      
      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="animate-spin text-neon-cyan" size={24} />
        </div>
      ) : games.length === 0 ? (
        <div className="glass-card p-8 text-center border-dashed border-2 border-gray-700/50 rounded-xl">
          <p className="text-gray-500">No public games waiting right now.</p>
          <p className="text-sm text-gray-600 mt-1">Be the first to create one!</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {games.map((game) => (
            <div key={game.id} className="glass-card p-4 rounded-xl border border-gray-800 hover:border-gray-600 transition-colors flex flex-col justify-between">
              
              <div className="flex justify-between items-start mb-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
                    <span className="text-xs font-bold text-gray-400">WAITING</span>
                  </div>
                  <h4 className="font-bold text-white text-lg">{game.creatorName}</h4>
                  <p className="text-xs text-gray-500">Created {Math.floor((Date.now() - game.createdAt) / 60000)}m ago</p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-gray-500 mb-1">Entry Fee</div>
                  <div className="font-bold text-white text-xl">🪙 {game.entryFee}</div>
                </div>
              </div>

              <div className="flex items-center justify-between text-sm bg-black/20 p-2 rounded-lg mb-4">
                <span className="text-gray-400 flex items-center gap-1">
                  <Users size={14}/> 1 / 2
                </span>
                <span className="text-gray-400">
                  Prize: <span className="font-bold text-neon-cyan drop-shadow-[0_0_2px_rgba(0,245,212,0.8)]">🪙 {game.potentialWinnerPrize}</span>
                </span>
              </div>

              {game.creatorId === profile?.uid ? (
                <div className="w-full text-center py-2 bg-gray-800/50 text-gray-400 font-bold rounded-lg text-sm border border-gray-700">
                  YOUR GAME
                </div>
              ) : (
                <button 
                  onClick={() => handleJoinGame(game.id, game.entryFee)}
                  disabled={joiningId !== null}
                  className="w-full bg-white/5 hover:bg-neon-cyan hover:text-black border border-neon-cyan/50 text-neon-cyan transition-all py-2 rounded-lg font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {joiningId === game.id ? <Loader2 className="animate-spin" size={18} /> : "JOIN GAME"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
