"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { db, auth } from "@/lib/firebase/config";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileWarning,
  Flame,
  Gavel,
  History,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  User,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import {
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  ONE_KILL_PENALTY_AMOUNT,
  REPORT_STATUSES,
  getMatchStatusLabel,
  normalizeGameMode,
} from "@/lib/matches/constants";

interface OneKillReportDoc {
  id: string;
  reportId: string;
  matchId: string;
  gameMode: string;
  reporterId: string;
  reporterName: string;
  reportedUserId: string;
  reportedUserName: string;
  roomCode?: string | null;
  roomCodeSubmittedBy?: string | null;
  roomCodeSubmittedAt?: number | null;
  roomCodeHistory?: any[];
  entryAmount: number;
  poolAmount?: number;
  winnerPrize?: number;
  screenshotUrl: string;
  evidenceHistory?: Array<{
    screenshotUrl: string;
    description?: string;
    submittedAt?: number;
  }>;
  description?: string;
  status: string;
  penaltyApplied?: boolean;
  penaltyAmount?: number;
  penaltyShortfall?: number;
  penaltyBalanceBefore?: number | null;
  penaltyBalanceAfter?: number | null;
  penaltyDebtAfter?: number | null;
  penaltyTxId?: string | null;
  payoutAmount?: number;
  payoutPolicy?: string;
  responsibleUserId?: string;
  innocentUserId?: string;
  reviewedByName?: string;
  reviewedAt?: number;
  adminNotes?: string | null;
  additionalEvidenceRequested?: boolean;
  createdAt: number;
  updatedAt: number;
}

interface ResolutionModalState {
  report: OneKillReportDoc;
  decision: "VERIFIED" | "REJECTED" | "INSUFFICIENT_EVIDENCE";
  dismissFinalizedMatch?: boolean;
}

