"use client";

import { useAuth } from "@/providers/AuthProvider";
import { 
  Swords, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Loader2, 
  Copy, 
  X, 
  Undo2, 
  UploadCloud, 
  Trophy, 
  Eye, 
  ImageIcon, 
  Sparkles, 
  ArrowRight,
  ShieldCheck,
  Check
} from "lucide-react";
import { useState, useEffect, useRef } from "react";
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

// Upload helper supporting direct Cloudinary and /api/upload fallback
async function uploadMatchScreenshot(file: File): Promise<string> {
  // 1. Unsigned Cloudinary direct client upload
  try {
    const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || 'ludo1972';
    const uploadPreset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || 'kgf_ludo_web';
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', uploadPreset);
    formData.append('folder', 'kgf_ludo/match_proofs');

    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
      method: 'POST',
      body: formData
    });

    if (res.ok) {
      const data = await res.json();
      if (data.secure_url) return data.secure_url;
    }
  } catch (err) {
    console.warn('[Upload] Direct Cloudinary upload failed, falling back to /api/upload:', err);
  }

  // 2. Server-side fallback route
  const formData = new FormData();
  formData.append('file', file);
  const serverRes = await fetch('/api/upload', {
    method: 'POST',
    body: formData
  });

  const serverData = await serverRes.json();
  if (!serverRes.ok || !serverData.url) {
    throw new Error(serverData.error || 'Failed to upload screenshot');
  }

  return serverData.url;
}

