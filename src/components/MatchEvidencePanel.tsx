"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  FileWarning,
  Flame,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  UploadCloud,
} from "lucide-react";
import toast from "react-hot-toast";
import {
  EVIDENCE_WINDOW_MS,
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  MATCH_STATUSES,
  getVerifiedGameMode,
  isRecordInGameMode,
} from "@/lib/matches/constants";
import ReportWrongModeModal from "./ReportWrongModeModal";
import { sanitizeUserVisibleReportText } from "@/lib/payments/sanitizeTransactionDisplay";

interface MatchEvidencePanelProps {
  match: any;
  currentUserId: string;
  getToken: () => Promise<string | undefined>;
  onPreviewImage: (url: string) => void;
}

export default function MatchEvidencePanel({
  match,
  currentUserId,
  getToken,
  onPreviewImage,
}: MatchEvidencePanelProps) {
  const isCreator = match.playerA === currentUserId;
  const myRole = isCreator ? "playerA" : "playerB";
  const otherRole = isCreator ? "playerB" : "playerA";
  const verifiedGameMode = getVerifiedGameMode(match.gameMode);
  const isOneKill = isRecordInGameMode(match, GAME_MODES.ONE_KILL);
  const opponentName = isCreator
    ? match.playerBName || "Opponent"
    : match.playerAName || "Match Creator";
  const isRoomCodeSubmitter =
    Boolean(match.roomCodeSubmittedBy) && match.roomCodeSubmittedBy === currentUserId;
  const expectedReportId = `RPT_${match.matchId || match.id}_${currentUserId}`;
  const alreadyReportedWrongMode =
    match.wrongModeReportedBy === currentUserId ||
    (Array.isArray(match.wrongModeReportIds) &&
      match.wrongModeReportIds.includes(expectedReportId));
  const canReportWrongMode =
    !isCreator &&
    !isRoomCodeSubmitter &&
    (verifiedGameMode === GAME_MODES.ONE_KILL || verifiedGameMode === GAME_MODES.CLASSIC) &&
    !FINALIZED_MATCH_STATUSES.includes(match.status) &&
    !match.settled &&
    Boolean(match.playerB) &&
    Boolean(match.roomCode) &&
    match.wrongModeDisputeOutcome !== "VERIFIED";

  const myEvidence = match.evidence?.[myRole] || null;
  const opponentEvidence = match.evidence?.[otherRole] || null;
  const hasUploaded = Boolean(myEvidence?.screenshotUrl);
  const opponentUploaded = Boolean(opponentEvidence?.screenshotUrl);

  const correctionAllowed =
    match.additionalEvidenceRequested === true &&
    (!Array.isArray(match.correctionAllowedFor) ||
      match.correctionAllowedFor.includes(currentUserId));

  const canUpload =
    match.frozen !== true &&
    (!hasUploaded || correctionAllowed) &&
    ([
      MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
      MATCH_STATUSES.EVIDENCE_SUBMITTED,
      MATCH_STATUSES.AWAITING_DEADLINE,
      MATCH_STATUSES.MATCH_COMPLETED,
    ].includes(match.status) ||
      correctionAllowed);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [claimedOutcome, setClaimedOutcome] = useState<"WON" | "LOST">("WON");
  const [correctionReason, setCorrectionReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [showWrongModeModal, setShowWrongModeModal] = useState(false);

  const [remainingSeconds, setRemainingSeconds] = useState<number>(() => {
    const dl = Number(match.evidenceDeadlineAt || 0);
    return dl ? Math.max(0, Math.ceil((dl - Date.now()) / 1000)) : 0;
  });

  const finalizeTriggeredRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    finalizeTriggeredRef.current = false;
  }, [match.id, match.evidenceDeadlineAt, match.status]);

  useEffect(() => {
    const deadlineAt = Number(match.evidenceDeadlineAt || 0);
    const shouldWatchTimer =
      deadlineAt > 0 &&
      !match.decisionFinalized &&
      !match.settled &&
      [
        MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
        MATCH_STATUSES.EVIDENCE_SUBMITTED,
        MATCH_STATUSES.AWAITING_DEADLINE,
        MATCH_STATUSES.MATCH_COMPLETED,
      ].includes(match.status);

    if (!shouldWatchTimer) {
      setRemainingSeconds(0);
      return;
    }

    const triggerServerFinalize = async () => {
      if (finalizeTriggeredRef.current) return;
      finalizeTriggeredRef.current = true;
      try {
        setFinalizing(true);
        const token = await getToken();
        if (!token) return;
        await fetch("/api/matches/evidence/finalize", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            matchId: match.id,
            ...(verifiedGameMode ? { expectedGameMode: verifiedGameMode } : {}),
          }),
        });
      } catch {
        finalizeTriggeredRef.current = false;
      } finally {
        setFinalizing(false);
      }
    };

    const tick = () => {
      const rem = Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000));
      setRemainingSeconds(rem);
      if (rem <= 0) {
        triggerServerFinalize();
      }
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [match.id, match.evidenceDeadlineAt, match.status, match.decisionFinalized, match.settled, getToken]);

  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const formattedTimer = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  const totalWindowSecs = Math.max(
    60,
    Math.round(Number(match.evidenceWindowMs || EVIDENCE_WINDOW_MS) / 1000)
  );
  const progressPct = Math.max(
    0,
    Math.min(100, (remainingSeconds / totalWindowSecs) * 100)
  );

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select a PNG, JPG, or WEBP screenshot image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image exceeds 5MB limit. Please choose a compressed screenshot.");
      return;
    }
    setSelectedFile(file);
    setLocalPreview(URL.createObjectURL(file));
  };

  const handleSubmitEvidence = async () => {
    if (!selectedFile) {
      toast.error("Please select your Ludo King result screenshot first.");
      return;
    }
    try {
      setSubmitting(true);
      const token = await getToken();
      if (!token) throw new Error("Authentication required");

      const formData = new FormData();
      formData.append("matchId", match.id);
      if (verifiedGameMode) {
        formData.append("expectedGameMode", verifiedGameMode);
      }
      formData.append("claimedOutcome", claimedOutcome);
      formData.append("file", selectedFile);
      if (correctionReason.trim()) {
        formData.append("correctionReason", correctionReason.trim());
      }

      const toastId = toast.loading("Validating image, analyzing proof & uploading to Cloudinary...");
      const res = await fetch("/api/matches/evidence", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to upload screenshot evidence");
      }

      setSelectedFile(null);
      setLocalPreview(null);
      setCorrectionReason("");

      if (data.bothSubmitted) {
        toast("Both players uploaded screenshots. Match moved to Disputed Admin Review.", {
          id: toastId,
          icon: "⚖️",
          duration: 6000,
        });
      } else {
        toast.success("Screenshot evidence submitted & locked! Waiting for opponent / 7-min timer.", {
          id: toastId,
          duration: 5000,
        });
      }
    } catch (err: any) {
      toast.error(err.message || "Evidence upload failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`p-4 sm:p-5 rounded-xl space-y-4 border transition-colors ${isOneKill
        ? "ludo-1kill-theme ludo-one-kill-theme bg-[#140E1D] border-[#49305F] shadow-[inset_0_0_24px_rgba(183,108,255,0.08)]"
        : "bg-[#0a0a0f] border-neon-purple/40"
        }`}
    >
      {/* Header & Synchronized 7-Min Countdown */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider ${isOneKill ? "text-[#E0B3FF]" : "text-neon-cyan"
                }`}
            >
              {isOneKill ? (
                <Flame size={15} className="text-[#B76CFF]" />
              ) : (
                <Clock size={15} className={remainingSeconds > 0 ? "animate-pulse" : ""} />
              )}
              {isOneKill ? "1 Kill Verification • 7-Min Evidence" : "Match Completed • 7-Min Verification"}
            </span>
            {match.frozen && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30">
                FROZEN BY ADMIN
              </span>
            )}
          </div>
          <p className="text-xs text-gray-400">
            Deadline synchronized server-side:{" "}
            {match.evidenceDeadlineAt
              ? new Date(match.evidenceDeadlineAt).toLocaleTimeString()
              : "Active"}
          </p>
        </div>

        {!match.decisionFinalized && Number(match.evidenceDeadlineAt || 0) > 0 && (
          <div className={`flex items-center gap-3 px-3.5 py-2 rounded-xl self-start sm:self-auto border ${isOneKill ? "bg-[#191124] border-[#49305F]" : "bg-black/50 border-gray-800"}`}>
            <div>
              <p className="text-[10px] uppercase text-gray-400 font-bold tracking-wider">
                Time Remaining
              </p>
              <p
                className={`text-2xl font-mono font-black tracking-wider ${remainingSeconds <= 120 ? "text-red-400 animate-pulse" : "text-neon-cyan"
                  }`}
              >
                {finalizing ? "00:00" : formattedTimer}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Synchronized Countdown Progress Bar */}
      {!match.decisionFinalized && Number(match.evidenceDeadlineAt || 0) > 0 && (
        <div className="w-full bg-gray-800/80 h-1.5 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-1000 ease-linear rounded-full ${remainingSeconds <= 120
              ? "bg-gradient-to-r from-red-500 to-orange-400"
              : "bg-gradient-to-r from-neon-purple via-neon-cyan to-neon-pink"
              }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Frozen / Admin Requested Additional Evidence Alerts */}
      {match.frozen && (
        <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-3 text-xs text-blue-300 flex items-start gap-2">
          <Lock size={16} className="shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Match Frozen for Investigation</p>
            <p className="text-blue-200/80 mt-0.5">{match.frozenReason || "Locked by administrator."}</p>
          </div>
        </div>
      )}

      {correctionAllowed && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3 text-xs text-amber-200 flex items-start gap-2">
          <FileWarning size={16} className="shrink-0 mt-0.5 text-amber-400" />
          <div>
            <p className="font-bold text-amber-300">Admin Requested Additional Evidence</p>
            <p className="mt-0.5">{match.additionalEvidenceReason || "Please upload clearer screenshot evidence before the extended deadline."}</p>
          </div>
        </div>
      )}

      {/* Two-Player Evidence Sync Status Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className={`p-3 rounded-xl border ${hasUploaded ? "bg-green-500/10 border-green-500/30" : isOneKill ? "bg-[#191124] border-[#49305F]" : "bg-black/40 border-gray-800"}`}>
          <p className="text-gray-400 font-semibold uppercase text-[10px]">Your Evidence ({isCreator ? "Player A" : "Player B"})</p>
          <p className={`font-bold mt-1 flex items-center gap-1.5 ${hasUploaded ? "text-green-400" : "text-yellow-400"}`}>
            {hasUploaded ? <CheckCircle2 size={14} /> : <Clock size={14} />}
            {hasUploaded ? `Uploaded (${myEvidence?.claimedOutcome || "WON"})` : "Not uploaded yet"}
          </p>
          {myEvidence?.submittedAt && (
            <p className="text-[11px] text-gray-500 mt-1">
              {new Date(myEvidence.submittedAt).toLocaleString()}
            </p>
          )}
        </div>

        <div className={`p-3 rounded-xl border ${opponentUploaded ? "bg-cyan-500/10 border-cyan-500/30" : isOneKill ? "bg-[#191124] border-[#49305F]" : "bg-black/40 border-gray-800"}`}>
          <p className="text-gray-400 font-semibold uppercase text-[10px]">Opponent Evidence ({isCreator ? "Player B" : "Player A"})</p>
          <p className={`font-bold mt-1 flex items-center gap-1.5 ${opponentUploaded ? "text-neon-cyan" : "text-gray-400"}`}>
            {opponentUploaded ? <CheckCircle2 size={14} /> : <Clock size={14} />}
            {opponentUploaded ? `Uploaded (${opponentEvidence?.claimedOutcome || "CLAIMED"})` : "Waiting for opponent"}
          </p>
          {opponentEvidence?.submittedAt && (
            <p className="text-[11px] text-gray-500 mt-1">
              {new Date(opponentEvidence.submittedAt).toLocaleString()}
            </p>
          )}
        </div>
      </div>

      {/* Status-Specific Outcome Banners */}
      {match.status === MATCH_STATUSES.DISPUTED && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-xs sm:text-sm text-red-200 flex items-start gap-3">
          <ShieldAlert size={20} className="text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-red-300">Match Disputed — Admin Reviewing Both Screenshots</p>
            <p className="text-gray-300 text-xs leading-relaxed">
              {sanitizeUserVisibleReportText(
                match.disputeNotes,
                "Both players uploaded evidence. Prize coins are safely locked until an administrator reviews both screenshots."
              )}
            </p>
          </div>
        </div>
      )}

      {(match.status === MATCH_STATUSES.ADMIN_REVIEW || match.status === MATCH_STATUSES.AUTO_WINNER_PROVISIONAL) && (
        <div className="bg-purple-500/10 border border-purple-500/30 rounded-xl p-4 text-xs sm:text-sm text-purple-200 flex items-start gap-3">
          <ShieldCheck size={20} className="text-neon-purple shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-white">Provisional Winner Selected — Pending Admin Approval</p>
            <p className="text-gray-300 text-xs leading-relaxed">
              Reason: <span className="font-mono text-neon-cyan">{match.decisionReason}</span>. Provisional Winner:{" "}
              <strong>{match.provisionalWinner === currentUserId ? "You" : "Opponent"}</strong>. Wallet settlement is held for safety review.
            </p>
          </div>
        </div>
      )}

      {match.status === MATCH_STATUSES.NO_EVIDENCE && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 text-xs sm:text-sm text-amber-200 flex items-start gap-3">
          <AlertTriangle size={20} className="text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-amber-300">7-Min Deadline Expired (No Evidence Submitted)</p>
            <p className="text-gray-300 text-xs">
              Neither player submitted a screenshot in 7 minutes. No coins were released and the match is queued for Admin Review.
            </p>
          </div>
        </div>
      )}

      {/* Existing Uploaded Screenshot Preview (Locked unless Admin Requested Additional Proof) */}
      {hasUploaded && myEvidence?.screenshotUrl && (
        <div className={`rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border ${isOneKill ? "bg-[#191124] border-[#49305F]" : "bg-black/40 border-gray-800"}`}>
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={myEvidence.screenshotUrl}
              alt="Submitted Proof"
              onClick={() => onPreviewImage(myEvidence.screenshotUrl)}
              className="w-16 h-16 object-cover rounded-lg border border-gray-700 cursor-pointer shrink-0"
            />
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-bold text-green-400 flex items-center gap-1">
                <Lock size={12} /> Evidence Submitted & Locked
              </p>
              <p className="text-[11px] font-mono text-gray-500 truncate">
                SHA-256: {String(myEvidence.fileHash || "").slice(0, 18)}...
              </p>
              <p className="text-[11px] text-gray-400">
                Room Code: <span className="font-mono text-white">{match.roomCode}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onPreviewImage(myEvidence.screenshotUrl)}
            className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition-colors ${isOneKill ? "bg-[#140E1D] border border-[#49305F] hover:border-[#B76CFF] text-[#E0B3FF]" : "bg-white/5 hover:bg-white/10 text-neon-cyan"}`}
          >
            <Eye size={14} /> View Full
          </button>
        </div>
      )}

      {/* Upload Form (Only when participant can upload or correction unlocked by admin) */}
      {canUpload && (
        <div className="space-y-3 pt-1">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setClaimedOutcome("WON")}
              className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${claimedOutcome === "WON"
                ? "bg-green-500/20 border-green-500 text-green-400"
                : "bg-[#14141e] border-gray-800 text-gray-400 hover:text-white"
                }`}
            >
              <Trophy size={14} /> I Won Match
            </button>
            <button
              type="button"
              onClick={() => setClaimedOutcome("LOST")}
              className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${claimedOutcome === "LOST"
                ? "bg-red-500/20 border-red-500 text-red-400"
                : "bg-[#14141e] border-gray-800 text-gray-400 hover:text-white"
                }`}
            >
              <AlertTriangle size={14} /> I Lost Match
            </button>
          </div>

          {correctionAllowed && (
            <input
              type="text"
              value={correctionReason}
              onChange={(e) => setCorrectionReason(e.target.value)}
              placeholder="Note / explanation for additional screenshot..."
              className={`w-full border rounded-lg px-3 py-2 text-xs text-white focus:outline-none ${isOneKill ? "bg-[#191124] border-[#49305F] placeholder-[#A7A0B2] focus:border-[#B76CFF]" : "bg-[#14141e] border-gray-800 focus:border-neon-purple"}`}
            />
          )}

          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            ref={fileInputRef}
            onChange={handleFileSelect}
            className="hidden"
          />

          {localPreview ? (
            <div className={`border rounded-xl p-3 space-y-3 ${isOneKill ? "bg-[#191124] border-[#49305F]" : "bg-[#14141e] border-neon-purple/40"}`}>
              <img
                src={localPreview}
                alt="Selected Screenshot"
                className="w-full max-h-56 object-contain rounded-lg bg-black/50"
              />
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setLocalPreview(null);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                  disabled={submitting}
                  className={`px-4 py-2.5 rounded-lg text-xs font-bold transition-colors ${isOneKill ? "bg-[#000000] border border-[#49305F] hover:border-[#B76CFF] text-[#A7A0B2] hover:text-white" : "bg-gray-800 hover:bg-gray-700 text-gray-200"}`}
                >
                  Choose Another
                </button>
                <button
                  type="button"
                  onClick={handleSubmitEvidence}
                  disabled={submitting}
                  className={`flex-1 px-4 py-2.5 bg-gradient-to-r text-white font-bold text-xs sm:text-sm rounded-lg hover:opacity-95 disabled:opacity-50 flex items-center justify-center gap-2 ${isOneKill ? "from-[#7E22CE] to-[#C026D3] shadow-[0_0_16px_rgba(183,108,255,0.28)]" : "from-neon-purple via-pink-600 to-neon-pink"}`}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Uploading &amp; Verifying...
                    </>
                  ) : (
                    <>
                      <Check size={16} />
                      Submit &amp; Lock Evidence
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`w-full border-2 border-dashed rounded-xl p-5 text-center transition-all group ${isOneKill ? "border-[#49305F] hover:border-[#B76CFF] bg-[#191124]" : "border-neon-purple/40 hover:border-neon-purple bg-[#12121f]/60 hover:bg-[#12121f]"}`}
            >
              <UploadCloud size={26} className="mx-auto text-neon-purple mb-2 group-hover:scale-110 transition-transform" />
              <p className="text-xs sm:text-sm font-bold text-white">
                {correctionAllowed
                  ? "Tap to Upload Additional / Corrected Screenshot"
                  : "Tap to Upload Ludo King Match Result Screenshot"}
              </p>
              <p className="text-[11px] text-gray-400 mt-1">
                PNG, JPG, or WEBP up to 5MB • Stored securely with SHA-256 hash
              </p>
            </button>
          )}
        </div>
      )}

      {/* Wrong Game Mode Reporting near Screenshot Upload (Ludo Classic & 1 Kill Ludo) */}
      {(canReportWrongMode || alreadyReportedWrongMode) && (
        <div className={`pt-2 border-t space-y-2 ${isOneKill ? "border-[#49305F]" : "border-white/10"}`}>
          {canReportWrongMode && !alreadyReportedWrongMode && (
            <button
              type="button"
              onClick={() => setShowWrongModeModal(true)}
              className={`w-full py-2.5 px-4 rounded-xl border text-white text-xs sm:text-sm font-extrabold tracking-wide flex items-center justify-center gap-2 transition-all ${
                isOneKill
                  ? "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] hover:brightness-110 border-[#B76CFF]/60 shadow-[0_0_16px_rgba(183,108,255,0.28)]"
                  : "bg-gradient-to-r from-amber-600/90 to-rose-600/90 hover:brightness-110 border-amber-400/50 shadow-[0_0_14px_rgba(245,158,11,0.22)]"
              }`}
            >
              <AlertTriangle size={16} className={isOneKill ? "text-[#E0B3FF] shrink-0" : "text-amber-200 shrink-0"} />
              REPORT WRONG GAME MODE
            </button>
          )}
          {alreadyReportedWrongMode && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
                isOneKill
                  ? "bg-[#191124] border-[#49305F] text-[#E0B3FF]"
                  : "bg-amber-950/30 border-amber-500/40 text-amber-200"
              }`}
            >
              <span className="font-semibold">
                Wrong Game Mode Report Submitted ({match.wrongModeDisputeOutcome || "Pending Admin Review"})
              </span>
              {match.additionalEvidenceRequested === true &&
                match.wrongModeDisputeOutcome === "INSUFFICIENT_EVIDENCE" && (
                  <button
                    type="button"
                    onClick={() => setShowWrongModeModal(true)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold hover:text-white shrink-0 ${
                      isOneKill
                        ? "bg-[#140E1D] hover:border-[#B76CFF] border-[#49305F] text-[#E0B3FF]"
                        : "bg-[#14141e] hover:border-neon-cyan border-gray-700 text-amber-200"
                    }`}
                  >
                    Upload Clearer Proof
                  </button>
                )}
            </div>
          )}
        </div>
      )}

      <ReportWrongModeModal
        open={showWrongModeModal}
        onClose={() => setShowWrongModeModal(false)}
        match={{
          matchId: match.matchId || match.id,
          entryAmount: Number(match.entryAmount || 0),
          roomCode: match.roomCode || null,
          opponentName,
          gameMode: match.gameMode,
        }}
      />
    </div>
  );
}
