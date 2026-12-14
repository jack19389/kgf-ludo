"use client";

import { useState, useEffect } from "react";
import { Search, Flame, Clock, ShieldAlert } from "lucide-react";
import toast from "react-hot-toast";
import {
  GAME_MODES,
  GameMode,
  isRecordAmbiguousGameMode,
  isRecordInGameMode,
} from "@/lib/matches/constants";

export default function AdminPublicGamesPage() {
  const [search, setSearch] = useState("");
  const [games, setGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("ALL");
  const [modeFilter, setModeFilter] = useState<"ALL" | "CLASSIC" | "ONE_KILL" | "NEEDS_REVIEW">("ALL");
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [bulkMigrating, setBulkMigrating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: () => void = () => {};

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, limit, onSnapshot, orderBy, query }) => {
        if (cancelled || !db) return;
        const q = query(collection(db, "publicGames"), orderBy("createdAt", "desc"), limit(250));
        unsubscribe = onSnapshot(q, (snapshot) => {
          const gameData: any[] = [];
          snapshot.forEach((doc) => {
            gameData.push({ id: doc.id, ...doc.data() });
          });
          setGames(gameData);
          setLoading(false);
        }, (error) => {
          console.error("Firestore Public Games Error:", error);
          toast.error(`DB Error: ${error.message}`);
          setLoading(false);
        });
      });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const handleAssignListingMode = async (recordId: string, gameMode: GameMode) => {
    try {
      setAssigningId(recordId);
      const { auth } = await import("@/lib/firebase/config");
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Not authenticated");
      const res = await fetch("/api/admin/game-modes/audit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "ASSIGN_MANUAL_MODE",
          recordType: "publicGame",
          recordId,
          gameMode,
          reason: `Manual admin classification from Public Games (${gameMode})`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Assignment failed");
      toast.success(`Listing ${recordId} classified as ${gameMode === "ONE_KILL" ? "1 Kill" : "Ludo Classic"}.`);
    } catch (err: any) {
      toast.error(err.message || "Failed to classify listing");
    } finally {
      setAssigningId(null);
    }
  };

  const handleBulkAssignListings = async (gameMode: GameMode) => {
    try {
      setBulkMigrating(true);
      const { auth } = await import("@/lib/firebase/config");
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Not authenticated");
      const res = await fetch("/api/admin/game-modes/audit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "BULK_ASSIGN_AMBIGUOUS",
          scope: "PUBLIC_GAMES",
          gameMode,
          reason: `Bulk admin classification from Public Games (${gameMode})`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Bulk classification failed");
      toast.success(
        `Classified ${data.updatedPublicGames || 0} legacy public listing(s) as ${gameMode === "ONE_KILL" ? "1 Kill" : "Ludo Classic"}.`
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to bulk classify listings");
    } finally {
      setBulkMigrating(false);
    }
  };

  const classicCount = games.filter((g) => isRecordInGameMode(g, GAME_MODES.CLASSIC)).length;
  const oneKillCount = games.filter((g) => isRecordInGameMode(g, GAME_MODES.ONE_KILL)).length;
  const reviewCount = games.filter((g) => isRecordAmbiguousGameMode(g)).length;

  const filteredGames = games
    .filter((g) => {
      if (modeFilter === "CLASSIC" && !isRecordInGameMode(g, GAME_MODES.CLASSIC)) return false;
      if (modeFilter === "ONE_KILL" && !isRecordInGameMode(g, GAME_MODES.ONE_KILL)) return false;
      if (modeFilter === "NEEDS_REVIEW" && !isRecordAmbiguousGameMode(g)) return false;
      return true;
    })
    .filter(
      (g) =>
        (g.gameId?.toLowerCase() || "").includes(search.toLowerCase()) ||
        (g.creatorName?.toLowerCase() || "").includes(search.toLowerCase())
    )
    .filter((g) => filter === "ALL" || g.status === filter);

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500">
      <header className="mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2">
            <Flame className="text-orange-500 shrink-0" /> Public Game Lobby
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Monitor user-created public waiting games and matches separated by mode.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white px-4 py-2.5 sm:py-2 rounded-lg focus:outline-none text-sm w-full sm:w-auto"
          >
            <option value="ALL">All Statuses</option>
            <option value="OPEN">Open</option>
            <option value="WAITING">Waiting (Legacy)</option>
            <option value="MATCHING">Matching</option>
            <option value="MATCHED">Matched</option>
            <option value="MATCH_READY">Match Ready (Legacy)</option>
            <option value="CLEANUP_PENDING">Cleanup Pending</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="EXPIRED">Expired</option>
          </select>
          <div className="relative w-full sm:w-auto">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input
              type="text"
              placeholder="Search ID or Creator..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2.5 sm:py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-full sm:w-64 text-sm"
            />
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 mb-5">
        {[
          { key: "ALL", label: `All Modes (${games.length})`, activeClass: "bg-white/15 text-white border-white/30" },
          { key: "CLASSIC", label: `Ludo Classic (${classicCount})`, activeClass: "bg-neon-cyan/20 text-neon-cyan border-neon-cyan/40" },
          { key: "ONE_KILL", label: `1 Kill (${oneKillCount})`, activeClass: "bg-[#191124] text-[#E0B3FF] border-[#B76CFF]" },
          { key: "NEEDS_REVIEW", label: `Needs Review (${reviewCount})`, activeClass: "bg-amber-500/20 text-amber-300 border-amber-500/40" },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setModeFilter(tab.key as any)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
              modeFilter === tab.key
                ? tab.activeClass
                : "bg-[#14141e] border-gray-800 text-gray-400 hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
        {reviewCount > 0 && (
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={bulkMigrating}
              onClick={() => handleBulkAssignListings(GAME_MODES.CLASSIC)}
              className="px-3 py-1.5 rounded-lg bg-neon-cyan/15 hover:bg-neon-cyan/25 text-neon-cyan border border-neon-cyan/40 text-xs font-bold disabled:opacity-50"
            >
              {bulkMigrating ? "Updating..." : "Set All Needs Review → Classic"}
            </button>
            <button
              type="button"
              disabled={bulkMigrating}
              onClick={() => handleBulkAssignListings(GAME_MODES.ONE_KILL)}
              className="px-3 py-1.5 rounded-lg bg-[#191124] hover:border-[#B76CFF] text-[#E0B3FF] border border-[#49305F] text-xs font-bold disabled:opacity-50"
            >
              {bulkMigrating ? "Updating..." : "Set All Needs Review → 1 Kill"}
            </button>
          </div>
        )}
      </div>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">Game ID</th>
                <th className="px-6 py-4 font-medium">Creator</th>
                <th className="px-6 py-4 font-medium">Financials</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium">Joined By</th>
                <th className="px-6 py-4 font-medium">Match ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-gray-500">Loading live public games...</td>
                </tr>
              ) : filteredGames.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-gray-500">No public games found.</td>
                </tr>
              ) : filteredGames.map((game) => (
                <tr key={game.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      {isRecordAmbiguousGameMode(game) ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-500/20 text-amber-300 border border-amber-500/40 inline-flex items-center gap-1">
                          <ShieldAlert size={11} /> NEEDS REVIEW
                        </span>
                      ) : game.gameMode === GAME_MODES.ONE_KILL ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-[#191124] text-[#E0B3FF] border border-[#B76CFF]/60 inline-flex items-center gap-1">
                          <Flame size={11} className="text-[#B76CFF]" /> 1 KILL
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/30">
                          CLASSIC
                        </span>
                      )}
                    </div>
                    <div className="font-mono font-medium text-white text-sm">{game.gameId || game.id}</div>
                    <div className="text-gray-600 text-xs mt-1">
                      {new Date(game.createdAt).toLocaleString()}
                    </div>
                    {isRecordAmbiguousGameMode(game) && (
                      <div className="flex gap-1.5 mt-2">
                        <button
                          type="button"
                          disabled={assigningId === game.id}
                          onClick={() => handleAssignListingMode(game.id, GAME_MODES.CLASSIC)}
                          className="px-2 py-0.5 bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/30 rounded text-[10px] font-bold"
                        >
                          Set Classic
                        </button>
                        <button
                          type="button"
                          disabled={assigningId === game.id}
                          onClick={() => handleAssignListingMode(game.id, GAME_MODES.ONE_KILL)}
                          className="px-2 py-0.5 bg-[#191124] text-[#E0B3FF] border border-[#49305F] rounded text-[10px] font-bold"
                        >
                          Set 1 Kill
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-white text-sm font-bold">{game.creatorName}</div>
                    <div className="text-gray-600 text-xs mt-1 font-mono">{game.creatorId?.substring(0, 8)}...</div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-gray-400 text-sm">Entry: <span className="font-bold text-white">🪙 {game.entryFee}</span></div>
                    <div className="text-gray-400 text-xs mt-1">Fee: {game.feePercent}% (🪙{game.potentialPlatformFee})</div>
                    <div className="text-gray-400 text-xs mt-1">Prize: <span className="text-neon-cyan font-bold">🪙{game.potentialWinnerPrize}</span></div>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`px-2 py-1 rounded text-xs font-bold w-max ${(game.status === 'OPEN' || game.status === 'WAITING') ? 'bg-green-500/10 text-green-400' :
                      (game.status === 'MATCH_READY' || game.status === 'MATCHED' || game.status === 'MATCHING') ? 'bg-neon-cyan/10 text-neon-cyan' :
                        (game.status === 'CANCELLED' || game.status === 'CLEANUP_PENDING') ? 'bg-gray-500/10 text-gray-400' :
                          'bg-red-500/10 text-red-500'
                      }`}>
                      {game.status === 'MATCH_READY' ? 'MATCH READY' : game.status}
                    </span>
                    {(game.status === 'OPEN' || game.status === 'WAITING') && (
                      <div className="text-xs text-gray-500 mt-2 flex items-center gap-1">
                        <Clock size={12} /> Expires: {new Date(game.expiresAt).toLocaleTimeString()}
                      </div>
                    )}
                    {game.status === 'CANCELLED' && game.cancelledReason && (
                      <div className="text-[11px] text-gray-500 mt-1 font-mono">
                        {game.cancelledReason}
                      </div>
                    )}
                  </td>
                  <td className="px-6 py-4 text-sm">
                    {game.joinedBy ? (
                      <>
                        <div className="font-bold text-white">{game.joinedByName}</div>
                        <div className="text-gray-500 text-xs font-mono">{game.joinedBy.substring(0, 8)}</div>
                      </>
                    ) : "-"}
                  </td>
                  <td className="px-6 py-4 text-sm font-mono text-neon-purple">
                    {game.matchId || "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
