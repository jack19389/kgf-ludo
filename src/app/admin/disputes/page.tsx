"use client";

import { useState, useEffect, useMemo } from "react";
import {
  AlertOctagon,
  ShieldAlert,
  Coins,
  SplitSquareHorizontal,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Eye,
  User,
  Lock,
  Unlock,
  UploadCloud,
  History,
  FileWarning,
  ScanText,
  Clock,
  ChevronDown,
  ChevronUp,
  Ban,
  Flame,
} from "lucide-react";
import toast from "react-hot-toast";
import { calculateMatchFee, getMatchSettlementDisplayDetails } from "@/lib/utils/fee";
import { MatchSettlementBreakdownCard } from "@/components/admin/MatchSettlementBreakdownCard";
import {
  DISPUTE_QUEUE_STATUSES,
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  MATCH_STATUSES,
  getMatchStatusLabel,
  getVerifiedGameMode,
  isRecordAmbiguousGameMode,
  isRecordInGameMode,
  isWrongModeOnlyDisputeMatch,
} from "@/lib/matches/constants";

interface DisputeActionModalState {
  match: DisputeMatch;
  action:
  | "PLAYER_A_WIN"
  | "PLAYER_B_WIN"
  | "DRAW"
  | "REJECT_BOTH"
  | "REQUEST_ADDITIONAL_EVIDENCE"
  | "FREEZE_MATCH"
  | "UNFREEZE_MATCH";
  title: string;
  description: string;
  tone: "emerald" | "pink" | "blue" | "red" | "amber";
}

interface DisputeMatch {
  id: string;
  matchId: string;
  gameMode?: string | null;
  gameModeVerified?: boolean;
  gameModeNeedsAdminReview?: boolean;
  roomCode?: string;
  entryAmount: number;
  poolAmount: number;
  feePercent?: number;
  platformFee: number;
  originalPlatformFee?: number;
  winnerPrize: number;
  winnerExtraWinningAmount?: number;
  referralCommissionPercentage?: number;
  referralCommissionAmount?: number;
  finalPlatformFee?: number;
  settlement?: string;
  status: string;
  frozen?: boolean;
  frozenReason?: string;
  playerA?: string;
  playerB?: string;
  playerAName?: string;
  playerBName?: string;
  evidence?: {
    playerA?: any;
    playerB?: any;
  };
  claimA?: string;
  claimB?: string;
  screenshotUrl?: string | null;
  proofUrlA?: string | null;
  proofUrlB?: string | null;
  submittedAtA?: number | null;
  submittedAtB?: number | null;
  provisionalWinner?: string | null;
  decisionReason?: string | null;
  settlementPolicy?: string | null;
  disputeNotes?: string;
  resolutionMethod?: string;
  verifiedWinner?: string;
  resolvedAt?: number;
  resultSubmissionStartedAt?: number;
  evidenceDeadlineAt?: number;
  createdAt?: any;
  statusHistory?: any[];
  roomCodeHistory?: any[];
  evidenceCorrectionHistory?: any[];
  wasDisputed?: boolean;
}

