"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/providers/AuthProvider";
import { Loader2, Gamepad2, XCircle, Swords, ArrowRight } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firebase/config";
import { collection, query, where, orderBy, onSnapshot } from "firebase/firestore";

export default function MyGamesSection() {
  const { user, profile } = useAuth();
  const router = useRouter();
  const [myGames, setMyGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  useEffect(() => {
    if (!db || !profile) return;
    
    // Create an index in Firestore: collection('publicGames'), fields: creatorId (ASC), createdAt (DESC)
    const qCreator = query(
      collection(db, 'publicGames'), 
      where('creatorId', '==', profile.uid)
    );

    const unsubscribe = onSnapshot(qCreator, (snapshot) => {
      const games: any[] = [];
      snapshot.forEach((doc) => {
        games.push({ id: doc.id, ...doc.data() });
      });
      
      games.sort((a, b) => b.createdAt - a.createdAt);
      
      setMyGames(games);
      setLoading(false);
    }, (error) => {
      console.error("My Games Error:", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [profile]);

  const handleCancelGame = async (gameId: string) => {
    try {
      setCancellingId(gameId);
      const token = await user?.getIdToken();
      
      const res = await fetch('/api/public-games/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ gameId })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel game');
      }

      toast.success(data.message || (data.refundedAmount ? `Game cancelled. 🪙 ${data.refundedAmount} coins refunded!` : "Game cancelled."));
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-xl font-bold flex items-center gap-2 text-white">
        <Gamepad2 className="text-neon-pink" /> MY GAMES
      </h3>
      
      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="animate-spin text-neon-pink" size={24} />
        </div>
      ) : myGames.length === 0 ? (
        <div className="glass-card p-8 text-center border-dashed border-2 border-gray-700/50 rounded-xl">
          <p className="text-gray-500">You haven't created any games yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {myGames.slice(0, 1).map((game) => (
            <div key={game.id} className="glass-card p-4 rounded-xl border border-gray-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
              
              <div className="flex items-center gap-4">
                <div className="text-center bg-[#0a0a0f] p-2 rounded-lg min-w-[80px]">
                  <div className="text-xs text-gray-500">Entry</div>
                  <div className="font-bold text-white">🪙 {game.entryFee}</div>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    {game.status === 'WAITING' && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-yellow-500/10 text-yellow-400 border border-yellow-500/30">
                        WAITING
                      </span>
                    )}
                    {game.status === 'MATCHED' && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-neon-cyan/20 text-neon-cyan border border-neon-cyan/40 animate-pulse">
                        MATCHED
                      </span>
                    )}
                    {game.status === 'CANCELLED' && <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-gray-500/10 text-gray-400">CANCELLED</span>}
                    {game.status === 'EXPIRED' && <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-500/10 text-red-500">EXPIRED</span>}
                  </div>
                  
                  {game.status === 'WAITING' && (
                    <div className="flex items-center gap-2 text-xs text-yellow-400/90 mt-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-ping" />
                      Waiting for opponent to join...
                    </div>
                  )}

                  {game.status === 'MATCHED' && game.joinedByName && (
                    <div className="text-sm font-semibold text-white mt-1 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-neon-cyan animate-pulse" />
                      vs {game.joinedByName}
                    </div>
                  )}

                  <div className="text-xs text-gray-500 mt-1">
                    Created {new Date(game.createdAt).toLocaleTimeString()}
                  </div>
                </div>
              </div>

              <div>
                {game.status === 'WAITING' && (
                  <button 
                    onClick={() => handleCancelGame(game.id)}
                    disabled={cancellingId === game.id}
                    className="flex items-center gap-2 px-4 py-2 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded-lg text-sm font-bold transition-colors disabled:opacity-50"
                  >
                    {cancellingId === game.id ? <Loader2 className="animate-spin" size={16} /> : <XCircle size={16} />}
                    Cancel Game
                  </button>
                )}

                {game.status === 'MATCHED' && (
                  <button 
                    onClick={() => router.push('/matches')}
                    className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-neon-purple to-neon-pink text-white hover:opacity-90 rounded-lg text-sm font-bold shadow-[0_0_15px_rgba(255,0,127,0.4)] transition-all animate-pulse"
                  >
                    <Swords size={16} /> Enter Match
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