export default function AdminOneKillDisputesPage() {
  const [reports, setReports] = useState<OneKillReportDoc[]>([]);
  const [matchesMap, setMatchesMap] = useState<Record<string, any>>({});
  const [usersMap, setUsersMap] = useState<Record<string, any>>({});
  const [txByMatch, setTxByMatch] = useState<Record<string, any[]>>({});
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState<
    "PENDING" | "INSUFFICIENT" | "RESOLVED" | "ALL"
  >("PENDING");
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);

  const [modalState, setModalState] = useState<ResolutionModalState | null>(null);
  const [responsibleUserId, setResponsibleUserId] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [requestAdditionalEvidence, setRequestAdditionalEvidence] = useState(true);
  const [submittingDecision, setSubmittingDecision] = useState(false);

  useEffect(() => {
    if (!db) return;

    const unsubReports = onSnapshot(
      collection(db, "matchReports"),
      (snap) => {
        const list: OneKillReportDoc[] = [];
        snap.forEach((doc) => {
          list.push({ id: doc.id, ...doc.data() } as OneKillReportDoc);
        });
        list.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        setReports(list);
        setLoading(false);
      },
      (err) => {
        console.error("matchReports listener error:", err);
        setLoading(false);
      }
    );

    const unsubMatches = onSnapshot(
      query(collection(db, "matches"), orderBy("createdAt", "desc"), limit(300)),
      (snap) => {
        const mMap: Record<string, any> = {};
        snap.forEach((doc) => {
          mMap[doc.id] = { id: doc.id, ...doc.data() };
        });
        setMatchesMap(mMap);
      }
    );

    const unsubUsers = onSnapshot(collection(db, "users"), (snap) => {
      const uMap: Record<string, any> = {};
      snap.forEach((doc) => {
        uMap[doc.id] = { uid: doc.id, ...doc.data() };
      });
      setUsersMap(uMap);
    });

    const unsubTx = onSnapshot(
      query(collection(db, "coinTransactions"), orderBy("createdAt", "desc"), limit(300)),
      (snap) => {
      const map: Record<string, any[]> = {};
      snap.forEach((doc) => {
        const d = doc.data();
        const mid = d.matchId || d.referenceId;
        if (!mid) return;
        if (!map[mid]) map[mid] = [];
        map[mid].push({ id: doc.id, ...d });
      });
      Object.values(map).forEach((arr) =>
        arr.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
      );
      setTxByMatch(map);
    });

    return () => {
      unsubReports();
      unsubMatches();
      unsubUsers();
      unsubTx();
    };
  }, []);

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (filterTab === "PENDING") {
        return r.status === REPORT_STATUSES.PENDING_ADMIN_REVIEW;
      }
      if (filterTab === "INSUFFICIENT") {
        return r.status === REPORT_STATUSES.INSUFFICIENT_EVIDENCE;
      }
      if (filterTab === "RESOLVED") {
        return (
          r.status === REPORT_STATUSES.VERIFIED ||
          r.status === REPORT_STATUSES.REJECTED
        );
      }
      return true;
    });
  }, [reports, filterTab]);

  const counts = useMemo(() => {
    return {
      pending: reports.filter((r) => r.status === REPORT_STATUSES.PENDING_ADMIN_REVIEW).length,
      insufficient: reports.filter((r) => r.status === REPORT_STATUSES.INSUFFICIENT_EVIDENCE).length,
      resolved: reports.filter(
        (r) => r.status === REPORT_STATUSES.VERIFIED || r.status === REPORT_STATUSES.REJECTED
      ).length,
      total: reports.length,
    };
  }, [reports]);

  const getPlayerDisplayName = (
    uid?: string | null,
    explicitName?: string | null,
    matchObj?: any
  ): string => {
    const u = uid ? usersMap[uid] : null;
    const matchName =
      matchObj && uid
        ? matchObj.playerA === uid
          ? matchObj.playerAName
          : matchObj.playerB === uid
            ? matchObj.playerBName
            : null
        : null;
    const genericPlaceholders = new Set([
      "opponent",
      "match creator",
      "creator",
      "player",
      "player a",
      "player b",
      "unknown",
      "unknown user",
    ]);
    const candidates = [
      u?.displayName,
      u?.name,
      matchName,
      explicitName,
      u?.phoneNumber,
      u?.phone,
      u?.email ? String(u.email).split("@")[0] : null,
    ];
    for (const c of candidates) {
      const val = typeof c === "string" ? c.trim() : "";
      if (
        val &&
        val !== uid &&
        !val.startsWith("RPT_") &&
        !val.startsWith("M_") &&
        !genericPlaceholders.has(val.toLowerCase())
      ) {
        return val;
      }
    }
    return "Player";
  };

  const openModal = (
    report: OneKillReportDoc,
    decision: "VERIFIED" | "REJECTED" | "INSUFFICIENT_EVIDENCE",
    options?: { dismissFinalizedMatch?: boolean; finalizedMatchStatus?: string }
  ) => {
    const isReportOneKill = normalizeGameMode((report as any).gameMode) === GAME_MODES.ONE_KILL;
    const dismissFinalizedMatch = Boolean(options?.dismissFinalizedMatch);
    setModalState({ report, decision, dismissFinalizedMatch });
    setResponsibleUserId(report.reportedUserId || "");
    setRequestAdditionalEvidence(true);
    setAdminNotes(
      dismissFinalizedMatch
        ? `Dismissed report: Associated match is already finalized (${options?.finalizedMatchStatus || "FINALIZED"}).`
        : decision === REPORT_STATUSES.VERIFIED
          ? isReportOneKill
            ? "Verified Classic Ludo room code was submitted inside a 1 Kill Ludo match."
            : "Verified 1 Kill Ludo room code was submitted inside a Ludo Classic match."
          : decision === REPORT_STATUSES.REJECTED
            ? isReportOneKill
              ? "Verified submitted room code and evidence match 1 Kill Ludo mode. Report rejected."
              : "Verified submitted room code and evidence match Ludo Classic mode. Report rejected."
            : "Screenshot does not clearly verify the room mode. Please upload full-screen Ludo King lobby proof."
    );
  };

  const submitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalState) return;
    setSubmittingDecision(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        toast.error("Admin session expired. Please sign in again.");
        setSubmittingDecision(false);
        return;
      }

      const res = await fetch("/api/admin/one-kill-disputes/resolve", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          reportId: modalState.report.reportId || modalState.report.id,
          decision: modalState.decision,
          adminNotes: adminNotes.trim(),
          responsibleUserId:
            modalState.decision === REPORT_STATUSES.VERIFIED
              ? responsibleUserId
              : undefined,
          payoutPolicy: "REFUND_INNOCENT_ONLY",
          requestAdditionalEvidence,
          dismissIfMatchFinalized: Boolean(modalState.dismissFinalizedMatch),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to resolve 1 Kill dispute");
      }

      if (modalState.decision === REPORT_STATUSES.VERIFIED) {
        toast.success(
          `Verified! Innocent player credited 🪙${data.payoutAmount} & ₹${data.penaltyApplied} penalty applied.`
        );
      } else if (data.dismissedFinalizedMatch) {
        toast.success("Report dismissed cleanly.");
      } else if (modalState.decision === REPORT_STATUSES.REJECTED) {
        toast.success("Report rejected. Match unfrozen cleanly with zero penalty.");
      } else {
        toast.success("Marked Insufficient Evidence & held under Admin Review.");
      }
      setModalState(null);
    } catch (err: any) {
      toast.error(err.message || "Could not submit resolution");
    } finally {
      setSubmittingDecision(false);
    }
  };

  const getReportBadgeStyle = (status: string) => {
    switch (status) {
      case REPORT_STATUSES.VERIFIED:
        return "bg-emerald-500/20 text-emerald-300 border-emerald-500/40";
      case REPORT_STATUSES.REJECTED:
        return "bg-gray-500/20 text-gray-300 border-gray-600/50";
      case REPORT_STATUSES.INSUFFICIENT_EVIDENCE:
        return "bg-amber-500/20 text-amber-300 border-amber-500/40";
      default:
        return "bg-[#191124] text-[#E0B3FF] border-[#B76CFF]/60 animate-pulse";
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white flex items-center gap-2.5">
            <Flame className="text-[#B76CFF]" size={28} />
            Wrong Game Mode Disputes
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Verify wrong-mode room code reports across Ludo Classic and 1 Kill / 1 Goti Ludo matches, inspect proofs, settle stakes, and enforce ₹{ONE_KILL_PENALTY_AMOUNT} penalties.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {(
            [
              { key: "PENDING", label: `Pending (${counts.pending})` },
              { key: "INSUFFICIENT", label: `Insufficient Proof (${counts.insufficient})` },
              { key: "RESOLVED", label: `Resolved (${counts.resolved})` },
              { key: "ALL", label: `All (${counts.total})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterTab(tab.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                filterTab === tab.key
                  ? "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white border-[#B76CFF] shadow-[0_0_15px_rgba(183,108,255,0.3)]"
                  : "bg-[#14141e] text-gray-400 border-gray-800 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="glass-card p-12 flex items-center justify-center">
          <RefreshCw className="animate-spin text-[#B76CFF]" size={28} />
        </div>
      ) : filteredReports.length === 0 ? (
        <div className="glass-card p-10 text-center border-dashed border-2 border-gray-800">
          <CheckCircle2 className="text-emerald-400 mx-auto mb-3" size={32} />
          <p className="text-white font-bold">No wrong-mode reports in this queue.</p>
          <p className="text-xs text-gray-500 mt-1">
            Any player report claiming a wrong game mode room code in Ludo Classic or 1 Kill mode will appear here immediately.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredReports.map((report) => {
            const match = matchesMap[report.matchId] || null;
            const reporterUser = usersMap[report.reporterId] || null;
            const reportedUser = usersMap[report.reportedUserId] || null;
            const matchTxs = txByMatch[report.matchId] || [];
            const isFinalized =
              report.status === REPORT_STATUSES.VERIFIED ||
              report.status === REPORT_STATUSES.REJECTED;
            const isLinkedMatchFinalized = Boolean(
              match &&
                (FINALIZED_MATCH_STATUSES.includes(match.status) || match.settled === true)
            );

            return (
              <div
                key={report.id}
                className="glass-card border-2 border-[#49305F] bg-[#140E1D] rounded-2xl p-5 sm:p-6 space-y-5 shadow-[0_0_24px_rgba(183,108,255,0.14)]"
              >
                {/* Header */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#49305F] pb-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {normalizeGameMode((report as any).gameMode) === GAME_MODES.ONE_KILL ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-[#191124] border border-[#B76CFF]/60 text-[10px] font-extrabold text-[#E0B3FF] uppercase inline-flex items-center gap-1">
                          <Flame size={11} /> 1 Kill Ludo
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-neon-cyan/15 border border-neon-cyan/40 text-[10px] font-extrabold text-neon-cyan uppercase inline-flex items-center gap-1">
                          Ludo Classic
                        </span>
                      )}
                      <span className="font-mono text-xs font-bold text-white bg-black/50 border border-white/10 px-2.5 py-0.5 rounded-md">
                        Report: {report.reportId}
                      </span>
                      <span className="font-mono text-xs font-bold text-[#E0B3FF] bg-[#191124] border border-[#49305F] px-2.5 py-0.5 rounded-md">
                        Match: {report.matchId}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border uppercase ${getReportBadgeStyle(
                          report.status
                        )}`}
                      >
                        {report.status}
                      </span>
                    </div>

                    <p className="text-xs text-gray-400">
                      Reported {new Date(report.createdAt).toLocaleString()} • Current Match Status:{" "}
                      <strong className="text-white">
                        {match ? getMatchStatusLabel(match.status) : "N/A"}
                      </strong>{" "}
                      {match?.frozen && <span className="text-[#E0B3FF]">(Frozen)</span>}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 bg-[#191124] border border-[#49305F] rounded-xl px-4 py-2.5 text-xs">
                    <div>
                      <span className="text-gray-400 block text-[10px] uppercase">Entry Fee</span>
                      <span className="font-bold text-white text-sm">🪙 {report.entryAmount}</span>
                    </div>
                    <div className="h-6 w-px bg-gray-800" />
                    <div>
                      <span className="text-gray-400 block text-[10px] uppercase">Room Code</span>
                      <span className="font-mono font-bold text-[#E0B3FF] text-sm">
                        {report.roomCode || match?.roomCode || "—"}
                      </span>
                    </div>
                    <div className="h-6 w-px bg-gray-800" />
                    <div>
                      <span className="text-gray-400 block text-[10px] uppercase">Penalty Rule</span>
                      <span className="font-bold text-red-400 text-sm">₹{ONE_KILL_PENALTY_AMOUNT}</span>
                    </div>
                  </div>
                </div>

                {/* Players & Room Code Info */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div className="bg-black/35 border border-emerald-500/25 rounded-xl p-3.5 space-y-1">
                    <p className="text-[10px] uppercase font-bold text-emerald-400 flex items-center gap-1">
                      <User size={12} /> Reporter (Claimant)
                    </p>
                    <p className="font-bold text-white text-sm">
                      {getPlayerDisplayName(report.reporterId, report.reporterName, match)}
                    </p>
                    <p className="font-mono text-[11px] text-gray-400 truncate">
                      UID: {report.reporterId}
                    </p>
                    <p className="text-gray-300">
                      Balance: 🪙 {reporterUser?.balance ?? "—"} • Locked: 🪙 {reporterUser?.lockedBalance ?? "—"}
                    </p>
                  </div>

                  <div className="bg-black/35 border border-red-500/30 rounded-xl p-3.5 space-y-1">
                    <p className="text-[10px] uppercase font-bold text-red-400 flex items-center gap-1">
                      <ShieldAlert size={12} /> Reported Player
                    </p>
                    <p className="font-bold text-white text-sm">
                      {getPlayerDisplayName(report.reportedUserId, report.reportedUserName, match)}
                    </p>
                    <p className="font-mono text-[11px] text-gray-400 truncate">
                      UID: {report.reportedUserId}
                    </p>
                    <p className="text-gray-300">
                      Balance: 🪙 {reportedUser?.balance ?? "—"} • Total Penalties: ₹
                      {reportedUser?.totalPenalties ?? 0}
                    </p>
                  </div>

                  <div className="bg-black/35 border border-white/10 rounded-xl p-3.5 space-y-1">
                    <p className="text-[10px] uppercase font-bold text-orange-300 flex items-center gap-1">
                      <KeyRound size={12} /> Room Code Submission History
                    </p>
                    <p className="text-white font-semibold">
                      Submitted By:{" "}
                      {report.roomCodeSubmittedBy
                        ? `${getPlayerDisplayName(
                            report.roomCodeSubmittedBy,
                            report.roomCodeSubmittedBy === match?.playerA ? match?.playerAName : null,
                            match
                          )}${report.roomCodeSubmittedBy === match?.playerA ? " (Creator)" : ""}`
                        : "Creator"}
                    </p>
                    {(Array.isArray(report.roomCodeHistory) && report.roomCodeHistory.length > 0
                      ? report.roomCodeHistory
                      : match?.roomCodeHistory || []
                    )
                      .slice(0, 3)
                      .map((h: any, idx: number) => (
                        <p key={idx} className="font-mono text-[11px] text-gray-400">
                          {h.action}: {h.roomCode} ({new Date(h.timestamp).toLocaleTimeString()})
                        </p>
                      ))}
                  </div>
                </div>

                {/* Reporter Description */}
                {report.description && (
                  <div className="bg-[#191124] border border-[#49305F] rounded-xl p-3 text-xs text-[#A7A0B2]">
                    <strong className="text-[#E0B3FF]">Reporter Explanation:</strong> {report.description}
                  </div>
                )}

                {/* Evidence Gallery (Reporter Wrong-Mode Proof + Player A / Player B Evidence) */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-[#191124] border border-[#49305F] rounded-xl p-3 space-y-2">
                    <p className="text-xs font-bold text-[#E0B3FF] flex items-center gap-1.5">
                      <AlertTriangle size={14} /> Reporter Wrong-Mode Proof
                    </p>
                    <button
                      type="button"
                      onClick={() => setFullscreenImage(report.screenshotUrl)}
                      className="w-full relative group rounded-lg overflow-hidden border border-[#49305F] block"
                    >
                      <img
                        src={report.screenshotUrl}
                        alt="Wrong mode report proof"
                        className="w-full h-44 object-cover group-hover:scale-105 transition-transform"
                      />
                      <span className="absolute bottom-2 right-2 px-2 py-1 rounded bg-black/80 text-[10px] text-white flex items-center gap-1">
                        <Eye size={11} /> Zoom
                      </span>
                    </button>
                  </div>

                  {["playerA", "playerB"].map((role) => {
                    const ev = match?.evidence?.[role];
                    const pName =
                      role === "playerA"
                        ? match?.playerAName || "Player A"
                        : match?.playerBName || "Player B";
                    return (
                      <div
                        key={role}
                        className="bg-black/35 border border-gray-800 rounded-xl p-3 space-y-2"
                      >
                        <p className="text-xs font-bold text-gray-300">
                          {role === "playerA" ? "Player A" : "Player B"} Match Proof ({pName})
                        </p>
                        {ev?.screenshotUrl ? (
                          <button
                            type="button"
                            onClick={() => setFullscreenImage(ev.screenshotUrl)}
                            className="w-full relative group rounded-lg overflow-hidden border border-white/10 block"
                          >
                            <img
                              src={ev.screenshotUrl}
                              alt={`${pName} match proof`}
                              className="w-full h-44 object-cover group-hover:scale-105 transition-transform"
                            />
                            <span className="absolute bottom-2 right-2 px-2 py-1 rounded bg-black/80 text-[10px] text-white flex items-center gap-1">
                              <Eye size={11} /> Zoom
                            </span>
                          </button>
                        ) : (
                          <div className="h-44 rounded-lg border border-dashed border-gray-800 flex items-center justify-center text-xs text-gray-500">
                            No result screenshot uploaded
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Match Wallet Transactions */}
                {matchTxs.length > 0 && (
                  <div className="bg-black/35 border border-white/10 rounded-xl p-3.5 space-y-2">
                    <p className="text-xs font-bold text-gray-300 flex items-center gap-1.5">
                      <History size={13} className="text-neon-cyan" /> Match Ledger &amp; Penalty History
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {matchTxs.slice(0, 6).map((tx) => (
                        <div
                          key={tx.id}
                          className="bg-black/40 border border-white/5 rounded-lg p-2.5 text-[11px]"
                        >
                          <div className="flex justify-between font-bold">
                            <span className="text-gray-200 truncate">{tx.type}</span>
                            <span
                              className={
                                Number(tx.amount) >= 0 ? "text-emerald-400" : "text-red-400"
                              }
                            >
                              {Number(tx.amount) >= 0 ? `+${tx.amount}` : tx.amount}
                            </span>
                          </div>
                          <p className="text-gray-400 truncate mt-0.5 font-medium">
                            {getPlayerDisplayName(
                              tx.userId,
                              tx.userName ||
                                (tx.userId === report.reporterId
                                  ? report.reporterName
                                  : tx.userId === report.reportedUserId
                                    ? report.reportedUserName
                                    : null),
                              match
                            )}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Resolution Banner or Admin Action Buttons */}
                {isFinalized ? (
                  <div className="rounded-xl bg-black/50 border border-emerald-500/30 p-3.5 text-xs space-y-1">
                    <p className="font-bold text-white flex items-center gap-1.5">
                      <CheckCircle2 size={15} className="text-emerald-400" />
                      Resolved as {report.status} by {report.reviewedByName || "Admin"} on{" "}
                      {report.reviewedAt ? new Date(report.reviewedAt).toLocaleString() : "—"}
                    </p>
                    {report.adminNotes && <p className="text-gray-300">Note: {report.adminNotes}</p>}
                    {report.status === REPORT_STATUSES.VERIFIED && (
                      <p className="text-[#E0B3FF] font-semibold">
                        Innocent Credit: 🪙 {report.payoutAmount || 0} ({report.payoutPolicy}) • Penalty Charged: ₹
                        {report.penaltyAmount || 0}
                        {typeof report.penaltyBalanceBefore === "number" &&
                        typeof report.penaltyBalanceAfter === "number"
                          ? ` (Balance: 🪙 ${report.penaltyBalanceBefore} → 🪙 ${report.penaltyBalanceAfter}${report.penaltyBalanceAfter < 0 ? ` • Debt: 🪙 ${Math.abs(report.penaltyBalanceAfter)}` : ""})`
                          : report.penaltyShortfall
                            ? ` (Shortfall ₹${report.penaltyShortfall})`
                            : ""}
                      </p>
                    )}
                  </div>
                ) : isLinkedMatchFinalized ? (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-amber-200">
                      <p className="font-bold text-amber-300">
                        Associated match already finalized ({getMatchStatusLabel(match.status)})
                      </p>
                      <p className="text-amber-200/80 mt-0.5">
                        Match settlement is already locked, so payouts cannot be changed. Dismiss this report to remove it from Pending.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openModal(report, REPORT_STATUSES.REJECTED, {
                          dismissFinalizedMatch: true,
                          finalizedMatchStatus: match.status,
                        })
                      }
                      className="px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                    >
                      <XCircle size={15} /> Dismiss Report
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => openModal(report, REPORT_STATUSES.VERIFIED)}
                      className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#7E22CE] to-[#C026D3] hover:brightness-110 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-[0_0_16px_rgba(183,108,255,0.3)]"
                    >
                      <Gavel size={15} /> Verify Wrong Mode &amp; Penalize ₹{ONE_KILL_PENALTY_AMOUNT}
                    </button>
                    <button
                      type="button"
                      onClick={() => openModal(report, REPORT_STATUSES.REJECTED)}
                      className="px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1.5"
                    >
                      <XCircle size={15} /> Reject Report (No Penalty)
                    </button>
                    <button
                      type="button"
                      onClick={() => openModal(report, REPORT_STATUSES.INSUFFICIENT_EVIDENCE)}
                      className="px-4 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1.5"
                    >
                      <FileWarning size={15} /> Insufficient Evidence / Request Proof
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Admin Decision Modal */}
      {modalState && (
        <div
          onClick={() => !submittingDecision && setModalState(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#140E1D] border-2 border-[#49305F] shadow-[0_0_36px_rgba(183,108,255,0.22)] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#49305F] flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white flex items-center gap-2">
                <Gavel size={18} className="text-[#B76CFF]" />
                {modalState.decision === REPORT_STATUSES.VERIFIED
                  ? "Verify Wrong Mode & Apply ₹100 Penalty"
                  : modalState.dismissFinalizedMatch
                    ? "Dismiss Report (Match Already Finalized)"
                    : modalState.decision === REPORT_STATUSES.REJECTED
                      ? "Reject Wrong-Mode Report"
                      : "Mark Insufficient Evidence"}
              </h3>
              <button
                type="button"
                disabled={submittingDecision}
                onClick={() => setModalState(null)}
                className="text-gray-400 hover:text-white p-1"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={submitDecision} className="p-5 space-y-4 text-xs">
              {modalState.decision === REPORT_STATUSES.VERIFIED && (
                <>
                  {(() => {
                    const modalMatch = matchesMap[modalState.report.matchId];
                    const reportedDisplayName = getPlayerDisplayName(
                      modalState.report.reportedUserId,
                      modalState.report.reportedUserName,
                      modalMatch
                    );
                    const reporterDisplayName = getPlayerDisplayName(
                      modalState.report.reporterId,
                      modalState.report.reporterName,
                      modalMatch
                    );
                    return (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-[#191124] border border-[#49305F] p-3">
                          <div>
                            <span className="text-[10px] uppercase font-bold text-red-400 block">
                              Reported Player
                            </span>
                            <span className="font-bold text-white text-sm">
                              {reportedDisplayName}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase font-bold text-emerald-400 block">
                              Reported By
                            </span>
                            <span className="font-bold text-white text-sm">
                              {reporterDisplayName}
                            </span>
                          </div>
                        </div>

                        <div>
                          <label className="block font-bold text-white mb-1">
                            Responsible Player (To Forfeit &amp; Penalize ₹{ONE_KILL_PENALTY_AMOUNT})
                          </label>
                          <select
                            value={responsibleUserId}
                            onChange={(e) => setResponsibleUserId(e.target.value)}
                            className="w-full rounded-xl bg-[#191124] border border-[#49305F] px-3 py-2.5 text-white focus:outline-none focus:border-[#B76CFF]"
                          >
                            <option value={modalState.report.reportedUserId}>
                              {reportedDisplayName} (Reported)
                            </option>
                            <option value={modalState.report.reporterId}>
                              {reporterDisplayName} (Reporter)
                            </option>
                          </select>
                        </div>
                      </>
                    );
                  })()}

                  <div className="rounded-xl bg-[#191124] border border-[#49305F] px-3 py-2.5 flex items-center justify-between gap-2">
                    <span className="font-bold text-white">Innocent Player Settlement</span>
                    <span className="text-emerald-300 font-semibold">
                      Refund Innocent Player Entry Only
                    </span>
                  </div>

                  {(() => {
                    const targetUser = usersMap[responsibleUserId] || null;
                    const curBal = Number(targetUser?.balance ?? 0);
                    const nextBal = Number((curBal - ONE_KILL_PENALTY_AMOUNT).toFixed(2));
                    const nextDebt = Math.max(0, -nextBal);
                    return (
                      <div className="rounded-xl bg-[#191124] border border-[#49305F] p-3 text-[#A7A0B2] space-y-2">
                        <div className="flex items-start gap-2">
                          <Wallet size={15} className="shrink-0 mt-0.5 text-[#B76CFF]" />
                          <span>
                            One-time ₹{ONE_KILL_PENALTY_AMOUNT} verified penalty for this match (duplicate penalty deductions are blocked). If balance is 0 or insufficient, wallet balance will become negative and future deposits/winnings will recover the debt first.
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#140E1D] border border-[#49305F] p-2.5 text-[11px]">
                          <div>
                            <span className="text-gray-400 block">Current Balance</span>
                            <span className={`font-mono font-bold ${curBal < 0 ? "text-rose-400" : "text-white"}`}>
                              🪙 {curBal}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-400 block">Penalty Amount</span>
                            <span className="font-mono font-bold text-rose-400">
                              - 🪙 {ONE_KILL_PENALTY_AMOUNT}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-400 block">Resulting Balance</span>
                            <span className={`font-mono font-bold ${nextBal < 0 ? "text-rose-400" : "text-emerald-400"}`}>
                              🪙 {nextBal}
                              {nextDebt > 0 ? ` (Debt ₹${nextDebt})` : ""}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </>
              )}

              {modalState.decision === REPORT_STATUSES.INSUFFICIENT_EVIDENCE && (
                <label className="flex items-center gap-2 text-amber-200 font-semibold">
                  <input
                    type="checkbox"
                    checked={requestAdditionalEvidence}
                    onChange={(e) => setRequestAdditionalEvidence(e.target.checked)}
                    className="rounded border-amber-500"
                  />
                  Allow reporter to upload clearer screenshot proof on this report
                </label>
              )}

              <div>
                <label className="block font-bold text-gray-200 mb-1">Admin Decision Note *</label>
                <textarea
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  rows={3}
                  required
                  className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={submittingDecision}
                  onClick={() => setModalState(null)}
                  className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingDecision}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#7E22CE] to-[#C026D3] hover:brightness-110 text-white font-extrabold flex items-center gap-1.5 disabled:opacity-50 shadow-[0_0_16px_rgba(183,108,255,0.3)]"
                >
                  {submittingDecision ? "Executing..." : "Confirm Decision"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Image Viewer */}
      {fullscreenImage && (
        <div
          onClick={() => setFullscreenImage(null)}
          className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-4 cursor-zoom-out"
        >
          <img
            src={fullscreenImage}
            alt="Enlarged Proof"
            className="max-w-full max-h-[88vh] object-contain rounded-xl border border-[#49305F] shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