export default function MatchesPage() {
  const { user, profile } = useAuth();
  const [activeTab, setActiveTab] = useState<"ACTIVE" | "HISTORY" | "MY_GAMES">("ACTIVE");
  const [matches, setMatches] = useState<any[]>([]);
  const [myGames, setMyGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Verification & Screenshot Upload Modal State
  const [verifyingMatch, setVerifyingMatch] = useState<any | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [claim, setClaim] = useState<"I_WON" | "I_LOST">("I_WON");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [verifiedResult, setVerifiedResult] = useState<any | null>(null);

  // Fullscreen image preview modal
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user || !db) return;

    const matchesRef = collection(db, 'matches');
    const q = query(
      matchesRef,
      or(where('playerA', '==', user.uid), where('playerB', '==', user.uid))
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetched = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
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

  // Listen for live match join events from LiveMatchWatcher
  useEffect(() => {
    const handleSwitchToActive = () => {
      setActiveTab("ACTIVE");
    };

    window.addEventListener("kgf:switch_to_active_matches", handleSwitchToActive);
    return () => {
      window.removeEventListener("kgf:switch_to_active_matches", handleSwitchToActive);
    };
  }, []);

  const handleOpenVerifyModal = (match: any) => {
    setVerifyingMatch(match);
    setScreenshotPreview(match.screenshotUrl || null);
    setScreenshotUrl(match.screenshotUrl || null);
    setClaim("I_WON");
    setIsUploading(false);
    setIsSubmitting(false);
    setVerifiedResult(null);
  };

  const handleCloseVerifyModal = () => {
    setVerifyingMatch(null);
    setScreenshotPreview(null);
    setScreenshotUrl(null);
    setVerifiedResult(null);
    setIsSubmitting(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Please upload an image file (PNG, JPG, WEBP)");
      return;
    }

    try {
      setIsUploading(true);
      // Local immediate preview
      const localUrl = URL.createObjectURL(file);
      setScreenshotPreview(localUrl);

      const toastId = toast.loading("Uploading winning screenshot...");
      const uploadedUrl = await uploadMatchScreenshot(file);
      setScreenshotUrl(uploadedUrl);
      toast.success("Winning screenshot uploaded successfully!", { id: toastId });
    } catch (err: any) {
      console.error("Upload error:", err);
      toast.error(err.message || "Failed to upload screenshot. Please try again.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleConfirmVerification = async () => {
    if (!verifyingMatch) return;

    if (claim === "I_WON" && !screenshotUrl) {
      toast.error("Please upload your Ludo King winning screenshot first!");
      return;
    }

    try {
      setIsSubmitting(true);
      const token = await user?.getIdToken();

      const res = await fetch('/api/matches/settle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          matchId: verifyingMatch.id,
          screenshotUrl: claim === "I_WON" ? screenshotUrl : null,
          claim
        })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to verify result');
      }

      const resData = data.result || {};
      setVerifiedResult(resData);

      if (resData.won) {
        toast.success(`Victory! You won 🪙 ${resData.prize} coins!`, {
          icon: '🏆',
          duration: 6000
        });
      } else {
        toast("Match result recorded. Better luck next time!");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to verify result");
    } finally {
      setIsSubmitting(false);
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
                    Entry: 🪙 {match.entryAmount} | Pool: 🪙 {match.poolAmount} | Winner Prize: <span className="text-neon-cyan font-bold">🪙 {match.winnerPrize || (match.entryAmount * 1.9)}</span>
                  </p>
                  
                  {match.status === 'WAITING' && (
                    <WaitingMatchCountdown match={match} onAutoCancel={handleCancelMatch} />
                  )}

                  {match.status === 'MATCHED' && !match.roomCode && (
                    <div className="mt-4 bg-[#0a0a0f] border border-neon-cyan/30 p-4 rounded-xl flex items-center gap-3 shadow-[0_0_15px_rgba(0,245,212,0.15)] animate-pulse">
                      <Loader2 className="animate-spin text-neon-cyan shrink-0" size={20} />
                      <div>
                        <p className="text-sm font-semibold text-white">Opponent joined! Generating room code...</p>
                        <p className="text-xs text-gray-400">Setting up the Ludo King room code. Please wait a moment...</p>
                      </div>
                    </div>
                  )}

                  {(match.status === 'ROOM_READY' || match.status === 'PLAYING') && match.roomCode && (
                    <motion.div 
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="mt-4 bg-[#0a0a0f] border border-neon-purple/30 p-4 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-[inset_0_0_20px_rgba(157,78,221,0.1)]"
                    >
                      <div className="flex-1 w-full sm:w-auto">
                        <span className="text-gray-400 block mb-2 text-xs uppercase tracking-wider font-semibold">Ludo King Room Code:</span>
                        <div className="flex items-center gap-2">
                          <span className="text-3xl font-mono tracking-widest text-white bg-black/60 px-4 py-2 rounded-lg border border-neon-purple/40 shadow-[0_0_15px_rgba(157,78,221,0.25)] font-black">
                            {match.roomCode}
                          </span>
                          <button 
                            onClick={() => copyRoomCode(match.roomCode)}
                            className="p-3 bg-neon-purple/20 hover:bg-neon-purple/30 text-neon-purple border border-neon-purple/40 rounded-lg transition-colors flex items-center gap-1 text-xs font-bold"
                            title="Copy Room Code"
                          >
                            <Copy size={16} /> Copy
                          </button>
                        </div>
                        
                        <div className="mt-4 flex flex-col space-y-2">
                          <p className="text-xs text-yellow-400/90 flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-ping" />
                            Play game on Ludo King using this room code. Take a winning screenshot at the end!
                          </p>
                          <motion.button 
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => handleOpenVerifyModal(match)}
                            className="w-full bg-gradient-to-r from-neon-purple via-pink-600 to-neon-pink text-white font-bold py-3 rounded-lg hover:opacity-95 transition-all text-sm shadow-[0_0_15px_rgba(255,0,127,0.35)] flex items-center justify-center gap-2"
                          >
                            <Trophy size={16} />
                            Verify Result & Upload Screenshot
                          </motion.button>
                        </div>
                      </div>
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
                  className="glass-card p-6 flex justify-between items-center gap-4 opacity-80 hover:opacity-100 transition-all cursor-default"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-gray-800 flex items-center justify-center shrink-0">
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
                      <p className="text-sm text-gray-400 mt-0.5">
                        {isCancelled
                          ? `🪙 ${match.entryAmount} Refunded (${match.cancelReason === 'USER_CANCELLED' ? 'Cancelled by you' : 'No opponent joined in 2m'})`
                          : won ? `Won 🪙 ${match.winnerPrize || (match.entryAmount * 1.9)}` : `Lost 🪙 ${match.entryAmount}`}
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
                <div className="text-right flex items-center gap-3">
                  {game.status === 'MATCHED' && (
                    <button
                      onClick={() => setActiveTab("ACTIVE")}
                      className="px-3 py-1.5 bg-gradient-to-r from-neon-purple to-neon-pink text-white rounded-lg text-xs font-bold hover:opacity-90 transition-all flex items-center gap-1 shadow-[0_0_10px_rgba(255,0,127,0.4)]"
                    >
                      <Swords size={12} /> Play
                    </button>
                  )}
                  <div>
                    <p className="font-bold text-neon-cyan">{game.status}</p>
                    <p className="text-xs text-gray-500 mt-1">
                      {new Date(game.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              </motion.div>
            ))
          )}
        </div>
      )}

      {/* VERIFY RESULT & SCREENSHOT UPLOAD MODAL */}
      <AnimatePresence>
        {verifyingMatch && (
          <div className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-4 backdrop-blur-md overflow-y-auto">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-[#0f0f18] border border-neon-purple/40 rounded-2xl w-full max-w-lg p-6 shadow-[0_0_35px_rgba(157,78,221,0.25)] relative my-8"
            >
              {/* Close Button */}
              <button 
                onClick={handleCloseVerifyModal}
                disabled={isSubmitting || isUploading}
                className="absolute top-4 right-4 p-2 text-gray-400 hover:text-white rounded-lg hover:bg-white/5 transition-colors disabled:opacity-30"
              >
                <X size={20} />
              </button>

              {/* STAGE A: RESULT DISPLAYED AFTER UPLOAD & VERIFY */}
              {verifiedResult ? (
                <div className="text-center py-4 space-y-5 animate-in fade-in zoom-in-95 duration-400">
                  <div className="w-20 h-20 mx-auto rounded-full bg-gradient-to-tr from-yellow-500/20 to-amber-300/30 border-2 border-yellow-400 flex items-center justify-center shadow-[0_0_25px_rgba(250,204,21,0.4)]">
                    {verifiedResult.won ? (
                      <Trophy size={42} className="text-yellow-400 animate-bounce" />
                    ) : (
                      <AlertTriangle size={42} className="text-red-400" />
                    )}
                  </div>

                  <div>
                    <h3 className={`text-2xl font-black tracking-wide ${verifiedResult.won ? 'text-transparent bg-clip-text bg-gradient-to-r from-yellow-300 via-amber-200 to-yellow-500' : 'text-red-400'}`}>
                      {verifiedResult.won ? '🏆 VICTORY! MATCH VERIFIED' : 'MATCH SETTLED'}
                    </h3>
                    <p className="text-gray-300 text-sm mt-1">
                      {verifiedResult.won 
                        ? `Congratulations! 🪙 ${verifiedResult.prize} coins have been added to your wallet.` 
                        : 'Match outcome has been registered.'}
                    </p>
                  </div>

                  {/* Screenshot proof preview if available */}
                  {verifiedResult.screenshotUrl && (
                    <div className="bg-black/50 border border-gray-800 rounded-xl p-3 relative max-w-xs mx-auto">
                      <div className="flex items-center justify-between text-xs text-gray-400 mb-2">
                        <span className="flex items-center gap-1 text-green-400 font-semibold">
                          <ShieldCheck size={14} /> Verified Winning Proof
                        </span>
                        <button
                          type="button"
                          onClick={() => setPreviewImage(verifiedResult.screenshotUrl)}
                          className="text-neon-cyan hover:underline flex items-center gap-1"
                        >
                          <Eye size={12} /> View Full
                        </button>
                      </div>
                      <img 
                        src={verifiedResult.screenshotUrl} 
                        alt="Winning Proof" 
                        className="w-full h-44 object-cover rounded-lg border border-gray-700/60"
                      />
                    </div>
                  )}

                  <div className="pt-2">
                    <button
                      onClick={handleCloseVerifyModal}
                      className="w-full py-3.5 bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold rounded-xl hover:opacity-95 shadow-[0_0_20px_rgba(157,78,221,0.3)] transition-all"
                    >
                      Awesome! Continue Playing
                    </button>
                  </div>
                </div>
              ) : (
                /* STAGE B: PROOF UPLOAD & CLAIM SUBMISSION */
                <div className="space-y-5">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-neon-purple/20 border border-neon-purple/40 flex items-center justify-center text-neon-purple">
                      <Trophy size={20} />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-white">Verify Match Result</h3>
                      <p className="text-xs text-gray-400">
                        Upload Ludo King winning screenshot to claim your prize
                      </p>
                    </div>
                  </div>

                  {/* Match Info Badge */}
                  <div className="bg-[#141422] border border-gray-800 rounded-xl p-3 flex justify-between items-center text-sm">
                    <div>
                      <span className="text-gray-400 text-xs block">Match ID</span>
                      <span className="font-mono font-bold text-neon-cyan">{verifyingMatch.matchId}</span>
                    </div>
                    <div>
                      <span className="text-gray-400 text-xs block">Entry Fee</span>
                      <span className="font-bold text-white">🪙 {verifyingMatch.entryAmount}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-gray-400 text-xs block">Winner Prize</span>
                      <span className="font-black text-green-400">
                        🪙 {verifyingMatch.winnerPrize || (verifyingMatch.entryAmount * 1.9)}
                      </span>
                    </div>
                  </div>

                  {/* Outcome Selector */}
                  <div>
                    <label className="text-xs text-gray-400 block mb-2 font-semibold uppercase tracking-wider">
                      Select Your Result:
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setClaim("I_WON")}
                        className={`p-3 rounded-xl border font-bold text-sm flex items-center justify-center gap-2 transition-all ${claim === 'I_WON' ? 'bg-green-500/20 border-green-500 text-green-400 shadow-[0_0_15px_rgba(34,197,94,0.2)]' : 'bg-[#141422] border-gray-800 text-gray-400 hover:text-white'}`}
                      >
                        <Trophy size={16} /> I Won The Match
                      </button>
                      <button
                        type="button"
                        onClick={() => setClaim("I_LOST")}
                        className={`p-3 rounded-xl border font-bold text-sm flex items-center justify-center gap-2 transition-all ${claim === 'I_LOST' ? 'bg-red-500/20 border-red-500 text-red-400 shadow-[0_0_15px_rgba(239,68,68,0.2)]' : 'bg-[#141422] border-gray-800 text-gray-400 hover:text-white'}`}
                      >
                        <X size={16} /> I Lost The Match
                      </button>
                    </div>
                  </div>

                  {claim === "I_WON" ? (
                    /* SCREENSHOT UPLOAD SECTION */
                    <div className="space-y-3">
                      <label className="text-xs text-gray-300 font-semibold block flex items-center justify-between">
                        <span>Ludo King Winning Screenshot:</span>
                        <span className="text-[11px] text-neon-pink font-normal">* Required for verification</span>
                      </label>

                      <input 
                        type="file" 
                        accept="image/*"
                        ref={fileInputRef}
                        onChange={handleFileChange}
                        className="hidden" 
                      />

                      {screenshotPreview ? (
                        <div className="bg-[#0a0a12] border border-green-500/40 rounded-xl p-3 relative group">
                          <img 
                            src={screenshotPreview} 
                            alt="Screenshot Preview" 
                            className="w-full h-48 object-cover rounded-lg border border-gray-700" 
                          />

                          {isUploading ? (
                            <div className="absolute inset-0 bg-black/75 backdrop-blur-sm rounded-xl flex flex-col items-center justify-center gap-2">
                              <Loader2 className="animate-spin text-neon-purple" size={32} />
                              <span className="text-xs text-white font-bold">Uploading screenshot to secure cloud...</span>
                            </div>
                          ) : (
                            <div className="mt-3 flex items-center justify-between">
                              <span className="text-xs text-green-400 font-medium flex items-center gap-1.5">
                                <Check size={14} className="bg-green-500/20 rounded-full p-0.5 text-green-400" />
                                Screenshot attached & ready
                              </span>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => setPreviewImage(screenshotPreview)}
                                  className="px-2.5 py-1 text-xs bg-white/10 hover:bg-white/20 text-white rounded-lg flex items-center gap-1"
                                >
                                  <Eye size={12} /> View
                                </button>
                                <button
                                  type="button"
                                  onClick={() => fileInputRef.current?.click()}
                                  className="px-2.5 py-1 text-xs bg-neon-purple/20 hover:bg-neon-purple/30 text-neon-purple rounded-lg font-semibold"
                                >
                                  Change
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div 
                          onClick={() => !isUploading && fileInputRef.current?.click()}
                          className="border-2 border-dashed border-neon-purple/40 hover:border-neon-purple/80 bg-[#12121f]/60 hover:bg-[#12121f] rounded-xl p-6 text-center cursor-pointer transition-all group"
                        >
                          <div className="w-12 h-12 mx-auto rounded-full bg-neon-purple/10 border border-neon-purple/30 flex items-center justify-center text-neon-purple group-hover:scale-110 transition-transform mb-3">
                            <UploadCloud size={24} />
                          </div>
                          <p className="text-sm font-bold text-white">
                            Tap to upload Ludo King victory screenshot
                          </p>
                          <p className="text-xs text-gray-400 mt-1">
                            PNG, JPG, or WEBP up to 10MB
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="bg-red-500/10 border border-red-500/20 p-4 rounded-xl text-xs text-red-300 space-y-1">
                      <p className="font-bold flex items-center gap-1">
                        <AlertTriangle size={14} /> Reporting Match Loss:
                      </p>
                      <p className="text-red-300/80">
                        Confirming loss will award the prize to your opponent and conclude the match. This action cannot be reversed.
                      </p>
                    </div>
                  )}

                  {/* Submit Button */}
                  <div className="pt-2">
                    <motion.button
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={handleConfirmVerification}
                      disabled={isSubmitting || isUploading || (claim === "I_WON" && !screenshotUrl)}
                      className="w-full py-3.5 bg-gradient-to-r from-neon-purple via-pink-600 to-neon-pink text-white font-bold rounded-xl hover:opacity-95 transition-all text-sm shadow-[0_0_20px_rgba(255,0,127,0.3)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 size={18} className="animate-spin" />
                          Verifying Result...
                        </>
                      ) : isUploading ? (
                        <>
                          <Loader2 size={18} className="animate-spin" />
                          Uploading Screenshot...
                        </>
                      ) : claim === "I_WON" ? (
                        <>
                          <ShieldCheck size={18} />
                          Submit Proof & Claim 🪙 {verifyingMatch.winnerPrize || (verifyingMatch.entryAmount * 1.9)}
                        </>
                      ) : (
                        <>
                          <Check size={18} />
                          Confirm Match Loss
                        </>
                      )}
                    </motion.button>
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* FULLSCREEN IMAGE PREVIEW MODAL */}
      <AnimatePresence>
        {previewImage && (
          <div 
            onClick={() => setPreviewImage(null)}
            className="fixed inset-0 bg-black/90 z-[60] flex items-center justify-center p-4 backdrop-blur-sm cursor-zoom-out"
          >
            <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center">
              <button 
                onClick={() => setPreviewImage(null)}
                className="absolute -top-10 right-0 text-white hover:text-gray-300 p-2"
              >
                <X size={24} />
              </button>
              <img 
                src={previewImage} 
                alt="Enlarged Proof Screenshot" 
                className="max-w-full max-h-[85vh] object-contain rounded-xl border border-gray-700 shadow-2xl"
              />
            </div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
