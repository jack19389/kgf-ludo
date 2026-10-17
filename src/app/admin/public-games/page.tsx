"use client";

import { useState, useEffect } from "react";
import { Search, Flame, Clock } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminPublicGamesPage() {
  const [search, setSearch] = useState("");
  const [games, setGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("ALL");

  useEffect(() => {
    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot, query, orderBy }) => {
        if (!db) return;
        const q = query(collection(db, "publicGames"), orderBy("createdAt", "desc"));
        const unsubscribe = onSnapshot(q, (snapshot) => {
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
        return () => unsubscribe();
      });
    });
  }, []);

  const filteredGames = games.filter(g => 
    (g.gameId?.toLowerCase() || "").includes(search.toLowerCase()) || 
    (g.creatorName?.toLowerCase() || "").includes(search.toLowerCase())
  ).filter(g => filter === "ALL" || g.status === filter);

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-2">
            <Flame className="text-orange-500" /> Public Game Lobby
          </h2>
          <p className="text-gray-400 mt-1">Monitor user-created public waiting games and matches.</p>
        </div>
        <div className="flex gap-4">
          <select 
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white px-4 py-2 rounded-lg focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="WAITING">Waiting</option>
            <option value="MATCHED">Matched</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="EXPIRED">Expired</option>
          </select>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input 
              type="text" 
              placeholder="Search ID or Creator..." 
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-64"
            />
          </div>
        </div>
      </header>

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
                    <div className="font-mono font-medium text-white text-sm">{game.gameId || game.id}</div>
                    <div className="text-gray-600 text-xs mt-1">
                      {new Date(game.createdAt).toLocaleString()}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-white text-sm font-bold">{game.creatorName}</div>
                    <div className="text-gray-600 text-xs mt-1 font-mono">{game.creatorId?.substring(0,8)}...</div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-gray-400 text-sm">Entry: <span className="font-bold text-white">🪙 {game.entryFee}</span></div>
                    <div className="text-gray-400 text-xs mt-1">Fee: {game.feePercent}% (🪙{game.potentialPlatformFee})</div>
                    <div className="text-gray-400 text-xs mt-1">Prize: <span className="text-neon-cyan font-bold">🪙{game.potentialWinnerPrize}</span></div>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`px-2 py-1 rounded text-xs font-bold w-max ${
                      game.status === 'WAITING' ? 'bg-yellow-500/10 text-yellow-500' :
                      game.status === 'MATCHED' ? 'bg-neon-cyan/10 text-neon-cyan' :
                      game.status === 'CANCELLED' ? 'bg-gray-500/10 text-gray-400' :
                      'bg-red-500/10 text-red-500'
                    }`}>
                      {game.status}
                    </span>
                    {game.status === 'WAITING' && (
                      <div className="text-xs text-gray-500 mt-2 flex items-center gap-1">
                        <Clock size={12} /> Expires: {new Date(game.expiresAt).toLocaleTimeString()}
                      </div>
                    )}
                  </td>
                  <td className="px-6 py-4 text-sm">
                    {game.joinedBy ? (
                       <>
                         <div className="font-bold text-white">{game.joinedByName}</div>
                         <div className="text-gray-500 text-xs font-mono">{game.joinedBy.substring(0,8)}</div>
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
