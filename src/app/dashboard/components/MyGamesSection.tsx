"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/providers/AuthProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import { Loader2, Gamepad2, XCircle, Swords, ArrowRight, Eye, EyeOff, Flame, Clock } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firebase/config";
import { collection, query, where, or, onSnapshot } from "firebase/firestore";
import {
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  GameMode,
  MATCH_STATUSES,
  OPEN_PUBLIC_GAME_STATUSES,
  doesMatchBlockNewGameForUser,
  getMatchStatusLabel,
  getRoomCodeDeadlineAt,
  getVerifiedGameMode,
  hasUserSubmittedEvidence,
  isPublicGameActiveForUser,
  isRecordInGameMode,
  normalizeGameMode,
} from "@/lib/matches/constants";


export default function MyGamesSection({ gameMode: propGameMode }: { gameMode?: GameMode } = {}) {
  const { user, profile } = useAuth();
  const { gameMode: contextGameMode } = useGameMode();
  const activeMode = normalizeGameMode(propGameMode ?? contextGameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;
  const router = useRouter();
  const [rawGames, setRawGames] = useState<any[]>([]);
  const [userMatches, setUserMatches] = useState<any[]>([]);
  const [gamesLoaded, setGamesLoaded] = useState(false);
  const [matchesLoaded, setMatchesLoaded] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [revealedCodes, setRevealedCodes] = useState<Record<string, string>>({});
  const [loadingCodeId, setLoadingCodeId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());
  const autoExpiredIdsRef = useRef<Set<string>>(new Set());
  const autoExpiredRoomMatchIdsRef = useRef<Set<string>>(new Set());

  const hasActiveCountdown = useMemo(() => {
    const hasOpenGame = rawGames.some(
      (g) =>
        OPEN_PUBLIC_GAME_STATUSES.includes(g.status) &&
        !g.joinedBy &&
        Boolean(g.expiresAt)
    );
    const hasRoomCodeTimer = userMatches.some(
      (m) =>
        !m.roomCode &&
        !m.settled &&
        !FINALIZED_MATCH_STATUSES.includes(m.status) &&
        (m.status === MATCH_STATUSES.WAITING_FOR_ROOM_CODE ||
          m.status === MATCH_STATUSES.MATCH_READY)
    );
    return hasOpenGame || hasRoomCodeTimer;
  }, [rawGames, userMatches]);

  // Tick every 1s only while a listing expiration or room-code countdown timer is active
  useEffect(() => {
    if (!hasActiveCountdown) return;
    setCurrentTime(Date.now());
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [hasActiveCountdown]);

  useEffect(() => {
    if (!db || !profile?.uid) return;

    const uid = profile.uid;
    const qGames = query(
      collection(db, "publicGames"),
      or(where("creatorId", "==", uid), where("joinedBy", "==", uid))
    );

    const qMatches = query(
      collection(db, "matches"),
      or(where("playerA", "==", uid), where("playerB", "==", uid))
    );

    const unsubGames = onSnapshot(
      qGames,
      (snapshot) => {
        const games: any[] = [];
        snapshot.forEach((doc) => {
          games.push({ id: doc.id, ...doc.data() });
        });
        games.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setRawGames(games);
        setGamesLoaded(true);
      },
      (error) => {
        console.error("My Games Error:", error);
        setGamesLoaded(true);
      }
    );

    const unsubMatches = onSnapshot(
      qMatches,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((doc) => {
          list.push({ id: doc.id, ...doc.data() });
        });
        setUserMatches(list);
        setMatchesLoaded(true);
      },
      (error) => {
        console.error("My Games Matches Error:", error);
        setMatchesLoaded(true);
      }
    );

    return () => {
      unsubGames();
      unsubMatches();
    };
  }, [profile?.uid]);

  // Automatically expire & refund stale OPEN/WAITING games created by this user
  useEffect(() => {
    if (!user || !profile?.uid || rawGames.length === 0) return;

    const expiredWaiting = rawGames.filter(
      (g) =>
        g.creatorId === profile.uid &&
        OPEN_PUBLIC_GAME_STATUSES.includes(g.status) &&
        !g.joinedBy &&
        g.expiresAt &&
        Number(g.expiresAt) <= currentTime &&
        !autoExpiredIdsRef.current.has(g.id)
    );

    if (expiredWaiting.length === 0) return;

    (async () => {
      try {
        const token = await user.getIdToken();
        for (const game of expiredWaiting) {
          autoExpiredIdsRef.current.add(game.id);
          const gameMode = getVerifiedGameMode(game.gameMode);
          await fetch("/api/public-games/expire", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              gameId: game.id,
              ...(gameMode ? { expectedGameMode: gameMode } : {}),
            }),
          }).catch(() => {
            autoExpiredIdsRef.current.delete(game.id);
          });
        }
      } catch {
        // Ignore transient token lookup failures
      }
    })();
  }, [rawGames, currentTime, user, profile?.uid]);

  // Automatically cancel & refund matches whose 4-minute room code upload timer expired
  useEffect(() => {
    if (!user || !profile?.uid || userMatches.length === 0) return;

    const expiredRoomMatches = userMatches.filter((m) => {
      if (
        Boolean(m.roomCode) ||
        (m.status !== MATCH_STATUSES.WAITING_FOR_ROOM_CODE && m.status !== MATCH_STATUSES.MATCH_READY) ||
        m.settled === true ||
        FINALIZED_MATCH_STATUSES.includes(m.status) ||
        autoExpiredRoomMatchIdsRef.current.has(m.id)
      ) {
        return false;
      }
      const deadlineAt = getRoomCodeDeadlineAt(m);
      return Boolean(deadlineAt && currentTime >= deadlineAt);
    });

    if (expiredRoomMatches.length === 0) return;

    (async () => {
      try {
        const token = await user.getIdToken();
        for (const m of expiredRoomMatches) {
          autoExpiredRoomMatchIdsRef.current.add(m.id);
          const verifiedMode = getVerifiedGameMode(m.gameMode);
          await fetch("/api/matches/room-code/expire", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              matchId: m.id,
              ...(verifiedMode ? { expectedGameMode: verifiedMode } : {}),
            }),
          }).catch(() => {
            autoExpiredRoomMatchIdsRef.current.delete(m.id);
          });
        }
      } catch {
        // Ignore transient token lookup failures
      }
    })();
  }, [userMatches, currentTime, user, profile?.uid]);

  const activeGames = useMemo(() => {
    if (!gamesLoaded || !matchesLoaded) return [];

    const matchesById = new Map<string, any>();
    const matchesByPublicGameId = new Map<string, any>();
    for (const m of userMatches) {
      matchesById.set(m.id, m);
      if (m.matchId) matchesById.set(m.matchId, m);
      if (m.publicGameId) matchesByPublicGameId.set(m.publicGameId, m);
    }

    const publicEntries = rawGames
      .map((game) => {
        const linkedMatch =
          (game.matchId ? matchesById.get(game.matchId) : null) ||
          matchesByPublicGameId.get(game.id) ||
          (game.gameId ? matchesByPublicGameId.get(game.gameId) : null) ||
          null;
        return { game, linkedMatch };
      })
      .filter(({ game, linkedMatch }) =>
        isPublicGameActiveForUser(game, linkedMatch, currentTime, profile?.uid)
      );

    // Also include confirmed direct/Quick Play matches without a publicGames doc
    const coveredMatchIds = new Set<string>(
      publicEntries
        .map(({ linkedMatch }) => linkedMatch?.id || linkedMatch?.matchId)
        .filter(Boolean)
    );

    const directMatches = userMatches
      .filter((m) => {
        if (m.publicGameId) return false;
        if (coveredMatchIds.has(m.id) || (m.matchId && coveredMatchIds.has(m.matchId))) return false;
        if (m.settled || m.decisionFinalized || FINALIZED_MATCH_STATUSES.includes(m.status)) return false;
        if (profile?.uid && hasUserSubmittedEvidence(m, profile.uid)) return false;
        return Boolean(m.playerB) || doesMatchBlockNewGameForUser(m, profile?.uid || "", currentTime);
      })
      .map((m) => ({
        game: {
          id: m.id,
          creatorId: m.playerA,
          creatorName: m.playerAName,
          joinedBy: m.playerB,
          joinedByName: m.playerBName,
          entryFee: m.entryAmount,
          status: m.playerB ? "MATCHED" : "WAITING",
          hasRoomCode: Boolean(m.roomCode),
          createdAt: m.createdAt,
          gameMode: m.gameMode,
          gameModeVerified: m.gameModeVerified,
          gameModeNeedsAdminReview: m.gameModeNeedsAdminReview,
          isDirectMatch: true,
        },
        linkedMatch: m,
      }));

    const combined = [...directMatches, ...publicEntries];
    return combined.filter(({ game, linkedMatch }) =>
      isRecordInGameMode(game, activeMode) || isRecordInGameMode(linkedMatch, activeMode)
    );
  }, [rawGames, userMatches, gamesLoaded, matchesLoaded, currentTime, profile?.uid, activeMode]);

  const handleToggleRoomCode = async (gameId: string) => {
    if (revealedCodes[gameId]) {
      setRevealedCodes((prev) => {
        const next = { ...prev };
        delete next[gameId];
        return next;
      });
      return;
    }

    try {
      setLoadingCodeId(gameId);
      const token = await user?.getIdToken();
      const res = await fetch(
        `/api/public-games/room-code?gameId=${encodeURIComponent(gameId)}&expectedGameMode=${encodeURIComponent(activeMode)}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load room code");
      if (!data.roomCode) {
        toast.error("No room code saved for this listing.");
        return;
      }
      setRevealedCodes((prev) => ({ ...prev, [gameId]: data.roomCode }));
    } catch (err: any) {
      toast.error(err.message || "Failed to load room code");
    } finally {
      setLoadingCodeId(null);
    }
  };

  const handleCancelGame = async (gameId: string) => {
    try {
      setCancellingId(gameId);
      const token = await user?.getIdToken();

      const res = await fetch("/api/public-games/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ gameId, expectedGameMode: activeMode }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to cancel game");
      }

      toast.success(
        data.message ||
        (data.refundedAmount
          ? `Game cancelled. 🪙 ${data.refundedAmount} coins refunded!`
          : "Game cancelled.")
      );
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setCancellingId(null);
    }
  };

  const loading = !gamesLoaded || !matchesLoaded;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-white">
          {isOneKill ? (
            <Flame className="text-[#B76CFF] shrink-0" size={20} />
          ) : (
            <Gamepad2 className="text-neon-pink shrink-0" size={20} />
          )}
          <span>{isOneKill ? "1 KILL – MY ACTIVE GAMES" : "LUDO CLASSIC – MY ACTIVE GAMES"}</span>
        </h3>
        {!loading && activeGames.length > 0 && (
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${isOneKill
              ? "bg-[#191124] border-[#49305F] text-[#E0B3FF]"
              : "bg-white/5 border-white/10 text-gray-300"
              }`}
          >
            {activeGames.length} Active
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="animate-spin text-neon-pink" size={24} />
        </div>
      ) : activeGames.length === 0 ? (
        <div className="glass-card p-6 sm:p-8 text-center border-dashed border-2 border-gray-700/50 rounded-xl">
          <p className="text-sm sm:text-base text-gray-500">No active games right now.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {activeGames.map(({ game, linkedMatch }) => {
            const isCreator = game.creatorId === profile?.uid;
            const opponentName = isCreator ? game.joinedByName : game.creatorName;
            const isWaiting = OPEN_PUBLIC_GAME_STATUSES.includes(game.status);
            const statusLabel = isWaiting
              ? "OPEN"
              : getMatchStatusLabel(linkedMatch?.status || game.status);
            const revealedCode = revealedCodes[game.id];

            return (
              <div
                key={game.id}
                className={`glass-card p-3.5 sm:p-4 lg:p-5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 ${isOneKill ? "bg-[#140E1D] border-[#49305F]" : "border-gray-800"}`}
              >
                <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 min-w-0 flex-1">
                  <div className={`text-center px-3 py-2 rounded-lg min-w-[76px] sm:min-w-[88px] shrink-0 border ${isOneKill ? "bg-[#191124] border-[#49305F]" : "bg-[#0a0a0f] border-white/5"}`}>
                    <div className={`text-[11px] ${isOneKill ? "text-[#A7A0B2]" : "text-gray-500"}`}>Entry</div>
                    <div className="font-bold text-white text-sm sm:text-base">🪙 {game.entryFee}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isOneKill && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-[#191124] text-[#E0B3FF] border border-[#B76CFF]/60">
                          1 KILL
                        </span>
                      )}
                      {isWaiting ? (
                        <>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-green-500/10 text-green-400 border border-green-500/30">
                            OPEN
                          </span>
                          {game.hasRoomCode && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-neon-cyan/10 text-neon-cyan border border-neon-cyan/30">
                              {revealedCode ? `ROOM: ${revealedCode}` : "ROOM CODE SAVED"}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-neon-cyan/20 text-neon-cyan border border-neon-cyan/40 animate-pulse">
                          {statusLabel.toUpperCase()}
                        </span>
                      )}
                    </div>

                    {isWaiting && (
                      <div className="flex items-center gap-2 text-xs text-yellow-400/90 mt-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-ping shrink-0" />
                        <span>Open in lobby — waiting for opponent...</span>
                      </div>
                    )}

                    {!isWaiting && opponentName && (
                      <div className="text-sm font-semibold text-white mt-1.5 flex items-center gap-1.5 min-w-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-neon-cyan animate-pulse shrink-0" />
                        <span className="truncate">vs {opponentName}</span>
                      </div>
                    )}

                    {(() => {
                      const isCreatorWaitingForCode =
                        isCreator &&
                        !isWaiting &&
                        linkedMatch &&
                        !linkedMatch.roomCode &&
                        (linkedMatch.status === MATCH_STATUSES.WAITING_FOR_ROOM_CODE ||
                          linkedMatch.status === MATCH_STATUSES.MATCH_READY);
                      if (!isCreatorWaitingForCode) return null;
                      const deadlineAt = getRoomCodeDeadlineAt(linkedMatch);
                      if (!deadlineAt) return null;
                      const remainingSec = Math.max(0, Math.floor((deadlineAt - currentTime) / 1000));
                      const mm = String(Math.floor(remainingSec / 60)).padStart(2, "0");
                      const ss = String(remainingSec % 60).padStart(2, "0");
                      const urgent = remainingSec <= 60;
                      return (
                        <div
                          className={`mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono font-bold ${urgent
                            ? "bg-red-500/15 border-red-500/40 text-red-300"
                            : "bg-amber-500/15 border-amber-500/40 text-amber-300"
                            }`}
                        >
                          <Clock size={12} className="animate-pulse shrink-0" />
                          <span>{`${mm}:${ss}`}</span>
                        </div>
                      );
                    })()}

                    <div className="text-xs text-gray-500 mt-1">
                      Created {new Date(game.createdAt).toLocaleTimeString()}
                    </div>
                  </div>
                </div>

                <div className="w-full sm:w-auto flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
                  {isWaiting && isCreator && !game.isDirectMatch && game.hasRoomCode && (
                    <button
                      type="button"
                      onClick={() => handleToggleRoomCode(game.id)}
                      disabled={loadingCodeId === game.id}
                      className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] bg-white/5 hover:bg-white/10 text-neon-cyan border border-white/10 rounded-xl text-xs sm:text-sm font-semibold transition-all disabled:opacity-50 whitespace-nowrap"
                    >
                      {loadingCodeId === game.id ? (
                        <Loader2 className="animate-spin" size={15} />
                      ) : revealedCode ? (
                        <EyeOff size={15} />
                      ) : (
                        <Eye size={15} />
                      )}
                      {revealedCode ? "Hide Code" : "View Code"}
                    </button>
                  )}

                  {isWaiting && isCreator && !game.isDirectMatch && (
                    <button
                      type="button"
                      onClick={() => handleCancelGame(game.id)}
                      disabled={cancellingId === game.id}
                      className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded-xl text-xs sm:text-sm font-bold transition-all disabled:opacity-50 active:scale-[0.98] whitespace-nowrap"
                    >
                      {cancellingId === game.id ? (
                        <Loader2 className="animate-spin" size={16} />
                      ) : (
                        <XCircle size={16} />
                      )}
                      Cancel Game
                    </button>
                  )}

                  {(!isWaiting || game.isDirectMatch) && (
                    <button
                      type="button"
                      onClick={() => router.push(`/matches?mode=${activeMode}`)}
                      className={`w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] bg-gradient-to-r text-white hover:opacity-90 rounded-xl text-xs sm:text-sm font-bold transition-all animate-pulse active:scale-[0.98] whitespace-nowrap ${isOneKill
                        ? "from-[#7E22CE] to-[#C026D3] shadow-[0_0_16px_rgba(183,108,255,0.32)]"
                        : "from-neon-purple to-neon-pink shadow-[0_0_15px_rgba(255,0,127,0.4)]"
                        }`}
                    >
                      <Swords size={16} />{" "}
                      {linkedMatch?.status === MATCH_STATUSES.WAITING_FOR_ROOM_CODE && isCreator
                        ? "Enter Room Code"
                        : "Enter Match & Room"}
                      <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
