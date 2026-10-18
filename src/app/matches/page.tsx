"use client";

import { useAuth } from "@/providers/AuthProvider";
import { Swords, CheckCircle2, Clock, AlertTriangle, Loader2, Copy, X, Undo2 } from "lucide-react";
import { useState, useEffect } from "react";
import { db } from "@/lib/firebase/config";
import { collection, query, or, where, onSnapshot } from "firebase/firestore";
import toast from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";

function WaitingMatchCountdown({
  match,
  onAutoCancel
}: {
  match: any;
  onAutoCancel: (matchId: string, reason?: string) => Promise<void>;
}) {
  const [timeLeft, setTimeLeft] = useState<number>(() => {
    const expiresAt = match.expiresAt || ((match.createdAt || Date.now()) + 120000);
    return Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  });
  const [isCancelling, setIsCancelling] = useState(false);

  useEffect(() => {
    const expiresAt = match.expiresAt || ((match.createdAt || Date.now()) + 120000);
    
    // Check if already expired on mount
    const initialRemaining = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
    if (initialRemaining <= 0) {
      if (!isCancelling) {
        setIsCancelling(true);
        onAutoCancel(match.id, 'TIMEOUT_NO_OPPONENT');
      }
      return;
    }

    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      setTimeLeft(remaining);

      if (remaining <= 0) {
        clearInterval(interval);
        if (!isCancelling) {
          setIsCancelling(true);
          onAutoCancel(match.id, 'TIMEOUT_NO_OPPONENT');
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [match.id, match.expiresAt, match.createdAt, onAutoCancel, isCancelling]);

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const progressPercent = Math.max(0, Math.min(100, (timeLeft / 120) * 100));

  const handleManualCancel = async () => {
    setIsCancelling(true);
    await onAutoCancel(match.id, 'USER_CANCELLED');
  };

  return (
    <div className="mt-4 bg-[#0a0a0f] border border-yellow-500/30 p-4 rounded-xl space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-yellow-500/10 border border-yellow-500/30 flex items-center justify-center text-yellow-400 shrink-0">
            <Clock size={20} className={timeLeft > 0 ? "animate-pulse" : ""} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-yellow-400">Searching for Opponent</span>
              <span className="text-[11px] bg-yellow-500/20 text-yellow-300 font-mono font-bold px-2 py-0.5 rounded border border-yellow-500/30">
                2 Min Timer
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              Room code will generate automatically the moment an opponent joins.
            </p>
          </div>
        </div>

        {/* Live Timer Countdown */}
        <div className="flex items-center gap-3 self-start sm:self-center">
          <div className="text-right">
            <span className="text-2xl font-mono font-black text-yellow-400 tracking-wider">
              {formattedTime}
            </span>
            <p className="text-[10px] text-gray-500 uppercase">Auto-refunds at 00:00</p>
          </div>

          <button
            type="button"
            onClick={handleManualCancel}
            disabled={isCancelling}
            className="px-3 py-1.5 text-xs font-bold bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500 hover:text-white rounded-lg transition-colors flex items-center gap-1 disabled:opacity-50"
            title="Cancel match now and refund entry coins"
          >
            {isCancelling ? (
              <>
                <Loader2 size={12} className="animate-spin" />
                Refunding...
              </>
            ) : (
              <>
                <X size={12} />
                Cancel
              </>
            )}
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full bg-gray-800/80 h-1.5 rounded-full overflow-hidden">
        <div 
          className="h-full bg-gradient-to-r from-yellow-500 via-amber-400 to-yellow-500 transition-all duration-1000 ease-linear rounded-full"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <div className="text-[11px] text-gray-500 flex items-center justify-between">
        <span>If no opponent joins in 2 minutes, the match cancels and entry coins return to your wallet automatically.</span>
      </div>
    </div>
  );
}

export default function MatchesPage() {
  const { user, profile } = useAuth();
  const [activeTab, setActiveTab] = useState<"ACTIVE" | "HISTORY" | "MY_GAMES">("ACTIVE");
  const [matches, setMatches] = useState<any[]>([]);
  const [myGames, setMyGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user || !db) return;

    const matchesRef = collection(db, 'matches');
    const q = query(
      matchesRef,
      or(where('playerA', '==', user.uid), where('playerB', '==', user.uid))
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      // Sort in JS instead of compound index to avoid requiring a custom index immediately
      fetched.sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
      setMatches(fetched);
      setLoading(false);
    }, (error) => {
      console.error("Error fetching matches:", error);
      toast.error("Failed to load matches");
      setLoading(false);
    });

    const qCreator = query(
      collection(db, 'publicGames'),
      where('creatorId', '==', user.uid)
    );

    const unsubscribeGames = onSnapshot(qCreator, (snapshot) => {
      const games = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      games.sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
      setMyGames(games);
    });

    return () => {
      unsubscribe();
      unsubscribeGames();
    };
  }, [user]);

  const handleVerifyResult = async (matchId: string) => {
    try {
      const token = await user?.getIdToken();
      
      const res = await fetch('/api/matches/settle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ matchId })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to verify result');
      }

      if (data.result?.status === 'PENDING') {
        toast.error("The match is still playing! Finish the game on LudoKing first.");
      } else if (data.result?.status === 'SETTLED') {
        toast.success(data.result.winnerId === user?.uid 
          ? `You won 🪙 ${data.result.prize}!` 
          : "Match settled. You lost this one.");
      }
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCancelMatch = async (matchId: string, reason?: string) => {
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/matches/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ matchId, reason: reason || 'TIMEOUT_NO_OPPONENT' })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel match');
      }

      if (data.opponentJoined) {
        toast.success(data.message || 'Opponent joined! Room code ready.');
      } else if (data.refundedAmount) {
        toast.success(`Match cancelled (No opponent joined in 2 mins). 🪙 ${data.refundedAmount} coins refunded!`, {
          duration: 5000,
          icon: '🪙'
        });
      } else {
        toast('Match cancelled.');
      }
    } catch (err: any) {
      console.error('Cancel match error:', err);
      toast.error(err.message || 'Failed to cancel match');
    }
  };

  const activeMatches = matches.filter(m => !m.settled && m.status !== 'SETTLED' && m.status !== 'CANCELLED');
  const historyMatches = matches.filter(m => m.settled || m.status === 'SETTLED' || m.status === 'CANCELLED');

  const copyRoomCode = (code: string) => {
    navigator.clipboard.writeText(code);
    toast.success("Room code copied!");
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Swords className="text-neon-pink" size={32} />
          <h2 className="text-3xl font-bold">Matches</h2>
        </div>
      </div>

      <div className="flex gap-4 border-b border-gray-800 pb-2 mb-6">
        <button 
          onClick={() => setActiveTab("ACTIVE")}
          className={`font-semibold pb-2 px-2 transition-all ${activeTab === "ACTIVE" ? "text-neon-pink border-b-2 border-neon-pink" : "text-gray-500 hover:text-gray-300"}`}
        >
          Active Matches
        </button>
        <button 
          onClick={() => setActiveTab("HISTORY")}
          className={`font-semibold pb-2 px-2 transition-all ${activeTab === "HISTORY" ? "text-neon-purple border-b-2 border-neon-purple" : "text-gray-500 hover:text-gray-300"}`}
        >
          History
        </button>
        <button 
          onClick={() => setActiveTab("MY_GAMES")}
          className={`font-semibold pb-2 px-2 transition-all ${activeTab === "MY_GAMES" ? "text-neon-cyan border-b-2 border-neon-cyan" : "text-gray-500 hover:text-gray-300"}`}
        >
          My Games History
        </button>
      </div>

      {activeTab === "ACTIVE" ? (
        loading ? (
          <div className="flex justify-center p-8">
            <Loader2 className="animate-spin text-neon-purple" size={32} />
          </div>
        ) : activeMatches.length === 0 ? (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="glass-card p-8 text-center border-dashed border-2 border-gray-700/50"
          >
            <p className="text-gray-500">No active matches.</p>
            <p className="text-sm text-gray-600 mt-2">Go to the dashboard to find an opponent.</p>
          </motion.div>
        ) : (
          <div className="space-y-4">
            <AnimatePresence>
            {activeMatches.map((match) => (
              <motion.div 
                key={match.id} 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="glass-card p-6 neon-border flex flex-col md:flex-row justify-between items-center gap-4 relative overflow-hidden"
              >
                {match.status === 'WAITING' && (
                  <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-yellow-500/20 via-yellow-500 to-yellow-500/20 animate-pulse"></div>
                )}
                {match.status === 'ROOM_READY' && (
                  <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-neon-purple via-neon-pink to-neon-purple animate-[pulse_2s_infinite]"></div>
                )}
                
                <div className="w-full md:w-auto flex-1">
                  <h3 className="text-xl font-bold text-white flex items-center gap-2">
                    Match <span className="text-neon-cyan text-sm">{match.matchId}</span>
                  </h3>
                  <p className="text-gray-400 mt-1">
                    Entry: 🪙 {match.entryAmount} | Pool: 🪙 {match.poolAmount}
                  </p>
                  
                  {match.status === 'WAITING' && (
                    <WaitingMatchCountdown match={match} onAutoCancel={handleCancelMatch} />
                  )}

                  {(match.status === 'ROOM_READY' || match.status === 'PLAYING') && match.roomCode && (
                    <motion.div 
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="mt-4 bg-[#0a0a0f] border border-neon-purple/30 p-4 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-[inset_0_0_20px_rgba(157,78,221,0.1)]"
                    >
                      <div>
                        <span className="text-gray-400 block mb-2">Room Code:</span>
                        <span className="text-3xl font-mono tracking-widest text-white bg-black/50 px-4 py-2 rounded-lg border border-neon-purple/30 shadow-[0_0_15px_rgba(157,78,221,0.2)]">
                          {match.roomCode}
                        </span>
                        
                        <div className="mt-4 flex flex-col space-y-2">
                          <p className="text-sm text-yellow-400">Play on LudoKing using this room code.</p>
                          <motion.button 
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => handleVerifyResult(match.id)}
                            className="w-full bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold py-2 rounded-lg hover:opacity-90 transition-opacity text-sm shadow-[0_0_10px_rgba(255,0,127,0.3)]"
                          >
                            Verify Result
                          </motion.button>
                        </div>
                      </div>
                      <button 
                        onClick={() => copyRoomCode(match.roomCode)}
                        className="p-2 bg-white/5 hover:bg-white/10 rounded-lg transition-colors text-neon-purple"
                        title="Copy Room Code"
                      >
                        <Copy size={20} />
                      </button>
                    </motion.div>
                  )}
                </div>
                
                <div className="text-right">
                  <p className={`font-bold ${match.status === 'WAITING' ? 'text-yellow-400' : 'text-neon-pink'}`}>
                    {match.status}
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    {new Date(match.createdAt).toLocaleTimeString()}
                  </p>
                </div>
              </motion.div>
            ))}
            </AnimatePresence>
          </div>
        )
      ) : activeTab === "HISTORY" ? (
        <div className="space-y-4">
          {loading ? (
            <div className="flex justify-center p-8">
              <Loader2 className="animate-spin text-neon-purple" size={32} />
            </div>
          ) : historyMatches.length === 0 ? (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="glass-card p-8 text-center border-dashed border-2 border-gray-700/50"
            >
              <p className="text-gray-500">No historical matches.</p>
            </motion.div>
          ) : (
            historyMatches.map((match) => {
              const isCancelled = match.status === 'CANCELLED';
              const won = match.verifiedWinner === user?.uid;
              return (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  key={match.id} 
                  className="glass-card p-6 flex justify-between items-center opacity-70 hover:opacity-100 transition-all cursor-default"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-gray-800 flex items-center justify-center">
                      {isCancelled ? (
                        <Undo2 className="text-amber-400" />
                      ) : won ? (
                        <CheckCircle2 className="text-green-500" />
                      ) : (
                        <AlertTriangle className="text-red-500" />
                      )}
                    </div>
                    <div>
                      <p className="font-bold text-white">Match {match.matchId}</p>
                      <p className="text-sm text-gray-400">
                        {isCancelled
                          ? `🪙 ${match.entryAmount} Refunded (${match.cancelReason === 'USER_CANCELLED' ? 'Cancelled by you' : 'No opponent joined in 2m'})`
                          : won ? `Won 🪙 ${match.winnerPrize}` : `Lost 🪙 ${match.entryAmount}`}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`font-bold ${isCancelled ? 'text-amber-400' : won ? 'text-green-400' : 'text-red-400'}`}>
                      {isCancelled ? 'REFUNDED' : won ? 'WON' : 'LOST'}
                    </p>
                    <p className="text-xs text-gray-500 mt-1">
                      {new Date(match.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </motion.div>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {loading ? (
            <div className="flex justify-center p-8">
              <Loader2 className="animate-spin text-neon-cyan" size={32} />
            </div>
          ) : myGames.length === 0 ? (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="glass-card p-8 text-center border-dashed border-2 border-gray-700/50"
            >
              <p className="text-gray-500">No created games history.</p>
            </motion.div>
          ) : (
            myGames.map((game) => (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                key={game.id} 
                className="glass-card p-6 flex justify-between items-center transition-all cursor-default"
              >
                <div className="flex items-center gap-4">
                  <div>
                    <p className="font-bold text-white">Entry: 🪙 {game.entryFee}</p>
                    <p className="text-sm text-gray-400">
                      {game.status === 'MATCHED' && game.joinedByName ? `vs ${game.joinedByName}` : `Status: ${game.status}`}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className={`font-bold ${game.status === 'WAITING' ? 'text-yellow-400' : game.status === 'MATCHED' ? 'text-neon-cyan' : 'text-gray-400'}`}>
                    {game.status}
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    {new Date(game.createdAt).toLocaleDateString()} {new Date(game.createdAt).toLocaleTimeString()}
                  </p>
                </div>
              </motion.div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
