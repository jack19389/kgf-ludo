"use client";

import { useState, useEffect } from "react";
import { Search, XCircle, CheckCircle, Clock, FileText, AlertCircle, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminMatchesPage() {
  const [search, setSearch] = useState("");
  const [matches, setMatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedMatchLogs, setSelectedMatchLogs] = useState<any | null>(null);

  useEffect(() => {
    // Import dynamically so it doesn't break SSR
    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot, query, orderBy }) => {
        if (!db) return;
        const q = query(collection(db, "matches"), orderBy("createdAt", "desc"));
        const unsubscribe = onSnapshot(q, (snapshot) => {
          const matchData: any[] = [];
          snapshot.forEach((doc) => {
            matchData.push({ id: doc.id, ...doc.data() });
          });
          setMatches(matchData);
          setLoading(false);
        }, (error) => {
          console.error("Firestore Matches Error:", error);
          toast.error(`Matches DB Error: ${error.message}`);
          setLoading(false);
        });
        return () => unsubscribe();
      });
    });
  }, []);

  const handleAction = async (action: string, id: string) => {
    if (action === "Cancel Match & Refund") {
      try {
        const loadingToast = toast.loading(`Cancelling match ${id}...`);
        
        // Import auth to get current user token
        const { auth } = await import("@/lib/firebase/config");
        const token = await auth.currentUser?.getIdToken();
        
        if (!token) {
          toast.error("Not authenticated", { id: loadingToast });
          return;
        }

        const response = await fetch('/api/admin/matches/cancel', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ matchId: id })
        });

        const data = await response.json();

        if (response.ok) {
          toast.success(`Match ${id} cancelled and refunded!`, { id: loadingToast });
        } else {
          toast.error(`Error: ${data.error}`, { id: loadingToast });
        }
      } catch (error: any) {
        toast.error(`Failed to cancel match: ${error.message}`);
      }
    } else if (action === "View Logs") {
      const match = matches.find((m) => m.id === id);
      if (match) {
        setSelectedMatchLogs(match);
      } else {
        toast.error("Match not found");
      }
    } else {
      toast.success(`${action} applied to match ${id} (Under construction)`);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'ROOM_READY':
      case 'PLAYING':
        return <span className="px-2 py-1 bg-neon-purple/10 text-neon-purple rounded text-xs font-bold w-max">Playing</span>;
      case 'WAITING':
      case 'MATCHED':
        return <span className="px-2 py-1 bg-yellow-500/10 text-yellow-500 rounded text-xs font-bold w-max">Waiting</span>;
      case 'COMPLETED':
        return <span className="px-2 py-1 bg-blue-500/10 text-blue-400 rounded text-xs font-bold w-max">Completed</span>;
      case 'CANCELLED':
        return <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold w-max">Cancelled</span>;
      case 'DISPUTED':
        return <span className="px-2 py-1 bg-red-500/10 text-red-500 rounded text-xs font-bold w-max flex items-center gap-1"><AlertCircle size={12}/> Disputed</span>;
      default:
        return <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold w-max">{status}</span>;
    }
  };

  const getSettlementBadge = (status: string) => {
    switch (status) {
      case 'PENDING':
        return <span className="px-2 py-1 bg-yellow-500/10 text-yellow-500 rounded text-xs font-bold flex items-center gap-1 w-max"><Clock size={12}/> Pending</span>;
      case 'SETTLED':
        return <span className="px-2 py-1 bg-green-500/10 text-green-400 rounded text-xs font-bold flex items-center gap-1 w-max"><CheckCircle size={12}/> Settled</span>;
      case 'REFUNDED':
        return <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold flex items-center gap-1 w-max"><RefreshCw size={12}/> Refunded</span>;
      case 'HOLD':
        return <span className="px-2 py-1 bg-red-500/10 text-red-500 rounded text-xs font-bold flex items-center gap-1 w-max"><AlertCircle size={12}/> Hold</span>;
      default:
        return <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold flex items-center gap-1 w-max"><Clock size={12}/> Unsettled</span>;
    }
  };

  const filteredMatches = matches.filter(m => 
    (m.matchId?.toLowerCase() || "").includes(search.toLowerCase()) || 
    (m.roomCode?.toLowerCase() || "").includes(search.toLowerCase())
  );

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white">Match Management</h2>
          <p className="text-gray-400 mt-1">Monitor active games, fees, and secure settlement statuses.</p>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input 
            type="text" 
            placeholder="Search Match ID or Room..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-64"
          />
        </div>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">Match Details</th>
                <th className="px-6 py-4 font-medium">Financials</th>
                <th className="px-6 py-4 font-medium">Players</th>
                <th className="px-6 py-4 font-medium">Game Status</th>
                <th className="px-6 py-4 font-medium">Settlement Status</th>
                <th className="px-6 py-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-gray-500">Loading live matches...</td>
                </tr>
              ) : filteredMatches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-gray-500">No active matches found.</td>
                </tr>
              ) : filteredMatches.map((match) => (
                <tr key={match.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4">
                    <div className="font-mono font-medium text-white">{match.matchId || match.id}</div>
                    <div className="font-mono text-gray-500 text-xs mt-1">Room: {match.roomCode || "N/A"}</div>
                    <div className="text-gray-600 text-xs mt-1">
                      {match.createdAt ? new Date(match.createdAt).toLocaleString() : "Just now"}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-gray-400 text-sm">Entry: <span className="font-bold text-white">🪙 {match.entryAmount || match.entryFee}</span></div>
                    <div className="text-gray-400 text-sm mt-1">Pool: <span className="font-bold text-green-400">🪙 {match.poolAmount || match.pool}</span></div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex flex-col text-sm">
                      <span className={match.winner === match.playerA ? "text-neon-purple font-bold" : ""}>
                        {match.playerA?.substring(0, 8) || match.p1}
                      </span>
                      <span className="text-gray-600 text-xs my-0.5">vs</span>
                      <span className={match.winner === match.playerB ? "text-neon-purple font-bold" : ""}>
                        {match.playerB ? match.playerB.substring(0, 8) : "Waiting..."}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    {getStatusBadge(match.status)}
                  </td>
                  <td className="px-6 py-4">
                    {getSettlementBadge(match.settlement || 'UNSETTLED')}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      {(match.screenshotUrl || match.winnerProofUrl) && (
                        <a 
                          href={match.screenshotUrl || match.winnerProofUrl} 
                          target="_blank" 
                          rel="noreferrer"
                          className="px-2.5 py-1.5 bg-neon-purple/20 hover:bg-neon-purple/30 text-neon-purple border border-neon-purple/40 rounded transition-colors text-xs font-bold flex items-center gap-1"
                          title="View Uploaded Winning Proof"
                        >
                          <FileText size={14} className="text-neon-pink" /> Proof
                        </a>
                      )}
                      <button 
                        onClick={() => handleAction("View Logs", match.id)}
                        className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-white rounded transition-colors text-xs font-bold flex items-center gap-1"
                      >
                        <FileText size={14} /> Logs
                      </button>
                      {(match.status === 'PLAYING' || match.status === 'WAITING' || match.status === 'ROOM_READY') && (
                        <button 
                          onClick={() => handleAction("Cancel Match & Refund", match.id)}
                          className="px-3 py-1.5 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded transition-colors text-xs font-bold"
                        >
                          Force Cancel
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Logs Modal */}
      {selectedMatchLogs && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-[#14141e] border border-gray-800 rounded-xl w-full max-w-2xl max-h-[80vh] flex flex-col shadow-2xl">
            <div className="p-4 border-b border-gray-800 flex justify-between items-center">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                <FileText className="text-neon-purple" size={20} />
                Match Logs: {selectedMatchLogs.matchId || selectedMatchLogs.id}
              </h3>
              <button 
                onClick={() => setSelectedMatchLogs(null)}
                className="text-gray-400 hover:text-white transition-colors"
              >
                <XCircle size={24} />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              <pre className="bg-[#0a0a0f] p-4 rounded-lg text-green-400 font-mono text-sm overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(selectedMatchLogs, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