export default function AdminDisputesPage() {
  const [activeTab, setActiveTab] = useState<"PENDING" | "RESOLVED">("PENDING");
  const [subFilter, setSubFilter] = useState<
    "ALL" | "DISPUTED" | "ADMIN_REVIEW" | "NO_EVIDENCE" | "FROZEN"
  >("ALL");
  const [modeFilter, setModeFilter] = useState<"ALL" | "CLASSIC" | "ONE_KILL" | "NEEDS_REVIEW">("ALL");
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);
  const [matches, setMatches] = useState<DisputeMatch[]>([]);
  const [disputeCountsByUser, setDisputeCountsByUser] = useState<Record<string, number>>({});
  const [userMap, setUserMap] = useState<
    Record<string, { displayName?: string; phoneNumber?: string; phone?: string; email?: string }>
  >({});
  const [autoSettleMode, setAutoSettleMode] = useState<"ADMIN_REVIEW" | "AUTO_SETTLE">("ADMIN_REVIEW");
  const [loading, setLoading] = useState(true);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});

  // Confirmation & Mandatory Reason Modal State
  const [modalState, setModalState] = useState<DisputeActionModalState | null>(null);
  const [reasonInput, setReasonInput] = useState("");
  const [extensionMinutes, setExtensionMinutes] = useState(7);
  const [submittingAction, setSubmittingAction] = useState(false);

  // Subscribe to matches and platform safety mode in real-time
  useEffect(() => {
    let unsubscribeMatches: () => void = () => { };
    let unsubscribeSettings: () => void = () => { };
    let mounted = true;

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, doc, onSnapshot, query, orderBy, getDocs, where }) => {
        if (!db || !mounted) return;

        unsubscribeSettings = onSnapshot(doc(db, "settings", "platform"), (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            const mode = data?.resultVerification?.autoSettleMode;
            setAutoSettleMode(mode === "AUTO_SETTLE" ? "AUTO_SETTLE" : "ADMIN_REVIEW");
          }
        });

        const q = query(collection(db, "matches"), orderBy("createdAt", "desc"));
        unsubscribeMatches = onSnapshot(
          q,
          (snapshot) => {
            const list: DisputeMatch[] = [];
            const userIds = new Set<string>();
            const disputeCounter: Record<string, number> = {};

            snapshot.forEach((d) => {
              const data = d.data();
              if (isWrongModeOnlyDisputeMatch(data)) {
                return;
              }
              const entryAmount = Number(data.entryAmount || data.entryFee || 0);
              const fallbackCalc = calculateMatchFee(entryAmount, 2);
              const poolAmount =
                typeof data.poolAmount === "number" && data.poolAmount > 0
                  ? data.poolAmount
                  : fallbackCalc.totalStack;
              const platformFee =
                typeof data.platformFee === "number" && Number.isFinite(data.platformFee)
                  ? data.platformFee
                  : typeof data.winnerPrize === "number" && Number.isFinite(data.winnerPrize)
                  ? Math.max(0, poolAmount - data.winnerPrize)
                  : fallbackCalc.totalPlatformFee;
              const winnerPrize =
                typeof data.winnerPrize === "number" && Number.isFinite(data.winnerPrize)
                  ? data.winnerPrize
                  : Math.max(0, poolAmount - platformFee);

              const hadDisputeOrReview =
                data.wasDisputed === true ||
                DISPUTE_QUEUE_STATUSES.includes(data.status) ||
                data.status === MATCH_STATUSES.REJECTED ||
                Boolean(data.resolutionMethod) ||
                Boolean(data.disputeNotes);

              if (hadDisputeOrReview) {
                if (data.playerA && !String(data.playerA).startsWith("MOCK_")) {
                  disputeCounter[data.playerA] = (disputeCounter[data.playerA] || 0) + 1;
                }
                if (data.playerB && !String(data.playerB).startsWith("MOCK_")) {
                  disputeCounter[data.playerB] = (disputeCounter[data.playerB] || 0) + 1;
                }
              }

              const isQueueItem =
                DISPUTE_QUEUE_STATUSES.includes(data.status) ||
                data.frozen === true ||
                data.status === MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN ||
                data.status === MATCH_STATUSES.AWAITING_DEADLINE;

              const isResolvedItem =
                FINALIZED_MATCH_STATUSES.includes(data.status) && hadDisputeOrReview;

              if (isQueueItem || isResolvedItem) {
                list.push({
                  id: d.id,
                  matchId: data.matchId || d.id,
                  roomCode: data.roomCode,
                  entryAmount,
                  poolAmount,
                  feePercent: typeof data.feePercent === "number" ? data.feePercent : undefined,
                  platformFee,
                  originalPlatformFee:
                    typeof data.originalPlatformFee === "number" ? data.originalPlatformFee : platformFee,
                  winnerPrize,
                  winnerExtraWinningAmount:
                    typeof data.winnerExtraWinningAmount === "number" ? data.winnerExtraWinningAmount : undefined,
                  referralCommissionPercentage:
                    typeof data.referralCommissionPercentage === "number"
                      ? data.referralCommissionPercentage
                      : undefined,
                  referralCommissionAmount:
                    typeof data.referralCommissionAmount === "number" ? data.referralCommissionAmount : 0,
                  finalPlatformFee:
                    typeof data.finalPlatformFee === "number" ? data.finalPlatformFee : undefined,
                  settlement: data.settlement,
                  status: data.status,
                  frozen: Boolean(data.frozen),
                  frozenReason: data.frozenReason,
                  playerA: data.playerA,
                  playerB: data.playerB,
                  playerAName: data.playerAName,
                  playerBName: data.playerBName,
                  evidence: data.evidence || {},
                  claimA: data.claimA || data.evidence?.playerA?.claimedOutcome,
                  claimB: data.claimB || data.evidence?.playerB?.claimedOutcome,
                  screenshotUrl: data.screenshotUrl || data.winnerProofUrl || null,
                  proofUrlA:
                    data.evidence?.playerA?.screenshotUrl ||
                    data.proofUrlA ||
                    data.playerAProof ||
                    (data.submittedBy === data.playerA ? data.screenshotUrl : null),
                  proofUrlB:
                    data.evidence?.playerB?.screenshotUrl ||
                    data.proofUrlB ||
                    data.playerBProof ||
                    (data.submittedBy === data.playerB ? data.screenshotUrl : null),
                  submittedAtA: data.evidence?.playerA?.submittedAt || data.submittedAtA || null,
                  submittedAtB: data.evidence?.playerB?.submittedAt || data.submittedAtB || null,
                  provisionalWinner: data.provisionalWinner || null,
                  decisionReason: data.decisionReason || null,
                  settlementPolicy: data.settlementPolicy || null,
                  disputeNotes: data.disputeNotes,
                  resolutionMethod: data.resolutionMethod,
                  verifiedWinner: data.verifiedWinner,
                  resolvedAt: data.resolvedAt,
                  resultSubmissionStartedAt: data.resultSubmissionStartedAt,
                  evidenceDeadlineAt: data.evidenceDeadlineAt,
                  createdAt: data.createdAt,
                  statusHistory: Array.isArray(data.statusHistory) ? data.statusHistory : [],
                  roomCodeHistory: Array.isArray(data.roomCodeHistory) ? data.roomCodeHistory : [],
                  evidenceCorrectionHistory: Array.isArray(data.evidenceCorrectionHistory)
                    ? data.evidenceCorrectionHistory
                    : [],
                  wasDisputed: Boolean(data.wasDisputed),
                });

                if (data.playerA && !String(data.playerA).startsWith("MOCK_")) {
                  userIds.add(data.playerA);
                }
                if (data.playerB && !String(data.playerB).startsWith("MOCK_")) {
                  userIds.add(data.playerB);
                }
              }
            });

            setDisputeCountsByUser(disputeCounter);
            setMatches(list);
            setLoading(false);

            // Chunk user lookups by 30 IDs max per Firestore `in` query
            if (userIds.size > 0) {
              const uidArray = Array.from(userIds);
              const chunks: string[][] = [];
              for (let i = 0; i < uidArray.length; i += 30) {
                chunks.push(uidArray.slice(i, i + 30));
              }
              Promise.all(
                chunks.map((chunk) =>
                  getDocs(query(collection(db, "users"), where("__name__", "in", chunk)))
                )
              )
                .then((snaps) => {
                  const map: Record<string, any> = {};
                  for (const s of snaps) {
                    s.forEach((uDoc) => {
                      map[uDoc.id] = uDoc.data();
                    });
                  }
                  setUserMap((prev) => ({ ...prev, ...map }));
                })
                .catch(() => { });
            }
          },
          (err) => {
            console.error("Disputes listener error:", err);
            toast.error("Failed to load live disputes: " + err.message);
            setLoading(false);
          }
        );
      });
    });

    return () => {
      mounted = false;
      unsubscribeMatches();
      unsubscribeSettings();
    };
  }, []);

  const filterByMode = (list: DisputeMatch[]) => {
    if (modeFilter === "ALL") return list;
    if (modeFilter === "CLASSIC") return list.filter((m) => isRecordInGameMode(m, GAME_MODES.CLASSIC));
    if (modeFilter === "ONE_KILL") return list.filter((m) => isRecordInGameMode(m, GAME_MODES.ONE_KILL));
    return list.filter((m) => isRecordAmbiguousGameMode(m));
  };

  const pendingDisputes = useMemo(
    () =>
      matches.filter(
        (m) =>
          !FINALIZED_MATCH_STATUSES.includes(m.status) &&
          (DISPUTE_QUEUE_STATUSES.includes(m.status) ||
            m.frozen ||
            m.status === MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN ||
            m.status === MATCH_STATUSES.AWAITING_DEADLINE)
      ),
    [matches]
  );

  const filteredPending = useMemo(() => {
    const modeScoped = filterByMode(pendingDisputes);
    if (subFilter === "ALL") return modeScoped;
    if (subFilter === "FROZEN") return modeScoped.filter((m) => m.frozen);
    return modeScoped.filter((m) => m.status === subFilter);
  }, [pendingDisputes, subFilter, modeFilter]);

  const resolvedDisputes = useMemo(
    () => filterByMode(matches.filter((m) => FINALIZED_MATCH_STATUSES.includes(m.status))),
    [matches, modeFilter]
  );

  const displayedList = activeTab === "PENDING" ? filteredPending : resolvedDisputes;

  const getUserLabel = (uid?: string, explicitName?: string) => {
    if (!uid) return "Unknown";
    if (uid.startsWith("MOCK_")) return uid;
    const info = userMap[uid];
    const name = info?.displayName || explicitName;
    const phone = info?.phoneNumber || info?.phone;
    if (name && phone) return `${name} (${phone})`;
    if (name) return `${name} (${uid.slice(0, 6)})`;
    if (phone) return `${phone} (${uid.slice(0, 6)})`;
    return uid;
  };

  const openActionModal = (config: DisputeActionModalState, defaultReason: string) => {
    setModalState(config);
    setReasonInput(defaultReason);
    setExtensionMinutes(7);
  };

  const confirmDisputeAction = async () => {
    if (!modalState) return;
    if (reasonInput.trim().length < 3) {
      toast.error("Please enter a valid audit reason (at least 3 characters).");
      return;
    }

    const loadingToast = toast.loading(`Applying admin decision (${modalState.title})...`);
    try {
      setSubmittingAction(true);
      const { auth } = await import("@/lib/firebase/config");
      const token = await auth.currentUser?.getIdToken();

      if (!token) {
        toast.error("Admin session expired. Please log in again.", { id: loadingToast });
        return;
      }

      const verifiedMode = getVerifiedGameMode(modalState.match.gameMode);
      const res = await fetch("/api/admin/matches/resolve", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          matchId: modalState.match.id,
          action: modalState.action,
          reason: reasonInput.trim(),
          ...(verifiedMode ? { expectedGameMode: verifiedMode } : {}),
          extensionMinutes:
            modalState.action === "REQUEST_ADDITIONAL_EVIDENCE" ? extensionMinutes : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Action failed");
      }

      toast.success(data.message || "Admin action recorded successfully!", { id: loadingToast });
      setModalState(null);
      setReasonInput("");
    } catch (err: any) {
      toast.error(err.message || "Failed to execute admin action", { id: loadingToast });
    } finally {
      setSubmittingAction(false);
    }
  };

  const renderEvidenceMetadataCard = (
    evidence: any,
    sideLabel: string,
    legacyUrl?: string | null,
    submittedAt?: number | null
  ) => {
    const imgUrl = evidence?.screenshotUrl || legacyUrl;
    const report = evidence?.antiFraudReport;
    const flags: any[] = Array.isArray(report?.flags) ? report.flags : [];

    return (
      <div className="space-y-3">
        {imgUrl ? (
          <div className="relative group bg-black/50 rounded-xl border border-gray-800 overflow-hidden aspect-[4/3] sm:aspect-video flex items-center justify-center">
            <img
              src={imgUrl}
              alt={`${sideLabel} Proof`}
              className="max-h-full max-w-full object-contain cursor-pointer transition-transform group-hover:scale-105"
              onClick={() => setFullscreenImage(imgUrl)}
            />
            <button
              type="button"
              onClick={() => setFullscreenImage(imgUrl)}
              className="absolute bottom-2 right-2 bg-black/80 hover:bg-black text-white text-xs font-bold px-2.5 py-1.5 rounded-lg flex items-center gap-1 border border-white/10"
            >
              <Eye size={13} /> Zoom
            </button>
          </div>
        ) : (
          <div className="bg-[#0a0a0f] border border-dashed border-gray-800 rounded-xl p-6 text-center aspect-[4/3] sm:aspect-video flex flex-col items-center justify-center">
            <XCircle className="text-gray-600 mb-2" size={28} />
            <p className="text-gray-400 text-xs font-semibold">No screenshot uploaded</p>
            <p className="text-[11px] text-gray-600 mt-0.5">Player has not submitted proof yet</p>
          </div>
        )}

        {/* Evidence Metadata & Anti-Fraud Analysis */}
        {(evidence || submittedAt) && (
          <div className="bg-[#0a0a0f] border border-gray-800 rounded-xl p-3 text-[11px] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-800/80 pb-2">
              <span className="text-gray-400 flex items-center gap-1">
                <Clock size={12} className="text-neon-cyan" />
                {submittedAt
                  ? new Date(submittedAt).toLocaleString()
                  : evidence?.submittedAt
                    ? new Date(evidence.submittedAt).toLocaleString()
                    : "Timestamp recorded"}
              </span>
              {report?.riskLevel && (
                <span
                  className={`px-2 py-0.5 rounded font-bold uppercase ${report.riskLevel === "HIGH"
                    ? "bg-red-500/20 text-red-400 border border-red-500/40"
                    : report.riskLevel === "MEDIUM"
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                      : "bg-green-500/15 text-green-400 border border-green-500/30"
                    }`}
                >
                  Risk: {report.riskLevel}
                </span>
              )}
            </div>

            {evidence && (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-gray-400 font-mono text-[10px]">
                <span className="truncate">
                  Hash: {String(evidence.fileHash || "").slice(0, 14)}...
                </span>
                <span>
                  Size:{" "}
                  {evidence.byteSize
                    ? `${Math.round(evidence.byteSize / 1024)} KB`
                    : "N/A"}{" "}
                  {evidence.width && evidence.height
                    ? `(${evidence.width}×${evidence.height})`
                    : ""}
                </span>
                {evidence.cloudinaryPublicId && (
                  <span className="col-span-2 truncate text-gray-500">
                    Public ID: {evidence.cloudinaryPublicId}
                  </span>
                )}
              </div>
            )}

            {report?.ocrSummary && (
              <div className="bg-black/40 border border-gray-800/70 rounded-lg p-2 space-y-1">
                <p className="text-[10px] font-bold uppercase text-gray-400 flex items-center gap-1">
                  <ScanText size={12} className="text-neon-purple" />
                  OCR Advisory ({report.ocrSummary.status})
                  {report.ocrSummary.roomCodeMatched === true && (
                    <span className="ml-auto text-green-400">Room Code Matched ✓</span>
                  )}
                  {report.ocrSummary.roomCodeMatched === false && (
                    <span className="ml-auto text-amber-400">Room Code Not Matched</span>
                  )}
                </p>
                {report.ocrSummary.snippet ? (
                  <p className="text-[10px] text-gray-400 line-clamp-2 font-mono">
                    {report.ocrSummary.snippet}
                  </p>
                ) : (
                  <p className="text-[10px] text-gray-500">No OCR text extracted</p>
                )}
              </div>
            )}

            {flags.length > 0 && (
              <div className="space-y-1 pt-1">
                {flags.map((flag: any, idx: number) => (
                  <div
                    key={`${flag.code}_${idx}`}
                    className={`p-2 rounded-lg border text-[10px] flex items-start gap-1.5 ${flag.severity === "HIGH"
                      ? "bg-red-500/10 border-red-500/30 text-red-300"
                      : flag.severity === "MEDIUM"
                        ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                        : "bg-gray-800/70 border-gray-700 text-gray-300"
                      }`}
                  >
                    <FileWarning size={12} className="shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-mono">{flag.code}:</strong> {flag.message}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-7xl mx-auto">
      <header className="mb-6 sm:mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
            <AlertOctagon className="text-red-500 shrink-0" size={28} />
            <span>Disputed Matches &amp; Verification</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">
            Review 7-minute evidence submissions, anti-fraud warnings, and settle wallets safely.
          </p>
        </div>

        <div className="bg-[#14141e] border border-gray-800 rounded-xl px-4 py-2.5 text-xs flex items-center gap-3 self-start lg:self-auto">
          <span
            className={`w-2.5 h-2.5 rounded-full ${autoSettleMode === "AUTO_SETTLE" ? "bg-amber-400" : "bg-green-400"
              }`}
          />
          <div>
            <p className="text-[10px] uppercase tracking-wider text-gray-400 font-bold">
              Single-Upload Policy
            </p>
            <p className="font-bold text-white">
              {autoSettleMode === "AUTO_SETTLE" ? "AUTO_SETTLE (Instant)" : "ADMIN_REVIEW (Safety Hold)"}
            </p>
          </div>
        </div>
      </header>

      {/* Main Tabs */}
      <div className="flex space-x-1 border-b border-gray-800 mb-4 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveTab("PENDING")}
          className={`px-4 py-2.5 font-medium text-xs sm:text-sm transition-colors relative flex items-center gap-2 whitespace-nowrap shrink-0 ${activeTab === "PENDING" ? "text-neon-purple font-bold" : "text-gray-400 hover:text-white"
            }`}
        >
          <span>Action Required ({pendingDisputes.length})</span>
          {pendingDisputes.length > 0 && (
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          )}
          {activeTab === "PENDING" && (
            <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-neon-purple shadow-[0_0_10px_#8b5cf6]" />
          )}
        </button>
        <button
          onClick={() => setActiveTab("RESOLVED")}
          className={`px-4 py-2.5 font-medium text-xs sm:text-sm transition-colors relative whitespace-nowrap shrink-0 ${activeTab === "RESOLVED" ? "text-neon-purple font-bold" : "text-gray-400 hover:text-white"
            }`}
        >
          Resolved History ({resolvedDisputes.length})
          {activeTab === "RESOLVED" && (
            <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-neon-purple shadow-[0_0_10px_#8b5cf6]" />
          )}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {[
          { key: "ALL", label: "All Modes" },
          { key: "CLASSIC", label: "Ludo Classic" },
          { key: "ONE_KILL", label: "1 Kill" },
          { key: "NEEDS_REVIEW", label: "Needs Review" },
        ].map((mTab) => (
          <button
            key={mTab.key}
            type="button"
            onClick={() => setModeFilter(mTab.key as any)}
            className={`px-3 py-1 rounded-lg text-xs font-bold border transition-colors ${modeFilter === mTab.key
              ? mTab.key === "ONE_KILL"
                ? "bg-[#191124] border-[#B76CFF] text-[#E0B3FF]"
                : mTab.key === "NEEDS_REVIEW"
                  ? "bg-amber-500/20 border-amber-500/40 text-amber-300"
                  : "bg-neon-cyan/20 border-neon-cyan/40 text-neon-cyan"
              : "bg-[#14141e] border-gray-800 text-gray-400 hover:text-white"
              }`}
          >
            {mTab.label}
          </button>
        ))}
      </div>

      {/* Sub-filter Pills for Action Required */}
      {activeTab === "PENDING" && (
        <div className="flex gap-2 mb-6 overflow-x-auto no-scrollbar pb-1">
          {[
            { key: "ALL", label: `All Queue (${pendingDisputes.length})` },
            {
              key: "DISPUTED",
              label: `Disputed (${pendingDisputes.filter((m) => m.status === "DISPUTED").length})`,
            },
            {
              key: "ADMIN_REVIEW",
              label: `Single-Upload Approval (${pendingDisputes.filter((m) => m.status === "ADMIN_REVIEW").length})`,
            },
            {
              key: "NO_EVIDENCE",
              label: `No Evidence (${pendingDisputes.filter((m) => m.status === "NO_EVIDENCE").length})`,
            },
            {
              key: "FROZEN",
              label: `Frozen (${pendingDisputes.filter((m) => m.frozen).length})`,
            },
          ].map((pill) => (
            <button
              key={pill.key}
              onClick={() => setSubFilter(pill.key as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap border transition-colors ${subFilter === pill.key
                ? "bg-neon-purple/20 border-neon-purple text-neon-purple"
                : "bg-[#14141e] border-gray-800 text-gray-400 hover:text-white"
                }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center p-16 space-y-4">
          <RefreshCw className="animate-spin text-neon-purple" size={36} />
          <p className="text-gray-400">Loading live verification &amp; dispute queue...</p>
        </div>
      ) : displayedList.length === 0 ? (
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-10 sm:p-12 text-center">
          <CheckCircle2 className="mx-auto text-green-400 mb-3" size={44} />
          <h3 className="text-lg sm:text-xl font-bold text-white">
            No {activeTab === "PENDING" ? "Pending Review Matches" : "Resolved Disputes"}
          </h3>
          <p className="text-gray-400 text-sm mt-1 max-w-md mx-auto">
            {activeTab === "PENDING"
              ? "All completed matches and screenshot submissions are clear!"
              : "No historical dispute rulings recorded yet."}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {displayedList.map((dispute) => {
            const isSettled = FINALIZED_MATCH_STATUSES.includes(dispute.status);
            const showHistory = Boolean(expandedHistoryIds[dispute.id]);
            const disputesCountA = dispute.playerA ? disputeCountsByUser[dispute.playerA] || 0 : 0;
            const disputesCountB = dispute.playerB ? disputeCountsByUser[dispute.playerB] || 0 : 0;

            return (
              <div
                key={dispute.id}
                className={`bg-[#14141e] border rounded-xl overflow-hidden shadow-lg ${dispute.frozen
                  ? "border-blue-500/40"
                  : isSettled
                    ? "border-gray-800"
                    : "border-red-500/30"
                  }`}
              >
                {/* Header Bar */}
                <div className="bg-[#1a1a24] p-4 border-b border-gray-800 flex flex-wrap justify-between items-start sm:items-center gap-4">
                  <div className="flex items-start sm:items-center gap-3">
                    <ShieldAlert
                      className={
                        dispute.frozen
                          ? "text-blue-400 shrink-0"
                          : isSettled
                            ? "text-green-400 shrink-0"
                            : "text-red-400 shrink-0"
                      }
                      size={24}
                    />
                    <div>
                      <h3 className="font-bold text-white flex flex-wrap items-center gap-2 text-sm sm:text-base">
                        <span>Match #{dispute.matchId}</span>
                        {isRecordAmbiguousGameMode(dispute) ? (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            NEEDS REVIEW
                          </span>
                        ) : dispute.gameMode === GAME_MODES.ONE_KILL ? (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-[#191124] text-[#E0B3FF] border border-[#B76CFF]/60 inline-flex items-center gap-1">
                            <Flame size={10} className="text-[#B76CFF]" /> 1 KILL
                          </span>
                        ) : (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/30">
                            CLASSIC
                          </span>
                        )}
                        {dispute.roomCode && (
                          <span className="font-mono text-xs bg-gray-800 px-2 py-0.5 rounded text-gray-300">
                            Room: {dispute.roomCode}
                          </span>
                        )}
                        <span
                          className={`text-xs px-2 py-0.5 rounded font-bold ${isSettled
                            ? "bg-green-500/20 text-green-400"
                            : dispute.status === "ADMIN_REVIEW"
                              ? "bg-purple-500/20 text-purple-300"
                              : dispute.status === "NO_EVIDENCE"
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-red-500/20 text-red-400"
                            }`}
                        >
                          {getMatchStatusLabel(dispute.status)}
                        </span>
                        {dispute.frozen && (
                          <span className="text-[11px] px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/40 font-bold">
                            FROZEN
                          </span>
                        )}
                      </h3>

                      <p className="text-xs text-gray-400 mt-1">
                        Created:{" "}
                        {typeof dispute.createdAt === "number"
                          ? new Date(dispute.createdAt).toLocaleString()
                          : dispute.createdAt?.seconds
                            ? new Date(dispute.createdAt.seconds * 1000).toLocaleString()
                            : "Recently opened"}
                        {dispute.resolvedAt && (
                          <span className="ml-2 text-green-400">
                            • Resolved {new Date(dispute.resolvedAt).toLocaleString()}
                          </span>
                        )}
                        {dispute.evidenceDeadlineAt && (
                          <span className="ml-2 text-gray-500">
                            • Deadline: {new Date(dispute.evidenceDeadlineAt).toLocaleTimeString()}
                          </span>
                        )}
                      </p>

                      {dispute.decisionReason && (
                        <p className="text-[11px] font-mono text-neon-cyan mt-0.5">
                          Trigger: {dispute.decisionReason}
                          {dispute.provisionalWinner
                            ? ` • Provisional Winner: ${getUserLabel(dispute.provisionalWinner)}`
                            : ""}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="w-full lg:w-auto lg:min-w-[440px]">
                    <MatchSettlementBreakdownCard details={getMatchSettlementDisplayDetails(dispute)} compact />
                  </div>
                </div>

                {dispute.disputeNotes && (
                  <div className="px-4 sm:px-6 py-2.5 bg-black/30 border-b border-gray-800 text-xs text-gray-300">
                    <span className="text-gray-500 font-bold uppercase mr-2">Notes:</span>
                    {dispute.disputeNotes}
                  </div>
                )}

                {dispute.frozen && dispute.frozenReason && (
                  <div className="px-4 sm:px-6 py-2 bg-blue-500/10 border-b border-blue-500/20 text-xs text-blue-300 flex items-center gap-2">
                    <Lock size={14} className="shrink-0" />
                    <span>Freeze Reason: {dispute.frozenReason}</span>
                  </div>
                )}

                {/* Side-by-Side Player Screenshots & Fraud Metadata */}
                <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 relative">
                  <div className="hidden lg:flex absolute inset-0 items-center justify-center pointer-events-none">
                    <div className="w-11 h-11 bg-[#0f0f13] border-4 border-[#14141e] rounded-full flex items-center justify-center font-black text-gray-500 text-xs z-10">
                      VS
                    </div>
                    <div className="absolute w-px h-full bg-gray-800/60" />
                  </div>

                  {/* Player A */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap justify-between items-center gap-2 p-3 bg-[#0a0a0f] rounded-lg border border-gray-800">
                      <div className="flex items-center gap-2 min-w-0">
                        <User size={16} className="text-neon-purple shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[11px] text-gray-500">
                            Player A (Host) • {disputesCountA} dispute(s)
                          </p>
                          <p className="font-mono text-white text-xs sm:text-sm font-bold truncate">
                            {getUserLabel(dispute.playerA, dispute.playerAName)}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] px-2.5 py-1 rounded font-bold border ${dispute.verifiedWinner === dispute.playerA
                          ? "bg-green-500/20 text-green-400 border-green-500/40"
                          : dispute.claimA === "WON"
                            ? "bg-green-500/10 text-green-400 border-green-500/30"
                            : "bg-gray-800 text-gray-400 border-gray-700"
                          }`}
                      >
                        {dispute.verifiedWinner === dispute.playerA
                          ? "VERIFIED WINNER"
                          : dispute.provisionalWinner === dispute.playerA
                            ? "Provisional Winner"
                            : dispute.claimA
                              ? `Claim: ${dispute.claimA}`
                              : "No Claim"}
                      </span>
                    </div>

                    {renderEvidenceMetadataCard(
                      dispute.evidence?.playerA,
                      "Player A",
                      dispute.proofUrlA || dispute.screenshotUrl,
                      dispute.submittedAtA
                    )}
                  </div>

                  {/* Player B */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap justify-between items-center gap-2 p-3 bg-[#0a0a0f] rounded-lg border border-gray-800">
                      <div className="flex items-center gap-2 min-w-0">
                        <User size={16} className="text-neon-pink shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[11px] text-gray-500">
                            Player B (Opponent) • {disputesCountB} dispute(s)
                          </p>
                          <p className="font-mono text-white text-xs sm:text-sm font-bold truncate">
                            {getUserLabel(dispute.playerB, dispute.playerBName)}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] px-2.5 py-1 rounded font-bold border ${dispute.verifiedWinner === dispute.playerB
                          ? "bg-green-500/20 text-green-400 border-green-500/40"
                          : dispute.claimB === "WON"
                            ? "bg-green-500/10 text-green-400 border-green-500/30"
                            : "bg-gray-800 text-gray-400 border-gray-700"
                          }`}
                      >
                        {dispute.verifiedWinner === dispute.playerB
                          ? "VERIFIED WINNER"
                          : dispute.provisionalWinner === dispute.playerB
                            ? "Provisional Winner"
                            : dispute.claimB
                              ? `Claim: ${dispute.claimB}`
                              : "No Claim"}
                      </span>
                    </div>

                    {renderEvidenceMetadataCard(
                      dispute.evidence?.playerB,
                      "Player B",
                      dispute.proofUrlB,
                      dispute.submittedAtB
                    )}
                  </div>
                </div>

                {/* Expandable Match History / Audit Logs */}
                <div className="px-4 sm:px-6 pb-3">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedHistoryIds((prev) => ({ ...prev, [dispute.id]: !showHistory }))
                    }
                    className="text-xs text-gray-400 hover:text-white flex items-center gap-1.5 font-semibold"
                  >
                    <History size={14} className="text-neon-purple" />
                    Match Lifecycle &amp; Evidence Correction History (
                    {(dispute.statusHistory || []).length} events)
                    {showHistory ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>

                  {showHistory && (
                    <div className="mt-3 bg-[#0a0a0f] border border-gray-800 rounded-xl p-3 space-y-2 text-[11px] max-h-56 overflow-y-auto">
                      {(dispute.statusHistory || []).map((ev: any, idx: number) => (
                        <div
                          key={idx}
                          className="flex flex-wrap justify-between gap-2 border-b border-gray-800/60 pb-1 last:border-0"
                        >
                          <span className="font-mono text-neon-cyan font-bold">
                            {ev.status} {ev.reason ? `(${ev.reason})` : ""}
                          </span>
                          <span className="text-gray-500">
                            {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : ""}
                          </span>
                        </div>
                      ))}
                      {(dispute.roomCodeHistory || []).length > 0 && (
                        <div className="pt-2 border-t border-gray-800">
                          <p className="text-neon-cyan font-bold mb-1">Room Code History:</p>
                          {(dispute.roomCodeHistory || []).map((rc: any, idx: number) => (
                            <p key={idx} className="text-gray-400 font-mono text-[10px]">
                              {rc.action}: {rc.roomCode} by {rc.submittedByName || rc.submittedBy}
                            </p>
                          ))}
                        </div>
                      )}
                      {(dispute.evidenceCorrectionHistory || []).length > 0 && (
                        <div className="pt-2 border-t border-gray-800">
                          <p className="text-amber-400 font-bold mb-1">Evidence Corrections:</p>
                          {(dispute.evidenceCorrectionHistory || []).map((corr: any, idx: number) => (
                            <p key={idx} className="text-gray-400 font-mono text-[10px]">
                              {corr.playerRole} replaced {String(corr.previousFileHash || "").slice(0, 10)} (
                              {corr.reason})
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 6 Admin Controls Footer */}
                {!isSettled && (
                  <div className="bg-[#0f0f13] p-4 border-t border-gray-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        openActionModal(
                          {
                            match: dispute,
                            action: "PLAYER_A_WIN",
                            title: "Declare Player A Winner",
                            description: `Credit 🪙${dispute.winnerPrize} prize to ${getUserLabel(
                              dispute.playerA,
                              dispute.playerAName
                            )} (Platform fee: 🪙${dispute.platformFee}).`,
                            tone: "emerald",
                          },
                          "Verified winning proof uploaded by Player A"
                        )
                      }
                      className="px-3.5 py-2.5 bg-green-500/15 text-green-400 hover:bg-green-500 hover:text-white border border-green-500/40 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <CheckCircle2 size={15} /> 1. Declare Player A Winner
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openActionModal(
                          {
                            match: dispute,
                            action: "PLAYER_B_WIN",
                            title: "Declare Player B Winner",
                            description: `Credit 🪙${dispute.winnerPrize} prize to ${getUserLabel(
                              dispute.playerB,
                              dispute.playerBName
                            )} (Platform fee: 🪙${dispute.platformFee}).`,
                            tone: "pink",
                          },
                          "Verified winning proof uploaded by Player B"
                        )
                      }
                      className="px-3.5 py-2.5 bg-neon-pink/15 text-neon-pink hover:bg-neon-pink hover:text-white border border-neon-pink/40 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <CheckCircle2 size={15} /> 2. Declare Player B Winner
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openActionModal(
                          {
                            match: dispute,
                            action: "DRAW",
                            title: "Declare Match Draw & Refund Both",
                            description: `Return 🪙${dispute.entryAmount} entry fee to BOTH Player A and Player B.`,
                            tone: "blue",
                          },
                          "Match cancelled/inconclusive — refunding both entries as Draw"
                        )
                      }
                      className="px-3.5 py-2.5 bg-blue-500/15 text-blue-400 hover:bg-blue-500 hover:text-white border border-blue-500/30 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <SplitSquareHorizontal size={15} /> 3. Declare Draw
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openActionModal(
                          {
                            match: dispute,
                            action: "REJECT_BOTH",
                            title: "Reject Both Claims (No Payout)",
                            description:
                              "Closes the match as REJECTED with zero coins credited or refunded (for fraudulent/invalid claims).",
                            tone: "red",
                          },
                          "Invalid or fraudulent screenshots submitted by both claims"
                        )
                      }
                      className="px-3.5 py-2.5 bg-red-500/15 text-red-400 hover:bg-red-500 hover:text-white border border-red-500/30 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Ban size={15} /> 4. Reject Both Claims
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openActionModal(
                          {
                            match: dispute,
                            action: "REQUEST_ADDITIONAL_EVIDENCE",
                            title: "Request Additional Evidence",
                            description:
                              "Reopens evidence submission with an extended deadline and notifies both players to submit clearer screenshots.",
                            tone: "amber",
                          },
                          "Screenshots unclear or missing room code — please re-upload clear full-screen result proof"
                        )
                      }
                      className="px-3.5 py-2.5 bg-amber-500/15 text-amber-300 hover:bg-amber-500 hover:text-black border border-amber-500/30 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <UploadCloud size={15} /> 5. Request Additional Evidence
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        openActionModal(
                          {
                            match: dispute,
                            action: dispute.frozen ? "UNFREEZE_MATCH" : "FREEZE_MATCH",
                            title: dispute.frozen ? "Unfreeze Match" : "Freeze Match",
                            description: dispute.frozen
                              ? "Unlocks the match from investigation hold."
                              : "Puts this match on investigation hold and blocks any automatic settlement until resolved.",
                            tone: "blue",
                          },
                          dispute.frozen
                            ? "Admin investigation completed — unfreezing match"
                            : "Suspicious screenshot metadata / duplicate hash detected — freezing for review"
                        )
                      }
                      className="px-3.5 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-700 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {dispute.frozen ? <Unlock size={15} /> : <Lock size={15} />}
                      {dispute.frozen ? "6. Unfreeze Match" : "6. Freeze Match"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation & Audit Reason Modal */}
      {modalState && (
        <div className="fixed inset-0 bg-black/85 z-50 flex items-center justify-center p-3 sm:p-4 backdrop-blur-sm">
          <div className="bg-[#14141e] border border-gray-700 rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex justify-between items-start gap-2 border-b border-gray-800 pb-3">
              <div>
                <h3 className="text-lg font-bold text-white">{modalState.title}</h3>
                <p className="text-xs font-mono text-neon-cyan mt-0.5">
                  Match #{modalState.match.matchId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalState(null)}
                disabled={submittingAction}
                className="text-gray-400 hover:text-white p-1"
              >
                <XCircle size={20} />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
              {modalState.description}
            </p>

            {modalState.action === "REQUEST_ADDITIONAL_EVIDENCE" && (
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase mb-1">
                  Extension Window (Minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={60}
                  value={extensionMinutes}
                  onChange={(e) => setExtensionMinutes(Math.max(5, Number(e.target.value) || 7))}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-3 py-2 rounded-lg text-sm font-mono"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-400 uppercase mb-1">
                Mandatory Audit Reason *
              </label>
              <textarea
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                rows={3}
                required
                placeholder="Enter exact verification reason recorded in immutable audit logs..."
                className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg text-xs sm:text-sm focus:outline-none focus:border-neon-purple"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setModalState(null)}
                disabled={submittingAction}
                className="flex-1 py-2.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-xl text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDisputeAction}
                disabled={submittingAction || reasonInput.trim().length < 3}
                className="flex-1 py-2.5 bg-neon-purple hover:bg-neon-pink text-white rounded-xl text-xs font-bold disabled:opacity-50"
              >
                {submittingAction ? "Saving..." : "Confirm Decision"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {fullscreenImage && (
        <div
          className="fixed inset-0 bg-black/95 z-50 flex items-center justify-center p-4 cursor-zoom-out animate-in fade-in duration-200"
          onClick={() => setFullscreenImage(null)}
        >
          <button
            type="button"
            onClick={() => setFullscreenImage(null)}
            className="absolute top-6 right-6 text-white hover:text-red-400 bg-gray-900/80 p-2.5 rounded-full backdrop-blur border border-gray-700"
          >
            <XCircle size={28} />
          </button>
          <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center">
            <img
              src={fullscreenImage}
              alt="Full Size Proof"
              className="max-w-full max-h-[85vh] object-contain rounded-lg border border-gray-700 shadow-2xl"
            />
            <p className="text-gray-400 text-xs mt-3">Click anywhere to close fullscreen preview</p>
          </div>
        </div>
      )}
    </div>
  );
}
