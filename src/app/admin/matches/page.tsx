"use client";

import { useState, useEffect } from "react";
import { Search, XCircle, CheckCircle, Clock, FileText, AlertCircle, RefreshCw, KeyRound, Flame, ShieldAlert, Sparkles } from "lucide-react";
import toast from "react-hot-toast";
import {
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  GameMode,
  getMatchStatusLabel,
  getVerifiedGameMode,
  isRecordAmbiguousGameMode,
  isRecordInGameMode,
} from "@/lib/matches/constants";
import { getMatchSettlementDisplayDetails } from "@/lib/utils/fee";
import { MatchSettlementBreakdownCard } from "@/components/admin/MatchSettlementBreakdownCard";

export default function AdminMatchesPage() {
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState<"ALL" | "CLASSIC" | "ONE_KILL" | "NEEDS_REVIEW">("ALL");
  const [matches, setMatches] = useState<any[]>([]);
  const [userMap, setUserMap] = useState<Record<string, { displayName?: string; phoneNumber?: string; email?: string }>>({});
  const [loading, setLoading] = useState(true);
  const [selectedMatchLogs, setSelectedMatchLogs] = useState<any | null>(null);
  const [auditReport, setAuditReport] = useState<any | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [assigningId, setAssigningId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unsubUsers: () => void = () => {};
    let unsubMatches: () => void = () => {};

    // Import dynamically so it doesn't break SSR
    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, limit, onSnapshot, orderBy, query }) => {
        if (cancelled || !db) return;

        // 1. Listen to users collection to map player UIDs to readable names & phones
        unsubUsers = onSnapshot(collection(db, "users"), (snapshot) => {
          const map: Record<string, any> = {};
          snapshot.forEach((doc) => {
            map[doc.id] = doc.data();
          });
          setUserMap(map);
        }, (error) => {
          console.warn("Users snapshot warning in matches admin:", error);
        });

        // 2. Listen to recent matches collection
        const q = query(collection(db, "matches"), orderBy("createdAt", "desc"), limit(250));
        unsubMatches = onSnapshot(q, (snapshot) => {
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
      });
    });

    return () => {
      cancelled = true;
      unsubUsers();
      unsubMatches();
    };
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

        const targetMatch = matches.find((m) => m.id === id);
        const verifiedMode = getVerifiedGameMode(targetMatch?.gameMode);

        const response = await fetch('/api/admin/matches/cancel', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            matchId: id,
            ...(verifiedMode ? { expectedGameMode: verifiedMode } : {}),
          })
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
    const label = getMatchStatusLabel(status);
    switch (status) {
      case 'PLAYING':
        return <span className="px-2 py-1 bg-neon-purple/10 text-neon-purple rounded text-xs font-bold w-max">{label}</span>;
      case 'ROOM_CODE_SUBMITTED':
      case 'ROOM_READY':
        return <span className="px-2 py-1 bg-neon-cyan/10 text-neon-cyan border border-neon-cyan/20 rounded text-xs font-bold w-max">{label}</span>;
      case 'MATCH_READY':
      case 'MATCHED':
        return <span className="px-2 py-1 bg-indigo-500/10 text-indigo-400 rounded text-xs font-bold w-max">{label}</span>;
      case 'WAITING_FOR_PLAYER':
      case 'WAITING_FOR_ROOM_CODE':
      case 'WAITING':
        return <span className="px-2 py-1 bg-yellow-500/10 text-yellow-500 rounded text-xs font-bold w-max">{label}</span>;
      case 'RESULT_PENDING':
      case 'MATCH_COMPLETED':
        return <span className="px-2 py-1 bg-orange-500/10 text-orange-400 rounded text-xs font-bold w-max">{label}</span>;
      case 'EVIDENCE_SUBMISSION_OPEN':
      case 'EVIDENCE_SUBMITTED':
      case 'AWAITING_DEADLINE':
        return <span className="px-2 py-1 bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 rounded text-xs font-bold w-max">{label}</span>;
      case 'ADMIN_REVIEW':
      case 'AUTO_WINNER_PROVISIONAL':
        return <span className="px-2 py-1 bg-purple-500/10 text-purple-300 border border-purple-500/20 rounded text-xs font-bold w-max">{label}</span>;
      case 'COMPLETED':
      case 'SETTLED':
        return <span className="px-2 py-1 bg-blue-500/10 text-blue-400 rounded text-xs font-bold w-max">Completed</span>;
      case 'WINNER_APPROVED':
      case 'DRAW_APPROVED':
        return <span className="px-2 py-1 bg-green-500/10 text-green-400 rounded text-xs font-bold w-max">{label}</span>;
      case 'REJECTED':
      case 'NO_EVIDENCE':
        return <span className="px-2 py-1 bg-red-500/10 text-red-400 rounded text-xs font-bold w-max">{label}</span>;
      case 'CANCELLED':
        return <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold w-max">Cancelled</span>;
      case 'DISPUTED':
        return <span className="px-2 py-1 bg-red-500/10 text-red-500 rounded text-xs font-bold w-max flex items-center gap-1"><AlertCircle size={12} /> Disputed</span>;
      default:
        return <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold w-max">{label}</span>;
    }
  };

  const getSettlementBadge = (status: string) => {
    switch (status) {
      case 'PENDING':
        return <span className="px-2 py-1 bg-yellow-500/10 text-yellow-500 rounded text-xs font-bold flex items-center gap-1 w-max"><Clock size={12} /> Pending</span>;
      case 'SETTLED':
        return <span className="px-2 py-1 bg-green-500/10 text-green-400 rounded text-xs font-bold flex items-center gap-1 w-max"><CheckCircle size={12} /> Settled</span>;
      case 'REFUNDED':
        return <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold flex items-center gap-1 w-max"><RefreshCw size={12} /> Refunded</span>;
      case 'HOLD':
        return <span className="px-2 py-1 bg-red-500/10 text-red-500 rounded text-xs font-bold flex items-center gap-1 w-max"><AlertCircle size={12} /> Hold</span>;
      default:
        return <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold flex items-center gap-1 w-max"><Clock size={12} /> Unsettled</span>;
    }
  };

  const getPlayerInfo = (uid?: string, explicitName?: string) => {
    if (!uid) return { name: "Waiting for player", subtext: "", isWaiting: true };
    if (uid.startsWith("MOCK_")) return { name: "Practice Bot", subtext: "Bot", isWaiting: false };
    const u = userMap[uid];
    const name = explicitName || u?.displayName || (u?.phoneNumber ? u.phoneNumber : null) || (u?.email ? u.email.split('@')[0] : null) || `User (${uid.slice(0, 6)})`;
    const subtext = u?.phoneNumber || (u?.email ? u.email : `UID: ${uid.slice(0, 6)}`);
    return { name, subtext, isWaiting: false };
  };

  const classicCount = matches.filter((m) => isRecordInGameMode(m, GAME_MODES.CLASSIC)).length;
  const oneKillCount = matches.filter((m) => isRecordInGameMode(m, GAME_MODES.ONE_KILL)).length;
  const reviewCount = matches.filter((m) => isRecordAmbiguousGameMode(m)).length;

  const runDryAudit = async () => {
    try {
      setAuditLoading(true);
      const { auth } = await import("@/lib/firebase/config");
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Not authenticated");
      const res = await fetch("/api/admin/game-modes/audit", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Audit failed");
      setAuditReport(data);
    } catch (err: any) {
      toast.error(err.message || "Failed to audit game modes");
    } finally {
      setAuditLoading(false);
    }
  };

  const runAutoMigration = async () => {
    try {
      setMigrating(true);
      const { auth } = await import("@/lib/firebase/config");
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Not authenticated");
      const res = await fetch("/api/admin/game-modes/audit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "AUTO_MIGRATE" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Migration failed");
      setAuditReport(data);
      toast.success(
        `Migrated ${data.summary?.matchesMigrated || 0} matches & ${data.summary?.publicGamesMigrated || 0} listings. Flagged ${data.summary?.matchesFlaggedAmbiguous || 0} matches for review.`
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to run auto-migration");
    } finally {
      setMigrating(false);
    }
  };

  const handleAssignLegacyMode = async (recordId: string, gameMode: GameMode) => {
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
          recordType: "match",
          recordId,
          gameMode,
          reason: `Manual admin mode verification from Matches panel (${gameMode})`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Assignment failed");
      toast.success(`Match ${recordId} classified as ${gameMode === "ONE_KILL" ? "1 Kill" : "Ludo Classic"}.`);
      if (auditReport) void runDryAudit();
    } catch (err: any) {
      toast.error(err.message || "Failed to assign match mode");
    } finally {
      setAssigningId(null);
    }
  };

  const handleBulkAssignAmbiguous = async (gameMode: GameMode) => {
    try {
      setMigrating(true);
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
          scope: "ALL",
          gameMode,
          reason: `Bulk admin verification from Matches panel (${gameMode})`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Bulk assignment failed");
      toast.success(
        `Verified ${data.updatedMatches || 0} matches & ${data.updatedPublicGames || 0} listings as ${gameMode === "ONE_KILL" ? "1 Kill" : "Ludo Classic"}.`
      );
      if (auditReport) void runDryAudit();
    } catch (err: any) {
      toast.error(err.message || "Failed to bulk assign legacy records");
    } finally {
      setMigrating(false);
    }
  };

  const filteredMatches = matches.filter(m => {
    if (modeFilter === "CLASSIC" && !isRecordInGameMode(m, GAME_MODES.CLASSIC)) return false;
    if (modeFilter === "ONE_KILL" && !isRecordInGameMode(m, GAME_MODES.ONE_KILL)) return false;
    if (modeFilter === "NEEDS_REVIEW" && !isRecordAmbiguousGameMode(m)) return false;

    const s = search.toLowerCase();
    const pA = getPlayerInfo(m.playerA, m.playerAName);
    const pB = getPlayerInfo(m.playerB, m.playerBName);
    return (
      (m.matchId?.toLowerCase() || "").includes(s) ||
      (m.id?.toLowerCase() || "").includes(s) ||
      (m.roomCode?.toLowerCase() || "").includes(s) ||
      pA.name.toLowerCase().includes(s) ||
      pA.subtext.toLowerCase().includes(s) ||
      pB.name.toLowerCase().includes(s) ||
      pB.subtext.toLowerCase().includes(s)
    );
  });

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500">
      <header className="mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white">Match Management</h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Monitor active games, game modes, fees, and secure settlement statuses.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
          <button
            type="button"
            onClick={runDryAudit}
            disabled={auditLoading}
            className="px-3.5 py-2 rounded-lg bg-[#14141e] border border-gray-700 hover:border-neon-cyan text-xs font-bold text-neon-cyan flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <RefreshCw size={14} className={auditLoading ? "animate-spin" : ""} />
            {auditLoading ? "Auditing..." : "Audit Legacy Modes"}
          </button>
          <div className="relative flex-1 sm:flex-initial">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input
              type="text"
              placeholder="Search Match ID or Room..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2.5 sm:py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-full sm:w-64 text-sm"
            />
          </div>
        </div>
      </header>

      {/* Mode Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        {[
          { key: "ALL", label: `All (${matches.length})`, activeClass: "bg-white/15 text-white border-white/30" },
          { key: "CLASSIC", label: `Ludo Classic (${classicCount})`, activeClass: "bg-neon-cyan/20 text-neon-cyan border-neon-cyan/40" },
          { key: "ONE_KILL", label: `1 Kill (${oneKillCount})`, activeClass: "bg-[#191124] text-[#E0B3FF] border-[#B76CFF]" },
          { key: "NEEDS_REVIEW", label: `Needs Review (${reviewCount})`, activeClass: "bg-amber-500/20 text-amber-300 border-amber-500/40" },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setModeFilter(tab.key as any)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors ${modeFilter === tab.key
              ? tab.activeClass
              : "bg-[#14141e] border-gray-800 text-gray-400 hover:text-white"
              }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {auditReport && (
        <div className="mb-5 bg-[#14141e] border border-amber-500/35 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles size={15} className="text-amber-400" />
                Game-Mode Audit &amp; Safe Legacy Migration ({auditReport.summary?.dryRun ? "Dry Run" : "Applied"})
              </h3>
              <p className="text-xs text-gray-400 mt-0.5">
                Matches scanned: <strong>{auditReport.summary?.matchesScanned || 0}</strong> • Auto-migratable/migrated:{" "}
                <strong className="text-neon-cyan">{auditReport.summary?.matchesMigrated || 0}</strong> matches,{" "}
                <strong className="text-neon-cyan">{auditReport.summary?.publicGamesMigrated || 0}</strong> listings •{" "}
                Needs Manual Review:{" "}
                <strong className="text-amber-300">{auditReport.summary?.matchesFlaggedAmbiguous || 0}</strong> matches,{" "}
                <strong className="text-amber-300">{auditReport.summary?.publicGamesFlaggedAmbiguous || 0}</strong> listings
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={runAutoMigration}
                disabled={migrating}
                className="px-3.5 py-2 rounded-lg bg-gradient-to-r from-neon-purple to-neon-pink text-white text-xs font-bold hover:opacity-90 disabled:opacity-50"
              >
                {migrating ? "Migrating..." : "Run Auto-Migration"}
              </button>
              {((auditReport.summary?.matchesFlaggedAmbiguous || 0) > 0 ||
                (auditReport.summary?.publicGamesFlaggedAmbiguous || 0) > 0) && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleBulkAssignAmbiguous(GAME_MODES.CLASSIC)}
                      disabled={migrating}
                      className="px-3 py-2 rounded-lg bg-neon-cyan/15 hover:bg-neon-cyan/25 text-neon-cyan border border-neon-cyan/40 text-xs font-bold disabled:opacity-50"
                    >
                      Set All Remaining → Classic
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkAssignAmbiguous(GAME_MODES.ONE_KILL)}
                      disabled={migrating}
                      className="px-3 py-2 rounded-lg bg-[#191124] hover:border-[#B76CFF] text-[#E0B3FF] border border-[#49305F] text-xs font-bold disabled:opacity-50"
                    >
                      Set All Remaining → 1 Kill
                    </button>
                  </>
                )}
              <button
                type="button"
                onClick={() => setAuditReport(null)}
                className="px-2.5 py-2 rounded-lg bg-gray-800 text-gray-300 hover:text-white text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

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
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      {isRecordAmbiguousGameMode(match) ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-500/20 text-amber-300 border border-amber-500/40 inline-flex items-center gap-1">
                          <ShieldAlert size={11} /> NEEDS REVIEW
                        </span>
                      ) : match.gameMode === GAME_MODES.ONE_KILL ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-[#191124] text-[#E0B3FF] border border-[#B76CFF]/60 inline-flex items-center gap-1">
                          <Flame size={11} className="text-[#B76CFF]" /> 1 KILL
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/30">
                          CLASSIC
                        </span>
                      )}
                    </div>
                    <div className="font-mono font-medium text-white">{match.matchId || match.id}</div>
                    <div className="font-mono text-gray-400 text-xs mt-1 flex items-center gap-1.5">
                      <span>Room: {match.roomCode || "Pending"}</span>
                      {Array.isArray(match.roomCodeHistory) && match.roomCodeHistory.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-neon-cyan/10 text-neon-cyan text-[10px]">
                          {match.roomCodeHistory.length} {match.roomCodeHistory.length === 1 ? "log" : "logs"}
                        </span>
                      )}
                    </div>
                    {match.roomCodeSubmittedAt && (
                      <div className="text-[11px] text-gray-500 mt-0.5">
                        Code Submitted: {new Date(match.roomCodeSubmittedAt).toLocaleTimeString()}
                      </div>
                    )}
                    <div className="text-gray-600 text-xs mt-1">
                      {match.createdAt ? new Date(match.createdAt).toLocaleString() : "Just now"}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    {(() => {
                      const details = getMatchSettlementDisplayDetails(match);
                      return (
                        <div className="space-y-0.5 text-sm">
                          <div className="text-gray-400">Entry: <span className="font-bold text-white">🪙 {details.entryAmount}</span> • Pool: <span className="font-bold text-green-400">🪙 {details.poolAmount}</span></div>
                          <div className="text-[11px] text-gray-400">
                            Prize: <span className="text-neon-cyan font-semibold">🪙 {details.winnerPrize}</span> • Extra: <span className="text-gray-200 font-semibold">🪙 {details.winnerExtraWinningAmount}</span>
                          </div>
                          <div className="text-[11px] text-gray-500">
                            Orig Fee ({details.feePercent}%): <span className="text-neon-pink font-semibold">🪙 {details.originalPlatformFee}</span>
                            {' '}• Ref ({details.referralCommissionPercent}%): <span className="text-amber-300 font-semibold">-🪙 {details.referralCommissionAmount}</span>
                          </div>
                          <div className="text-[11px] text-emerald-300 font-bold">
                            Final Fee: ₹{Number.isInteger(details.finalPlatformFee) ? details.finalPlatformFee : details.finalPlatformFee.toFixed(2)}
                          </div>
                        </div>
                      );
                    })()}
                  </td>
                  <td className="px-6 py-4">
                    {(() => {
                      const pA = getPlayerInfo(match.playerA, match.playerAName);
                      const pB = getPlayerInfo(match.playerB, match.playerBName);
                      const isWinnerA = match.winner === match.playerA || match.verifiedWinner === match.playerA;
                      const isWinnerB = match.winner === match.playerB || match.verifiedWinner === match.playerB;

                      return (
                        <div className="flex flex-col gap-1.5 text-sm min-w-[180px]">
                          {/* Player A */}
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 font-bold border border-blue-500/20">
                              P1
                            </span>
                            <div className="leading-tight">
                              <div className="flex items-center gap-1.5">
                                <span className={`font-semibold ${isWinnerA ? "text-neon-purple font-bold" : "text-white"}`}>
                                  {pA.name}
                                </span>
                                {isWinnerA && (
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-green-500/20 text-green-400 font-bold border border-green-500/30">
                                    WINNER
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-gray-500 font-mono">
                                {pA.subtext}
                              </div>
                            </div>
                          </div>

                          {/* VS Divider */}
                          <div className="text-[10px] font-bold text-gray-500 uppercase tracking-widest pl-7">
                            VS
                          </div>

                          {/* Player B */}
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-pink-500/10 text-neon-pink font-bold border border-pink-500/20">
                              P2
                            </span>
                            <div className="leading-tight">
                              {match.playerB ? (
                                <>
                                  <div className="flex items-center gap-1.5">
                                    <span className={`font-semibold ${isWinnerB ? "text-neon-purple font-bold" : "text-white"}`}>
                                      {pB.name}
                                    </span>
                                    {isWinnerB && (
                                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-green-500/20 text-green-400 font-bold border border-green-500/30">
                                        WINNER
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-gray-500 font-mono">
                                    {pB.subtext}
                                  </div>
                                </>
                              ) : (
                                <span className="text-gray-500 italic text-xs">Waiting for player...</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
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
                      {!FINALIZED_MATCH_STATUSES.includes(match.status) && !match.settled && (
                        <button
                          onClick={() => handleAction("Cancel Match & Refund", match.id)}
                          className="px-3 py-1.5 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded transition-colors text-xs font-bold"
                        >
                          Force Cancel
                        </button>
                      )}
                      {isRecordAmbiguousGameMode(match) && (
                        <>
                          <button
                            type="button"
                            disabled={assigningId === match.id}
                            onClick={() => handleAssignLegacyMode(match.id, GAME_MODES.CLASSIC)}
                            className="px-2.5 py-1.5 bg-neon-cyan/15 hover:bg-neon-cyan/25 text-neon-cyan border border-neon-cyan/30 rounded text-[11px] font-bold disabled:opacity-50"
                          >
                            Set Classic
                          </button>
                          <button
                            type="button"
                            disabled={assigningId === match.id}
                            onClick={() => handleAssignLegacyMode(match.id, GAME_MODES.ONE_KILL)}
                            className="px-2.5 py-1.5 bg-[#191124] hover:border-[#B76CFF] text-[#E0B3FF] border border-[#49305F] rounded text-[11px] font-bold disabled:opacity-50"
                          >
                            Set 1 Kill
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Logs & Room Code History Modal */}
      {selectedMatchLogs && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-3 sm:p-4 backdrop-blur-sm">
          <div className="bg-[#14141e] border border-gray-800 rounded-xl w-full max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl">
            <div className="p-4 border-b border-gray-800 flex justify-between items-center gap-3">
              <h3 className="text-base sm:text-xl font-bold text-white flex items-center gap-2 min-w-0">
                <FileText className="text-neon-purple shrink-0" size={20} />
                <span className="truncate">Match Logs &amp; History: {selectedMatchLogs.matchId || selectedMatchLogs.id}</span>
              </h3>
              <button
                onClick={() => setSelectedMatchLogs(null)}
                className="text-gray-400 hover:text-white transition-colors"
              >
                <XCircle size={24} />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1 space-y-5">
              {/* Financial & Settlement Breakdown */}
              <MatchSettlementBreakdownCard details={getMatchSettlementDisplayDetails(selectedMatchLogs)} />

              {/* Room Code Submission History */}
              <div className="bg-[#0a0a0f] border border-gray-800 rounded-lg p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-neon-cyan flex items-center gap-1.5 mb-3">
                  <KeyRound size={14} /> Room Code Submission History
                </h4>
                {Array.isArray(selectedMatchLogs.roomCodeHistory) && selectedMatchLogs.roomCodeHistory.length > 0 ? (
                  <div className="space-y-2">
                    {selectedMatchLogs.roomCodeHistory.map((entry: any, idx: number) => (
                      <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#14141e] border border-gray-800 rounded-lg p-3 text-xs">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${entry.action === 'UPDATED'
                              ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                              : 'bg-green-500/15 text-green-400 border border-green-500/30'
                              }`}>
                              {entry.action || 'SUBMITTED'}
                            </span>
                            <span className="font-mono font-bold text-white text-sm tracking-wider">
                              {entry.roomCode}
                            </span>
                            {entry.previousRoomCode && (
                              <span className="text-gray-500 font-mono text-[11px]">
                                (was {entry.previousRoomCode})
                              </span>
                            )}
                          </div>
                          <p className="text-gray-400 mt-1">
                            By <span className="text-white font-semibold">{entry.submittedByName || entry.submittedBy}</span> ({entry.submittedByRole || 'CREATOR'})
                          </p>
                        </div>
                        <span className="text-gray-500 font-mono text-[11px] shrink-0">
                          {entry.timestamp ? new Date(entry.timestamp).toLocaleString() : "—"}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    {selectedMatchLogs.roomCode
                      ? `Room Code: ${selectedMatchLogs.roomCode}${selectedMatchLogs.roomCodeSubmittedAt ? ` (Submitted ${new Date(selectedMatchLogs.roomCodeSubmittedAt).toLocaleString()})` : ''}`
                      : "No room code submitted yet."}
                  </p>
                )}
              </div>

              {/* Raw Document JSON */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">Raw Match Record</h4>
                <pre className="bg-[#0a0a0f] p-4 rounded-lg text-green-400 font-mono text-xs overflow-x-auto whitespace-pre-wrap border border-gray-800">
                  {JSON.stringify(selectedMatchLogs, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
