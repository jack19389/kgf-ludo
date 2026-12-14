"use client";

import { useState, useEffect, useMemo } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import { useSettings } from "@/providers/SettingsProvider";
import { calculateMatchFee } from "@/lib/utils/fee";
import { Loader2, Users, Flame, Search, X, AlertCircle, PlusCircle } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "@/lib/firebase/config";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { useRouter } from "next/navigation";
import CreateGameSection from "./CreateGameSection";
import {
  GAME_MODES,
  GameMode,
  MAX_GAME_AMOUNT,
  MAX_GAME_AMOUNT_DIGITS,
  OPEN_PUBLIC_GAME_STATUSES,
  isRecordInGameMode,
  normalizeGameMode,
  sanitizeGameAmountInput,
} from "@/lib/matches/constants";

interface PublicGamesLobbyProps {
  matchPrices?: any[];
  gameMode?: GameMode;
}

export default function PublicGamesLobby({
  matchPrices,
  gameMode: propGameMode,
}: PublicGamesLobbyProps = {}) {
  const { user, profile } = useAuth();
  const { gameMode: contextGameMode } = useGameMode();
  const { platformSettings } = useSettings();
  const activeMode = normalizeGameMode(propGameMode ?? contextGameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;

  const router = useRouter();
  const [games, setGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortBy, setSortBy] = useState<"AMOUNT" | "NEWEST">("AMOUNT");
  const [showCreateGame, setShowCreateGame] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());

  // Periodically refresh current time only while open listings exist
  useEffect(() => {
    if (games.length === 0) return;
    const timer = setInterval(() => {
      setCurrentTime(Date.now());
    }, 5000);
    return () => clearInterval(timer);
  }, [games.length]);

  // Listen to open/waiting public games in real-time from Firestore
  useEffect(() => {
    if (!db) return;

    const q = query(
      collection(db, 'publicGames'),
      where('status', 'in', OPEN_PUBLIC_GAME_STATUSES)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const activeGames: any[] = [];
      const now = Date.now();

      snapshot.forEach((doc) => {
        const data = doc.data();
        // Client-side filter for expired or invalid games
        if (
          OPEN_PUBLIC_GAME_STATUSES.includes(data.status) &&
          !data.joinedBy &&
          (!data.expiresAt || data.expiresAt > now)
        ) {
          activeGames.push({ id: doc.id, ...data });
        }
      });

      setGames(activeGames);
      setLoading(false);
    }, (error) => {
      console.error("Public Lobby Error:", error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // Smart filtering and sorting
  const { openGames, displayedGames, searchAmount, searchError } = useMemo(() => {
    // 1. Exclude expired, cancelled, already joined, or opposite game mode listings
    const validOpen = games.filter((game) => {
      if (!OPEN_PUBLIC_GAME_STATUSES.includes(game.status)) return false;
      if (game.joinedBy) return false;
      if (game.expiresAt && game.expiresAt <= currentTime) return false;
      if (!isRecordInGameMode(game, activeMode)) return false;
      return true;
    });

    // 2. Parse search query: accept numeric values, ignore leading/trailing spaces
    const trimmed = searchQuery.trim();
    const sanitized = trimmed.replace(/,/g, '');
    let targetAmount: number | null = null;
    let errorMsg: string | null = null;

    if (trimmed === '') {
      targetAmount = null;
    } else if (/^\d+$/.test(sanitized)) {
      const parsed = parseInt(sanitized, 10);
      if (parsed > MAX_GAME_AMOUNT) {
        targetAmount = MAX_GAME_AMOUNT;
        errorMsg = `Maximum amount is ${MAX_GAME_AMOUNT_DIGITS} digits (${MAX_GAME_AMOUNT.toLocaleString('en-US')})`;
      } else if (parsed > 0) {
        targetAmount = parsed;
      } else {
        // Zero or negative: must not be treated as a valid search
        targetAmount = null;
        errorMsg = 'Enter an amount greater than 0';
      }
    } else {
      // Non-numeric characters or negative numbers
      targetAmount = null;
      errorMsg = 'Please enter a valid numeric amount';
    }

    // 3. Smart Amount Filtering: entry amount >= searched amount
    const filtered = validOpen.filter((game) => {
      if (targetAmount === null) return true;
      const fee = Number(game.entryFee ?? game.entryAmount ?? 0);
      return fee >= targetAmount;
    });

    // 4. Sorting: By entry amount ascending (lowest first) or newest creation time
    filtered.sort((a, b) => {
      const timeA = Number(a.createdAt || 0);
      const timeB = Number(b.createdAt || 0);
      if (sortBy === "NEWEST") {
        return timeB - timeA;
      }
      const feeA = Number(a.entryFee ?? a.entryAmount ?? 0);
      const feeB = Number(b.entryFee ?? b.entryAmount ?? 0);
      if (feeA !== feeB) {
        return feeA - feeB; // Ascending by entry amount
      }
      return timeB - timeA; // Newest first on tie
    });

    return {
      openGames: validOpen,
      displayedGames: filtered,
      searchAmount: targetAmount,
      searchError: errorMsg,
    };
  }, [games, searchQuery, sortBy, currentTime, activeMode]);

  const executeJoinGame = async (
    gameId: string,
    entryFee: number
  ) => {
    if (!profile) return;
    const userBal = Number(profile.balance || 0);
    if (userBal < 0) {
      toast.error(`Outstanding penalty debt of ${Math.abs(userBal)} coins. Clear your negative balance before joining a match.`);
      return;
    }
    if (userBal < entryFee) {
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
        body: JSON.stringify({
          gameId,
          expectedGameMode: activeMode,
        })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to join game');
      }

      if (typeof window !== "undefined") {
        try {
          if (data.matchId) window.sessionStorage.setItem(`kgf_redirected_match_${data.matchId}`, "true");
          window.sessionStorage.setItem(`kgf_redirected_game_${gameId}`, "true");
        } catch { }
      }
      toast.success(
        data.roomCodeReady
          ? "Joined game! Room code is ready in Active Matches."
          : "Joined game! Redirecting to Matches..."
      );
      router.push(`/matches?mode=${activeMode}`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setJoiningId(null);
    }
  };

  const handleJoinGameTap = (game: any, entryFee: number) => {
    if (!profile) return;
    const userBal = Number(profile.balance || 0);
    if (userBal < 0) {
      toast.error(`Outstanding penalty debt of ${Math.abs(userBal)} coins. Clear your negative balance before joining a match.`);
      return;
    }
    if (userBal < entryFee) {
      toast.error(`Insufficient balance. You need ${entryFee} coins.`);
      return;
    }
    void executeJoinGame(game.id, entryFee);
  };

  return (
    <div className="space-y-4">
      {/* Lobby Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-white">
          <Flame className={isOneKill ? "text-[#B76CFF] shrink-0" : "text-orange-500 shrink-0"} size={20} />
          {isOneKill ? "LIVE 1 KILL GAMES" : "LIVE PUBLIC GAMES"}
        </h3>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSortBy((prev) => (prev === "AMOUNT" ? "NEWEST" : "AMOUNT"))}
            className={`text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors ${isOneKill
              ? "bg-[#191124] border-[#49305F] text-[#A7A0B2] hover:border-[#B76CFF] hover:text-white"
              : "bg-[#14141e] border-white/10 hover:border-neon-cyan/40 text-gray-300 hover:text-neon-cyan"
              }`}
            title="Toggle listing sort order"
          >
            Sort: {sortBy === "AMOUNT" ? "Lowest Fee" : "Newest"}
          </button>
          {!loading && (
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-gray-300 w-fit">
              {displayedGames.length} {displayedGames.length === 1 ? 'Game' : 'Games'} Open
            </span>
          )}
        </div>
      </div>

      {/* Smart Game Amount Search Bar + Create Your Game Area */}
      <div className="space-y-2.5">
        <div className="flex flex-col min-[360px]:flex-row gap-2 sm:gap-2.5 items-stretch min-[360px]:items-center">
          <search className="relative flex-1 min-w-0 flex items-center">
            <div className="absolute left-3 sm:left-3.5 flex items-center pointer-events-none text-gray-400">
              <Search size={17} className={isOneKill ? "text-[#B76CFF]" : "text-neon-cyan/80"} />
            </div>
            <input
              id="game-amount-search"
              type="text"
              inputMode="numeric"
              pattern="\d{1,7}"
              maxLength={MAX_GAME_AMOUNT_DIGITS}
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(sanitizeGameAmountInput(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearchQuery("");
                }
              }}
              placeholder="Search amount"
              className={`w-full appearance-none border text-white placeholder-gray-500 pl-9 sm:pl-11 pr-10 sm:pr-24 py-2.5 sm:py-3 min-h-[46px] sm:min-h-[48px] rounded-xl text-base font-medium transition-all shadow-inner focus:outline-none ${isOneKill
                ? "bg-[#191124] border-[#49305F] text-white placeholder-[#A7A0B2] hover:border-[#B76CFF]/70 focus:border-[#B76CFF] focus:ring-1 focus:ring-[#B76CFF]"
                : "bg-[#14141e] border-gray-700/80 hover:border-gray-600 focus:border-neon-purple focus:ring-1 focus:ring-neon-purple"
                }`}
              aria-label="Search game amount"
            />
            {searchQuery && (
              <button
                id="clear-search-button"
                type="button"
                onClick={() => setSearchQuery("")}
                title="Clear search"
                aria-label="Clear search"
                className="absolute right-1.5 sm:right-3 px-2 sm:px-2.5 py-1.5 bg-white/5 hover:bg-neon-pink/20 text-gray-300 hover:text-neon-pink border border-white/10 hover:border-neon-pink/40 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-all min-w-[34px] min-h-[34px] sm:min-w-[36px] sm:min-h-[36px] active:scale-95"
              >
                <X size={15} />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}
          </search>

          <button
            type="button"
            onClick={() => setShowCreateGame((prev) => !prev)}
            aria-expanded={showCreateGame}
            aria-controls="public-lobby-create-game"
            className={`px-2.5 min-[375px]:px-3 sm:px-4 py-2.5 sm:py-3 min-h-[46px] sm:min-h-[48px] rounded-xl font-bold text-[11px] min-[375px]:text-xs sm:text-sm flex items-center justify-center gap-1.5 sm:gap-2 transition-all shrink-0 whitespace-nowrap active:scale-[0.98] ${showCreateGame
              ? isOneKill
                ? "bg-[#B76CFF] text-white border border-[#E0B3FF] shadow-[0_0_16px_rgba(183,108,255,0.4)]"
                : "bg-[#1a1a28] text-neon-cyan border border-neon-cyan/60 shadow-[0_0_14px_rgba(0,245,212,0.18)]"
              : isOneKill
                ? "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white hover:brightness-110 shadow-[0_0_16px_rgba(183,108,255,0.34)]"
                : "bg-gradient-to-r from-neon-purple to-neon-pink text-white hover:opacity-90 shadow-[0_0_15px_rgba(139,92,246,0.3)]"
              }`}
          >
            {showCreateGame ? (
              <X className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
            ) : (
              <PlusCircle className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" />
            )}
            <span>{showCreateGame ? "Close Create" : "Create Your Game"}</span>
          </button>
        </div>

        {/* Expandable Create Your Game Panel inside Live Public Games */}
        {showCreateGame && (
          <div id="public-lobby-create-game" className="pt-1 animate-in fade-in slide-in-from-top-2 duration-200">
            <CreateGameSection
              gameMode={activeMode}
              matchPrices={matchPrices}
              initialFee={searchAmount}
              onCreated={() => setShowCreateGame(false)}
              onCancel={() => setShowCreateGame(false)}
            />
          </div>
        )}

        {/* Search Helper or Feedback Badge */}
        {searchError ? (
          <div className="flex items-center gap-1.5 text-xs text-yellow-400 bg-yellow-500/10 border border-yellow-500/20 px-3 py-2 rounded-lg">
            <AlertCircle size={14} className="shrink-0" />
            <span>{searchError} — showing all available games</span>
          </div>
        ) : searchAmount !== null ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-neon-cyan/5 border border-neon-cyan/30 px-3 py-2 rounded-lg text-gray-300">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-neon-cyan animate-pulse shrink-0" />
              <span>
                Amount <strong className="text-neon-cyan font-bold">≥ 🪙 {searchAmount}</strong>
              </span>
              <span className="text-gray-400 font-medium">
                ({displayedGames.length} {displayedGames.length === 1 ? 'game' : 'games'})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="text-neon-pink hover:underline font-semibold flex items-center gap-1 shrink-0 min-h-[28px]"
            >
              <X size={12} /> Clear
            </button>
          </div>
        ) : null}
      </div>

      {/* Game List Display */}
      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="animate-spin text-neon-cyan" size={24} />
        </div>
      ) : openGames.length === 0 ? (
        <div className="glass-card p-5 sm:p-8 text-center border-dashed border-2 border-gray-700/50 rounded-xl space-y-3">
          <div>
            <p className="text-gray-400 text-sm sm:text-base font-medium">No public games waiting right now.</p>
            <p className="text-xs sm:text-sm text-gray-500 mt-1">Create one and invite opponents instantly.</p>
          </div>
          {!showCreateGame && (
            <button
              type="button"
              onClick={() => setShowCreateGame(true)}
              className={`w-full sm:w-auto px-5 py-3 min-h-[44px] rounded-xl bg-gradient-to-r text-white text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 ${isOneKill
                ? "from-[#7E22CE] to-[#C026D3] shadow-[0_0_16px_rgba(183,108,255,0.32)]"
                : "from-neon-purple to-neon-pink shadow-[0_0_15px_rgba(139,92,246,0.28)]"
                }`}
            >
              <PlusCircle size={16} /> Create Your Game
            </button>
          )}
        </div>
      ) : displayedGames.length === 0 ? (
        <div className="glass-card p-5 sm:p-8 text-center border-dashed border-2 border-neon-purple/40 rounded-xl space-y-3">
          <div className="w-12 h-12 rounded-full bg-neon-purple/10 border border-neon-purple/30 flex items-center justify-center mx-auto text-neon-purple">
            <Search size={22} />
          </div>
          <h4 className="text-base sm:text-lg font-bold text-white">
            No games found for this amount.
          </h4>
          <p className="text-xs sm:text-sm text-gray-400 max-w-md mx-auto">
            No open tables with entry amount ≥{" "}
            <span className="text-neon-cyan font-bold">🪙 {searchAmount}</span>.
          </p>
          <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
            {searchAmount && !showCreateGame && (
              <button
                type="button"
                onClick={() => setShowCreateGame(true)}
                className="w-full sm:w-auto px-4 py-3 min-h-[44px] rounded-xl bg-neon-cyan text-black text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2"
              >
                <PlusCircle size={16} /> Create 🪙 {searchAmount} Game
              </button>
            )}
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="w-full sm:w-auto px-4 py-3 min-h-[44px] rounded-xl bg-gradient-to-r from-neon-purple to-neon-pink text-white text-xs sm:text-sm font-bold hover:opacity-90 active:scale-[0.98] transition-all shadow-[0_0_15px_rgba(157,78,221,0.3)] inline-flex items-center justify-center gap-2"
            >
              <X size={16} /> View All Games
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          {displayedGames.map((game) => {
            const entryAmount = Number(game.entryFee ?? game.entryAmount ?? 0);
            const winnerPrize =
              game.potentialWinnerPrize ??
              game.winnerPrize ??
              calculateMatchFee(entryAmount, 2, platformSettings?.feeConfig).winnerPrize;
            const isOwnGame = game.creatorId === profile?.uid;
            const minutesAgo = Math.max(0, Math.floor((currentTime - (game.createdAt || currentTime)) / 60000));

            return (
              <div
                key={game.id}
                className={`glass-card p-3.5 sm:p-4 rounded-xl border transition-colors flex flex-col justify-between ${isOneKill
                  ? "bg-[#140E1D] border-[#49305F] hover:border-[#B76CFF] shadow-[0_0_18px_rgba(183,108,255,0.12)]"
                  : "border-gray-800 hover:border-gray-600"
                  }`}
              >
                <div className="flex justify-between items-start gap-2 mb-3 sm:mb-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse shrink-0"></span>
                      <span className="text-[11px] font-bold text-green-400">OPEN</span>
                      {isOneKill && (
                        <span className="px-1.5 py-0.5 rounded bg-[#191124] border border-[#B76CFF]/60 text-[9px] font-extrabold text-[#E0B3FF] uppercase">
                          1 Kill
                        </span>
                      )}
                    </div>
                    <h4 className="font-bold text-white text-base sm:text-lg truncate">
                      {game.creatorName || "Anonymous Player"}
                    </h4>
                    <p className="text-[11px] sm:text-xs text-gray-500">
                      Created {minutesAgo === 0 ? "just now" : `${minutesAgo}m ago`}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[11px] sm:text-xs text-gray-500 mb-0.5">Entry Fee</div>
                    <div className="font-bold text-white text-lg sm:text-xl">🪙 {entryAmount}</div>
                  </div>
                </div>

                <div className={`flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm p-2.5 rounded-lg mb-3 sm:mb-4 border ${isOneKill ? "bg-[#191124] border-[#49305F]" : "bg-black/20 border-transparent"}`}>
                  <span className="text-gray-400 flex items-center gap-1.5">
                    <Users size={14} /> 1 / 2
                    {game.hasRoomCode && (
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded border font-bold ${isOneKill
                          ? "bg-[#191124] text-[#E0B3FF] border-[#49305F]"
                          : "bg-neon-cyan/10 text-neon-cyan border-neon-cyan/30"
                          }`}
                      >
                        ROOM READY
                      </span>
                    )}
                  </span>
                  <span className="text-gray-400">
                    Prize:{" "}
                    <span
                      className={`font-bold ${isOneKill
                        ? "text-[#E0B3FF] drop-shadow-[0_0_4px_rgba(183,108,255,0.5)]"
                        : "text-neon-cyan drop-shadow-[0_0_2px_rgba(0,245,212,0.8)]"
                        }`}
                    >
                      🪙 {winnerPrize}
                    </span>
                  </span>
                </div>

                {isOwnGame ? (
                  <div className="w-full text-center py-3 min-h-[46px] flex items-center justify-center bg-gray-800/50 text-gray-400 font-bold rounded-xl text-xs sm:text-sm border border-gray-700">
                    YOUR GAME
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleJoinGameTap(game, entryAmount)}
                    disabled={joiningId !== null}
                    className={`w-full border transition-all py-3 min-h-[46px] rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] ${isOneKill
                      ? "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] hover:brightness-110 text-white border-[#B76CFF]/60 shadow-[0_0_14px_rgba(183,108,255,0.28)]"
                      : "bg-white/5 hover:bg-neon-cyan hover:text-black border-neon-cyan/50 text-neon-cyan"
                      }`}
                  >
                    {joiningId === game.id ? <Loader2 className="animate-spin" size={18} /> : "JOIN GAME"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
