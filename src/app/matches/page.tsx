"use client";

import { useAuth } from "@/providers/AuthProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import { useSettings } from "@/providers/SettingsProvider";
import { calculateMatchFee } from "@/lib/utils/fee";
import { sanitizeUserVisibleReportText } from "@/lib/payments/sanitizeTransactionDisplay";
import {
  Swords,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Loader2,
  Copy,
  X,
  Undo2,
  Trophy,
  Check,
  KeyRound,
  Play,
  Edit3,
  User,
  Flame,
} from "lucide-react";
import { useState, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import { db } from "@/lib/firebase/config";
import { collection, limit, onSnapshot, or, orderBy, query, where } from "firebase/firestore";
import toast from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";
import {
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  MATCH_STATUSES,
  OPEN_PUBLIC_GAME_STATUSES,
  PAIRED_PUBLIC_GAME_STATUSES,
  ROOM_CODE_SUBMISSION_WINDOW_MS,
  WAITING_MATCH_STATUSES,
  getGameModeLabel,
  getMatchStatusLabel,
  getRoomCodeDeadlineAt,
  getVerifiedGameMode,
  isPublicGameActiveForUser,
  isRecordAmbiguousGameMode,
  isRecordInGameMode,
  normalizeGameMode,
  validateLudoRoomCode,
} from "@/lib/matches/constants";
import MatchEvidencePanel from "@/components/MatchEvidencePanel";
import OneKillWarningBox from "@/components/OneKillWarningBox";

const ReportWrongModeModal = dynamic(() => import("@/components/ReportWrongModeModal"), {
  ssr: false,
});

const BattlesArenaPanel = dynamic(() => import("@/app/dashboard/components/BattlesArenaPanel"), {
  loading: () => (
    <div className="glass-card border border-white/10 rounded-2xl p-6 flex items-center justify-center">
      <Loader2 className="animate-spin text-neon-pink" size={24} />
    </div>
  ),
});

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function WaitingMatchCountdown({
  match,
  onAutoCancel,
}: {
  match: any;
  onAutoCancel: (matchId: string, reason?: string) => Promise<void>;
}) {
  const [timeLeft, setTimeLeft] = useState<number>(() => {
    const expiresAt = match.expiresAt || (match.createdAt || Date.now()) + 120000;
    return Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  });
  const [isCancelling, setIsCancelling] = useState(false);

  useEffect(() => {
    const expiresAt = match.expiresAt || (match.createdAt || Date.now()) + 120000;

    const initialRemaining = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
    if (initialRemaining <= 0) {
      if (!isCancelling) {
        setIsCancelling(true);
        onAutoCancel(match.id, "TIMEOUT_NO_OPPONENT");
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
          onAutoCancel(match.id, "TIMEOUT_NO_OPPONENT");
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [match.id, match.expiresAt, match.createdAt, onAutoCancel, isCancelling]);

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  const progressPercent = Math.max(0, Math.min(100, (timeLeft / 120) * 100));

  const handleManualCancel = async () => {
    setIsCancelling(true);
    await onAutoCancel(match.id, "USER_CANCELLED");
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
              <span className="text-xs font-bold uppercase tracking-wider text-yellow-400">
                Searching for Opponent
              </span>
              <span className="text-[11px] bg-yellow-500/20 text-yellow-300 font-mono font-bold px-2 py-0.5 rounded border border-yellow-500/30">
                2 Min Timer
              </span>
            </div>
            <p className="text-xs text-gray-400 mt-0.5">
              {match.roomCode ? (
                <>
                  Ludo King room code{" "}
                  <strong className="font-mono text-neon-cyan tracking-wider">{match.roomCode}</strong>{" "}
                  is saved and will be revealed as soon as an opponent joins.
                </>
              ) : (
                "Once an opponent joins, you will create a private room in Ludo King and submit the room code here."
              )}
            </p>
          </div>
        </div>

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

      <div className="w-full bg-gray-800/80 h-1.5 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-yellow-500 via-amber-400 to-yellow-500 transition-all duration-1000 ease-linear rounded-full"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <div className="text-[11px] text-gray-500 flex items-center justify-between">
        <span>
          If no opponent joins in 2 minutes, the match cancels and entry coins return to your wallet automatically.
        </span>
      </div>
    </div>
  );
}

function WaitingRoomCodeCountdown({
  match,
  isCreator,
  onExpire,
}: {
  match: any;
  isCreator: boolean;
  onExpire: (matchId: string, matchGameMode?: string) => Promise<void>;
}) {
  const deadlineAt =
    getRoomCodeDeadlineAt(match) ??
    Number(match.matchReadyAt || match.matchedAt || match.createdAt || Date.now()) +
    ROOM_CODE_SUBMISSION_WINDOW_MS;

  const [timeLeft, setTimeLeft] = useState<number>(() =>
    Math.max(0, Math.floor((deadlineAt - Date.now()) / 1000))
  );
  const [isExpiring, setIsExpiring] = useState(false);
  const triggeredRef = useRef(false);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    triggeredRef.current = false;
  }, [match.id, deadlineAt]);

  useEffect(() => {
    const triggerExpireIfNeeded = (remainingSec: number) => {
      if (remainingSec > 0 || triggeredRef.current) return;
      triggeredRef.current = true;
      setIsExpiring(true);
      Promise.resolve(onExpireRef.current(match.id, match.gameMode)).finally(() => {
        setIsExpiring(false);
      });
    };

    const initialRemaining = Math.max(0, Math.floor((deadlineAt - Date.now()) / 1000));
    setTimeLeft(initialRemaining);
    if (initialRemaining <= 0) {
      triggerExpireIfNeeded(0);
      return;
    }

    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.floor((deadlineAt - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
        triggerExpireIfNeeded(0);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [match.id, match.gameMode, deadlineAt]);

  if (!isCreator) {
    return null;
  }

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  const totalSec = ROOM_CODE_SUBMISSION_WINDOW_MS / 1000;
  const progressPercent = Math.max(0, Math.min(100, (timeLeft / totalSec) * 100));
  const isUrgent = timeLeft <= 60;

  return (
    <div
      className={`rounded-xl border p-3.5 space-y-2.5 ${isUrgent
        ? "bg-red-950/25 border-red-500/45"
        : "bg-amber-950/20 border-amber-500/35"
        }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Clock
            size={18}
            className={`shrink-0 ${isUrgent ? "text-red-400 animate-pulse" : "text-amber-300 animate-pulse"
              }`}
          />
          <span
            className={`text-2xl font-mono font-black tracking-wider ${isUrgent ? "text-red-400" : "text-amber-300"
              }`}
          >
            {isExpiring ? "00:00" : formattedTime}
          </span>
        </div>
      </div>

      <div className="w-full bg-gray-800/80 h-1.5 rounded-full overflow-hidden">
        <div
          className={`h-full transition-all duration-1000 ease-linear rounded-full ${isUrgent
            ? "bg-gradient-to-r from-red-500 via-rose-400 to-red-500"
            : "bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500"
            }`}
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  );
}

export default function MatchesPage() {
  const { user } = useAuth();
  const { gameMode, setGameMode, isOneKillMode } = useGameMode();
  const { platformSettings } = useSettings();
  const [activeTab, setActiveTab] = useState<"ACTIVE" | "HISTORY" | "MY_GAMES" | "RUNNING">("ACTIVE");
  const [matches, setMatches] = useState<any[]>([]);
  const [myGames, setMyGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [roomCodeInputs, setRoomCodeInputs] = useState<Record<string, string>>({});
  const [oneKillRoomWarnings, setOneKillRoomWarnings] = useState<Record<string, boolean>>({});
  const [reportModalMatch, setReportModalMatch] = useState<any | null>(null);
  const [editingRoomMatchId, setEditingRoomMatchId] = useState<string | null>(null);
  const [savingRoomId, setSavingRoomId] = useState<string | null>(null);

  useEffect(() => {
    setOneKillRoomWarnings({});
    setEditingRoomMatchId(null);
  }, [gameMode]);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [startingEvidenceId, setStartingEvidenceId] = useState<string | null>(null);
  const [cancellingListingId, setCancellingListingId] = useState<string | null>(null);
  const [copiedMatchId, setCopiedMatchId] = useState<string | null>(null);

  const [previewImage, setPreviewImage] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !db) return;

    const matchesRef = collection(db, "matches");
    const q = query(
      matchesRef,
      or(where("playerA", "==", user.uid), where("playerB", "==", user.uid))
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const fetched = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        fetched.sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
        setMatches(fetched);
        setLoading(false);
      },
      (error) => {
        console.error("Error fetching matches:", error);
        toast.error("Failed to load matches");
        setLoading(false);
      }
    );

    const qCreator = query(
      collection(db, "publicGames"),
      where("creatorId", "==", user.uid),
      orderBy("createdAt", "desc"),
      limit(50)
    );

    const unsubscribeGames = onSnapshot(qCreator, (snapshot) => {
      const games = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      games.sort((a: any, b: any) => (b.createdAt || 0) - (a.createdAt || 0));
      setMyGames(games);
    });

    return () => {
      unsubscribe();
      unsubscribeGames();
    };
  }, [user]);

  useEffect(() => {
    const handleSwitchToActive = () => {
      setActiveTab("ACTIVE");
    };

    window.addEventListener("kgf:switch_to_active_matches", handleSwitchToActive);
    return () => {
      window.removeEventListener("kgf:switch_to_active_matches", handleSwitchToActive);
    };
  }, []);

  const handleMarkMatchCompleted = async (matchId: string) => {
    try {
      setStartingEvidenceId(matchId);
      const token = await user?.getIdToken();
      const res = await fetch("/api/matches/complete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ matchId, expectedGameMode: gameMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to mark match completed");
      }
      toast.success(
        data.alreadyStarted
          ? "7-minute screenshot submission timer is already running!"
          : "Match Completed! Both players now have 7 minutes to submit screenshots.",
        { duration: 5000 }
      );
    } catch (err: any) {
      toast.error(err.message || "Could not start screenshot submission timer");
    } finally {
      setStartingEvidenceId(null);
    }
  };

  const handleExpireRoomCodeMatch = useCallback(
    async (matchId: string, matchGameMode?: string) => {
      try {
        const token = await user?.getIdToken();
        if (!token) return;
        const verifiedMode = getVerifiedGameMode(matchGameMode);
        const res = await fetch("/api/matches/room-code/expire", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            matchId,
            ...(verifiedMode ? { expectedGameMode: verifiedMode } : {}),
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          if (data?.code === "TIMER_NOT_EXPIRED") return;
          throw new Error(data.error || "Failed to auto-cancel expired match");
        }

        if (data.success && !data.alreadyCancelled) {
          toast.error(
            `Match auto-cancelled (Room code not submitted within 4 mins). 🪙 ${data.refundedAmount || 0} coins refunded.`,
            { duration: 5000 }
          );
          window.dispatchEvent(new Event("wallet-updated"));
        }
      } catch (err) {
        console.warn("Room code timeout expire error:", err);
      }
    },
    [user]
  );

  const handleCancelMatch = async (matchId: string, reason?: string) => {
    try {
      const token = await user?.getIdToken();
      const res = await fetch("/api/matches/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          matchId,
          reason: reason || "TIMEOUT_NO_OPPONENT",
          expectedGameMode: gameMode,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to cancel match");
      }

      if (data.opponentJoined) {
        toast.success(data.message || "Opponent joined! Room code ready.");
      } else if (data.refundedAmount) {
        toast.success(
          `Match cancelled (No opponent joined in 2 mins). 🪙 ${data.refundedAmount} coins refunded!`,
          {
            duration: 5000,
            icon: "🪙",
          }
        );
      } else {
        toast("Match cancelled.");
      }
    } catch (err: any) {
      console.error("Cancel match error:", err);
      toast.error(err.message || "Failed to cancel match");
    }
  };

  const allActiveMatches = matches.filter(
    (m) => !m.settled && !FINALIZED_MATCH_STATUSES.includes(m.status)
  );
  // Only confirmed two-player matches belong in permanent Match History (exclude unmatched timeouts/cancellations)
  const allHistoryMatches = matches.filter(
    (m) =>
      (m.settled || FINALIZED_MATCH_STATUSES.includes(m.status)) &&
      Boolean(m.playerB) &&
      !m.temporaryMatchmakingOnly
  );

  const classicActiveMatches = allActiveMatches.filter((m) =>
    isRecordInGameMode(m, GAME_MODES.CLASSIC)
  );
  const oneKillActiveMatches = allActiveMatches.filter((m) =>
    isRecordInGameMode(m, GAME_MODES.ONE_KILL)
  );
  const classicHistoryMatches = allHistoryMatches.filter((m) =>
    isRecordInGameMode(m, GAME_MODES.CLASSIC)
  );
  const oneKillHistoryMatches = allHistoryMatches.filter((m) =>
    isRecordInGameMode(m, GAME_MODES.ONE_KILL)
  );

  const getListingLinkedMatch = (game: any) =>
    matches.find(
      (m) =>
        m.id === game.matchId ||
        m.matchId === game.matchId ||
        m.publicGameId === game.id ||
        (game.gameId && m.publicGameId === game.gameId)
    );

  const isGameInExactMode = (game: any, targetMode: typeof GAME_MODES.CLASSIC | typeof GAME_MODES.ONE_KILL) => {
    const linked = getListingLinkedMatch(game);
    if (isRecordAmbiguousGameMode(game) && (!linked || isRecordAmbiguousGameMode(linked))) {
      return false;
    }
    return isRecordInGameMode(game, targetMode) || isRecordInGameMode(linked, targetMode);
  };

  const classicMyGames = myGames.filter((g) => isGameInExactMode(g, GAME_MODES.CLASSIC));
  const oneKillMyGames = myGames.filter((g) => isGameInExactMode(g, GAME_MODES.ONE_KILL));

  const activeMatches = isOneKillMode ? oneKillActiveMatches : classicActiveMatches;
  const historyMatches = isOneKillMode ? oneKillHistoryMatches : classicHistoryMatches;
  const modeMyGames = isOneKillMode ? oneKillMyGames : classicMyGames;
  const modeLabelPrefix = isOneKillMode ? "1 Kill" : "Ludo Classic";

  const handleCancelPublicListing = async (gameId: string) => {
    try {
      setCancellingListingId(gameId);
      const token = await user?.getIdToken();
      const res = await fetch("/api/public-games/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ gameId, expectedGameMode: gameMode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to cancel listing");
      toast.success(
        data.refundedAmount
          ? `Listing cancelled & 🪙 ${data.refundedAmount} coins released.`
          : "Listing cancelled."
      );
    } catch (err: any) {
      toast.error(err.message || "Could not cancel listing");
    } finally {
      setCancellingListingId(null);
    }
  };

  const copyRoomCode = async (code: string, matchId: string) => {
    const ok = await copyTextSafe(code);
    if (ok) {
      setCopiedMatchId(matchId);
      toast.success("Room code copied!");
      setTimeout(() => setCopiedMatchId((prev) => (prev === matchId ? null : prev)), 2000);
    } else {
      toast.error("Could not copy automatically. Please copy the code manually.");
    }
  };

  const handleSubmitRoomCode = async (matchId: string, matchGameMode?: string) => {
    const raw = roomCodeInputs[matchId] ?? "";
    const resolvedMatchMode = getVerifiedGameMode(matchGameMode) || gameMode;
    const warningConfirmed = Boolean(oneKillRoomWarnings[matchId]);
    if (!warningConfirmed) {
      toast.error(
        `Please confirm the ${getGameModeLabel(resolvedMatchMode)} room-code warning first.`
      );
      return;
    }

    const check = validateLudoRoomCode(raw);
    if (!check.valid) {
      toast.error(check.error || "Please enter a valid 6 to 8 digit room code.");
      return;
    }

    try {
      setSavingRoomId(matchId);
      const token = await user?.getIdToken();
      const res = await fetch("/api/matches/room-code", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          matchId,
          roomCode: check.code,
          roomCodeWarningConfirmed: warningConfirmed,
          expectedGameMode: resolvedMatchMode,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save room code");
      }

      setEditingRoomMatchId(null);
      setOneKillRoomWarnings((prev) => ({ ...prev, [matchId]: false }));
      toast.success(
        data.action === "UPDATED"
          ? "Room code updated & synced with opponent!"
          : "Room code submitted! Now visible to your opponent."
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to submit room code");
    } finally {
      setSavingRoomId(null);
    }
  };

  const handleUpdateMatchStatus = async (
    matchId: string,
    targetStatus: typeof MATCH_STATUSES.PLAYING | typeof MATCH_STATUSES.RESULT_PENDING
  ) => {
    try {
      setUpdatingStatusId(matchId);
      const token = await user?.getIdToken();
      const res = await fetch("/api/matches/status", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ matchId, status: targetStatus, expectedGameMode: gameMode }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update match status");
      }

      toast.success(
        targetStatus === MATCH_STATUSES.PLAYING
          ? "Match marked as Playing! Good luck in Ludo King."
          : "Match marked as Result Pending. Mark completed to open the 7-min proof timer."
      );
    } catch (err: any) {
      toast.error(err.message || "Failed to update match status");
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const getMatchStatusBadgeStyle = (status?: string) => {
    switch (status) {
      case MATCH_STATUSES.WAITING_FOR_PLAYER:
      case "WAITING":
        return "bg-yellow-500/10 text-yellow-400 border-yellow-500/30";
      case MATCH_STATUSES.MATCH_READY:
      case "MATCHED":
        return "bg-indigo-500/15 text-indigo-300 border-indigo-500/30";
      case MATCH_STATUSES.WAITING_FOR_ROOM_CODE:
        return "bg-amber-500/15 text-amber-300 border-amber-500/30";
      case MATCH_STATUSES.ROOM_CODE_SUBMITTED:
      case "ROOM_READY":
        return "bg-neon-cyan/15 text-neon-cyan border-neon-cyan/30";
      case MATCH_STATUSES.PLAYING:
        return "bg-neon-purple/20 text-neon-purple border-neon-purple/40";
      case MATCH_STATUSES.RESULT_PENDING:
      case MATCH_STATUSES.MATCH_COMPLETED:
        return "bg-orange-500/15 text-orange-400 border-orange-500/30";
      case MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN:
      case MATCH_STATUSES.EVIDENCE_SUBMITTED:
      case MATCH_STATUSES.AWAITING_DEADLINE:
        return "bg-cyan-500/15 text-cyan-300 border-cyan-500/30";
      case MATCH_STATUSES.AUTO_WINNER_PROVISIONAL:
      case MATCH_STATUSES.ADMIN_REVIEW:
        return "bg-purple-500/20 text-purple-300 border-purple-500/30";
      case MATCH_STATUSES.DISPUTED:
      case MATCH_STATUSES.NO_EVIDENCE:
      case MATCH_STATUSES.REJECTED:
        return "bg-red-500/15 text-red-400 border-red-500/30";
      case MATCH_STATUSES.SETTLED:
      case MATCH_STATUSES.COMPLETED:
      case MATCH_STATUSES.ADMIN_RESOLVED:
      case MATCH_STATUSES.WINNER_APPROVED:
      case MATCH_STATUSES.DRAW_APPROVED:
        return "bg-green-500/15 text-green-400 border-green-500/30";
      default:
        return "bg-gray-500/10 text-gray-300 border-gray-700";
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-2">
        <div className="flex items-center gap-3">
          {isOneKillMode ? (
            <Flame className="text-[#B76CFF]" size={32} />
          ) : (
            <Swords className="text-neon-pink" size={32} />
          )}
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold">
              {modeLabelPrefix} – Matches
            </h2>
            <p className="text-xs sm:text-sm text-gray-400">
              {isOneKillMode
                ? "Showing only 1 Kill / 1 Goti Ludo matches, listings, and match history."
                : "Showing only Ludo Classic matches, listings, and match history."}
            </p>
          </div>
        </div>

        {/* Strict Mode Switcher with Separated Counts */}
        <div
          role="group"
          aria-label="Game mode match filter"
          className={`grid grid-cols-2 sm:inline-flex w-full sm:w-auto p-1 rounded-xl border self-start sm:self-auto gap-1 ${isOneKillMode
            ? "bg-[#140E1D] border-[#49305F]"
            : "bg-[#14141e] border-gray-800"
            }`}
        >
          <button
            type="button"
            onClick={() => setGameMode(GAME_MODES.CLASSIC)}
            className={`px-3 sm:px-3.5 py-2.5 sm:py-2 min-h-[44px] rounded-lg text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5 sm:gap-2 ${!isOneKillMode
              ? "bg-neon-cyan text-black shadow-[0_0_14px_rgba(0,245,212,0.3)]"
              : "text-gray-300 hover:text-white"
              }`}
          >
            <span className="truncate">Ludo Classic</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[11px] font-extrabold shrink-0 ${!isOneKillMode ? "bg-black/20 text-black" : "bg-white/10 text-gray-300"
                }`}
            >
              {classicActiveMatches.length + classicHistoryMatches.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setGameMode(GAME_MODES.ONE_KILL)}
            className={`px-3 sm:px-3.5 py-2.5 sm:py-2 min-h-[44px] rounded-lg text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5 sm:gap-2 ${isOneKillMode
              ? "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] text-white shadow-[0_0_16px_rgba(183,108,255,0.35)]"
              : "text-[#E0B3FF] hover:text-white"
              }`}
          >
            <Flame size={14} className="shrink-0" />
            <span className="truncate">1 Kill / 1 Goti</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[11px] font-extrabold shrink-0 ${isOneKillMode ? "bg-black/30 text-white" : "bg-[#191124] text-[#E0B3FF]"
                }`}
            >
              {oneKillActiveMatches.length + oneKillHistoryMatches.length}
            </span>
          </button>
        </div>
      </div>

      <div className="flex gap-2.5 sm:gap-4 border-b border-gray-800 pb-2 mb-6 overflow-x-auto no-scrollbar snap-x">
        <button
          onClick={() => setActiveTab("ACTIVE")}
          className={`font-semibold text-xs sm:text-sm pb-2 px-2.5 min-h-[44px] whitespace-nowrap snap-start transition-all flex items-center gap-2 ${activeTab === "ACTIVE"
            ? (isOneKillMode ? "text-[#B76CFF] border-b-2 border-[#B76CFF]" : "text-neon-pink border-b-2 border-neon-pink")
            : "text-gray-400 hover:text-gray-200"
            }`}
        >
          <span>{modeLabelPrefix} – My Matches</span>
          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-white/10">{activeMatches.length}</span>
        </button>
        <button
          onClick={() => setActiveTab("HISTORY")}
          className={`font-semibold text-xs sm:text-sm pb-2 px-2.5 min-h-[44px] whitespace-nowrap snap-start transition-all flex items-center gap-2 ${activeTab === "HISTORY"
            ? (isOneKillMode ? "text-[#E0B3FF] border-b-2 border-[#B76CFF]" : "text-neon-purple border-b-2 border-neon-purple")
            : "text-gray-400 hover:text-gray-200"
            }`}
        >
          <span>{modeLabelPrefix} – Match History</span>
          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-white/10">{historyMatches.length}</span>
        </button>
        <button
          onClick={() => setActiveTab("MY_GAMES")}
          className={`font-semibold text-xs sm:text-sm pb-2 px-2.5 min-h-[44px] whitespace-nowrap snap-start transition-all flex items-center gap-2 ${activeTab === "MY_GAMES"
            ? (isOneKillMode ? "text-[#D946EF] border-b-2 border-[#D946EF]" : "text-neon-cyan border-b-2 border-neon-cyan")
            : "text-gray-400 hover:text-gray-200"
            }`}
        >
          <span>{modeLabelPrefix} – My Game History</span>
          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-white/10">{modeMyGames.length}</span>
        </button>
        <button
          onClick={() => setActiveTab("RUNNING")}
          className={`font-semibold text-xs sm:text-sm pb-2 px-2.5 min-h-[44px] whitespace-nowrap snap-start transition-all flex items-center gap-2 ${activeTab === "RUNNING"
            ? (isOneKillMode ? "text-[#B76CFF] border-b-2 border-[#B76CFF]" : "text-neon-pink border-b-2 border-neon-pink")
            : "text-gray-400 hover:text-gray-200"
            }`}
        >
          <Flame size={14} className={isOneKillMode ? "text-[#B76CFF]" : "text-neon-pink"} />
          <span>Running Battles</span>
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
            className={`glass-card p-8 text-center border-dashed border-2 ${isOneKillMode ? "bg-[#140E1D] border-[#49305F]" : "border-gray-700/50"}`}
          >
            <p className="text-gray-300 font-semibold">No active {modeLabelPrefix} matches.</p>
            <p className="text-sm text-gray-500 mt-2">Go to the dashboard and select {modeLabelPrefix} to find an opponent.</p>
          </motion.div>
        ) : (
          <div className="space-y-5">
            <h3 className="text-sm font-bold uppercase tracking-wider text-gray-400">
              {modeLabelPrefix} – My Matches
            </h3>
            <AnimatePresence>
              {activeMatches.map((match) => {
                const isCreator = match.playerA === user?.uid;
                const isWaitingForPlayer = WAITING_MATCH_STATUSES.includes(match.status);
                const opponentName = isWaitingForPlayer
                  ? "Waiting for opponent..."
                  : isCreator
                    ? match.playerBName || "Opponent"
                    : match.playerAName || "Match Creator";
                const isRoomPending =
                  !isWaitingForPlayer &&
                  (!match.roomCode ||
                    match.status === MATCH_STATUSES.MATCH_READY ||
                    match.status === MATCH_STATUSES.WAITING_FOR_ROOM_CODE);
                const isEditingRoom =
                  editingRoomMatchId === match.id &&
                  isCreator &&
                  match.status === MATCH_STATUSES.ROOM_CODE_SUBMITTED;
                const currentInputVal =
                  roomCodeInputs[match.id] !== undefined
                    ? roomCodeInputs[match.id]
                    : match.roomCode || "";

                const inEvidenceOrReview = [
                  MATCH_STATUSES.MATCH_COMPLETED,
                  MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
                  MATCH_STATUSES.EVIDENCE_SUBMITTED,
                  MATCH_STATUSES.AWAITING_DEADLINE,
                  MATCH_STATUSES.AUTO_WINNER_PROVISIONAL,
                  MATCH_STATUSES.DISPUTED,
                  MATCH_STATUSES.NO_EVIDENCE,
                  MATCH_STATUSES.ADMIN_REVIEW,
                ].includes(match.status);

                const matchIsOneKill = normalizeGameMode(match.gameMode) === GAME_MODES.ONE_KILL;

                return (
                  <motion.div
                    key={match.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    className={`glass-card p-5 sm:p-6 neon-border relative overflow-hidden space-y-4 ${matchIsOneKill
                      ? "ludo-1kill-theme ludo-one-kill-theme border-[#49305F] bg-[#140E1D]"
                      : "ludo-classic-theme"
                      }`}
                  >
                    {isWaitingForPlayer ? (
                      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-yellow-500/20 via-yellow-500 to-yellow-500/20 animate-pulse" />
                    ) : matchIsOneKill ? (
                      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-[#7E22CE] via-[#B76CFF] to-[#D946EF]" />
                    ) : (
                      <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-neon-purple via-neon-cyan to-neon-pink" />
                    )}

                    {/* Top Match Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/5 pb-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${matchIsOneKill
                              ? "bg-[#191124] border-[#B76CFF]/60 text-[#E0B3FF]"
                              : "bg-neon-cyan/10 border-neon-cyan/30 text-neon-cyan"
                              }`}
                          >
                            {matchIsOneKill && <Flame size={10} className="text-[#B76CFF]" />}
                            {matchIsOneKill ? "1 Kill Ludo" : "Ludo Classic"}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${getMatchStatusBadgeStyle(match.status)}`}
                          >
                            {getMatchStatusLabel(match.status)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                          <span className="text-white font-semibold flex items-center gap-1.5">
                            <User size={15} className="text-neon-pink shrink-0" />
                            vs {opponentName}
                          </span>
                          {!isWaitingForPlayer && (
                            <span className="text-[11px] text-gray-400 bg-white/5 px-2 py-0.5 rounded">
                              {isCreator
                                ? "You are Match Creator (Enter Code)"
                                : "Joined Player (Enter in Ludo King)"}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 bg-black/30 sm:bg-transparent p-3 sm:p-0 rounded-xl border border-white/5 sm:border-0">
                        <div className="text-xs text-gray-400">
                          Match Amount:{" "}
                          <strong className="text-white font-bold text-sm">🪙 {match.entryAmount}</strong>
                        </div>
                        <div className="text-xs text-gray-400">
                          Winner Prize:{" "}
                          <strong className="text-neon-cyan font-bold text-sm">
                            🪙{" "}
                            {match.winnerPrize ??
                              calculateMatchFee(
                                Number(match.entryAmount || 0),
                                2,
                                platformSettings?.feeConfig
                              ).winnerPrize}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* Phase 1: Searching / Waiting for opponent */}
                    {isWaitingForPlayer && (
                      <WaitingMatchCountdown match={match} onAutoCancel={handleCancelMatch} />
                    )}

                    {/* Phase 2: Waiting for Creator to enter Room Code manually */}
                    {isRoomPending && (
                      <div className={`border p-4 sm:p-5 rounded-xl space-y-4 ${matchIsOneKill ? "bg-[#191124] border-[#49305F]" : "bg-[#0a0a0f] border-amber-500/30"}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                            <Clock size={18} className="animate-pulse shrink-0" />
                            <span>Status: Waiting for Room Code</span>
                          </div>
                          <span className="text-[11px] text-gray-400">
                            Match Ready • Ludo King Private Room
                          </span>
                        </div>

                        <WaitingRoomCodeCountdown
                          match={match}
                          isCreator={isCreator}
                          onExpire={handleExpireRoomCodeMatch}
                        />

                        {isCreator ? (
                          <div className="space-y-4">
                            <div className={`border rounded-lg p-3 text-xs text-gray-300 space-y-1 ${matchIsOneKill ? "bg-[#191124] border-[#49305F]" : "bg-white/5 border-white/10"}`}>
                              <p className="font-semibold text-white">How to start this match:</p>
                              <ol className="list-decimal list-inside space-y-0.5 text-gray-300">
                                <li>Open the official <strong>Ludo King</strong> app and create a Private Room.</li>
                                <li>Copy the 6–8 digit room code from Ludo King.</li>
                                <li>Paste or type the room code below to share it with <strong>{opponentName}</strong>.</li>
                              </ol>
                            </div>

                            <OneKillWarningBox
                              gameMode={normalizeGameMode(match.gameMode)}
                              variant="room-code"
                              confirmed={Boolean(oneKillRoomWarnings[match.id])}
                              onChange={(val) =>
                                setOneKillRoomWarnings((prev) => ({ ...prev, [match.id]: val }))
                              }
                              compact
                              disabled={savingRoomId === match.id}
                            />

                            <div className="flex flex-col sm:flex-row gap-3">
                              <div className="relative flex-1">
                                <KeyRound size={16} className={`absolute left-3.5 top-1/2 -translate-y-1/2 ${matchIsOneKill ? "text-[#B76CFF]" : "text-neon-cyan"}`} />
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={8}
                                  value={currentInputVal}
                                  onChange={(e) => {
                                    const clean = e.target.value.replace(/\D/g, "").slice(0, 8);
                                    setRoomCodeInputs((prev) => ({ ...prev, [match.id]: clean }));
                                  }}
                                  placeholder="Enter 6–8 digit Ludo King room code"
                                  disabled={savingRoomId === match.id}
                                  className={`w-full border text-white font-mono text-base font-bold tracking-widest pl-10 pr-4 py-3 rounded-xl focus:outline-none focus:ring-1 ${matchIsOneKill ? "bg-[#140E1D] border-[#49305F] placeholder-[#A7A0B2] focus:border-[#B76CFF] focus:ring-[#B76CFF]" : "bg-[#14141e] border-gray-700 focus:border-neon-cyan focus:ring-neon-cyan"}`}
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => handleSubmitRoomCode(match.id, match.gameMode)}
                                disabled={
                                  savingRoomId === match.id ||
                                  !currentInputVal.trim() ||
                                  !oneKillRoomWarnings[match.id]
                                }
                                className={`px-6 py-3 bg-gradient-to-r text-white font-bold text-sm rounded-xl hover:opacity-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shrink-0 ${matchIsOneKill ? "from-[#7E22CE] to-[#C026D3] shadow-[0_0_16px_rgba(183,108,255,0.32)]" : "from-neon-purple to-neon-pink shadow-[0_0_15px_rgba(236,72,153,0.35)]"}`}
                              >
                                {savingRoomId === match.id ? (
                                  <>
                                    <Loader2 size={16} className="animate-spin" />
                                    Saving...
                                  </>
                                ) : (
                                  <>
                                    <Check size={16} />
                                    Submit Room Code
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="bg-black/40 border border-white/5 rounded-xl p-4 flex items-start gap-3">
                            <Clock size={20} className="text-amber-400 shrink-0 mt-0.5 animate-pulse" />
                            <div className="text-xs sm:text-sm text-gray-300 space-y-1">
                              <p className="font-semibold text-white">
                                Match Ready with {opponentName}!
                              </p>
                              <p className="text-gray-400">
                                Waiting for <strong>{opponentName}</strong> to create a private room in the official Ludo King app and submit the room code. It will appear here automatically.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Phase 3 & 4: Room Code Active vs 15-Minute Evidence Verification */}
                    {!isWaitingForPlayer && !isRoomPending && match.roomCode && (
                      inEvidenceOrReview ? (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-black/40 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs">
                            <span className="text-gray-400">
                              Ludo King Room Code:{" "}
                              <strong className="font-mono text-white tracking-wider">
                                {match.roomCode}
                              </strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => copyRoomCode(match.roomCode, match.id)}
                              className="text-neon-cyan hover:underline flex items-center gap-1 font-bold"
                            >
                              <Copy size={12} /> Copy
                            </button>
                          </div>
                          <MatchEvidencePanel
                            match={match}
                            currentUserId={user?.uid || ""}
                            getToken={() => user?.getIdToken() || Promise.resolve(undefined)}
                            onPreviewImage={setPreviewImage}
                          />
                        </div>
                      ) : (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          className={`border p-4 sm:p-5 rounded-xl space-y-4 ${matchIsOneKill ? "bg-[#191124] border-[#49305F] shadow-[inset_0_0_20px_rgba(183,108,255,0.08)]" : "bg-[#0a0a0f] border-neon-purple/30 shadow-[inset_0_0_20px_rgba(157,78,221,0.1)]"}`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-neon-cyan font-bold text-xs sm:text-sm">
                              <CheckCircle2 size={16} className="text-green-400 shrink-0" />
                              <span>
                                Status:{" "}
                                {match.status === MATCH_STATUSES.PLAYING
                                  ? "Playing in Ludo King"
                                  : match.status === MATCH_STATUSES.RESULT_PENDING
                                    ? "Result Pending"
                                    : "Room Code Submitted"}
                              </span>
                            </div>
                            {match.roomCodeSubmittedAt && (
                              <span className="text-[11px] text-gray-400">
                                Submitted {new Date(match.roomCodeSubmittedAt).toLocaleTimeString()}
                              </span>
                            )}
                          </div>

                          <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 border rounded-xl p-3.5 ${matchIsOneKill ? "bg-[#140E1D] border-[#49305F]" : "bg-black/50 border-neon-purple/30"}`}>
                            <div>
                              <span className="text-gray-400 block text-[11px] uppercase tracking-wider font-semibold mb-1">
                                Ludo King Private Room Code
                              </span>
                              <span className="text-2xl sm:text-3xl font-mono tracking-widest text-white font-black select-all">
                                {match.roomCode}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => copyRoomCode(match.roomCode, match.id)}
                                className={`flex-1 sm:flex-none px-4 py-2.5 border rounded-lg transition-colors flex items-center justify-center gap-1.5 text-xs font-bold ${matchIsOneKill ? "bg-[#191124] hover:border-[#B76CFF] text-[#E0B3FF] border-[#49305F]" : "bg-neon-purple/20 hover:bg-neon-purple/30 text-neon-cyan border-neon-purple/40"}`}
                              >
                                {copiedMatchId === match.id ? (
                                  <>
                                    <Check size={15} className="text-green-400" /> Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy size={15} /> Copy Room Code
                                  </>
                                )}
                              </button>

                              {isCreator && match.status === MATCH_STATUSES.ROOM_CODE_SUBMITTED && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const opening = !isEditingRoom;
                                    setEditingRoomMatchId(opening ? match.id : null);
                                    setRoomCodeInputs((prev) => ({
                                      ...prev,
                                      [match.id]: match.roomCode || "",
                                    }));
                                    if (opening) {
                                      setOneKillRoomWarnings((prev) => ({ ...prev, [match.id]: false }));
                                    }
                                  }}
                                  className={`px-3 py-2.5 border rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${matchIsOneKill
                                    ? "bg-[#191124] hover:border-[#B76CFF] text-[#E0B3FF] border-[#49305F]"
                                    : "bg-white/5 hover:bg-white/10 text-gray-300 border-white/10"
                                    }`}
                                  title="Update room code before gameplay starts"
                                >
                                  <Edit3 size={14} /> {isEditingRoom ? "Cancel" : "Change"}
                                </button>
                              )}
                            </div>
                          </div>

                          {isEditingRoom && (
                            <div className="space-y-3 pt-1">
                              <OneKillWarningBox
                                gameMode={normalizeGameMode(match.gameMode)}
                                variant="room-code"
                                confirmed={Boolean(oneKillRoomWarnings[match.id])}
                                onChange={(val) =>
                                  setOneKillRoomWarnings((prev) => ({ ...prev, [match.id]: val }))
                                }
                                compact
                                disabled={savingRoomId === match.id}
                              />
                              <div className="flex flex-col sm:flex-row gap-2.5">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={8}
                                  value={currentInputVal}
                                  onChange={(e) => {
                                    const clean = e.target.value.replace(/\D/g, "").slice(0, 8);
                                    setRoomCodeInputs((prev) => ({ ...prev, [match.id]: clean }));
                                  }}
                                  placeholder="Enter corrected 6–8 digit code"
                                  disabled={savingRoomId === match.id}
                                  className={`flex-1 border text-white font-mono text-base font-bold tracking-widest px-3.5 py-3 min-h-[46px] rounded-lg focus:outline-none ${matchIsOneKill ? "bg-[#140E1D] border-[#49305F] focus:border-[#B76CFF]" : "bg-[#14141e] border-gray-700 focus:border-neon-cyan"}`}
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSubmitRoomCode(match.id, match.gameMode)}
                                  disabled={
                                    savingRoomId === match.id ||
                                    !oneKillRoomWarnings[match.id]
                                  }
                                  className={`px-4 py-3 min-h-[46px] font-bold text-xs sm:text-sm rounded-lg hover:opacity-90 disabled:opacity-50 ${matchIsOneKill ? "bg-[#B76CFF] text-white shadow-[0_0_12px_rgba(183,108,255,0.35)]" : "bg-neon-cyan text-black"}`}
                                >
                                  {savingRoomId === match.id ? "Updating..." : "Update Code"}
                                </button>
                              </div>
                            </div>
                          )}

                          {match.status === MATCH_STATUSES.RESULT_PENDING && (
                            <div className="bg-orange-500/10 border border-orange-500/30 rounded-lg p-3 text-xs text-orange-300">
                              Match is marked as <strong>Result Pending</strong>. Click &quot;Match Completed&quot; below to start the 7-minute screenshot submission timer.
                            </div>
                          )}

                          <p className="text-xs text-yellow-400/90 flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-yellow-400 animate-ping shrink-0" />
                            Open the official Ludo King app, enter room code <strong className="font-mono">{match.roomCode}</strong>, play the match, then tap &quot;Match Completed&quot; to upload your screenshot.
                          </p>

                          <div className="flex flex-col sm:flex-row gap-3 pt-1">
                            {match.status === MATCH_STATUSES.ROOM_CODE_SUBMITTED && (
                              <button
                                type="button"
                                onClick={() => handleUpdateMatchStatus(match.id, MATCH_STATUSES.PLAYING)}
                                disabled={updatingStatusId === match.id}
                                className={`sm:w-auto px-4 py-3 border rounded-lg font-bold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${matchIsOneKill ? "bg-[#140E1D] hover:border-[#B76CFF] text-[#E0B3FF] border-[#49305F]" : "bg-neon-cyan/15 hover:bg-neon-cyan/25 text-neon-cyan border-neon-cyan/40"}`}
                              >
                                {updatingStatusId === match.id ? (
                                  <Loader2 size={15} className="animate-spin" />
                                ) : (
                                  <Play size={15} />
                                )}
                                Joined Room • Mark Playing
                              </button>
                            )}

                            {match.status === MATCH_STATUSES.PLAYING && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateMatchStatus(match.id, MATCH_STATUSES.RESULT_PENDING)
                                }
                                disabled={updatingStatusId === match.id}
                                className="sm:w-auto px-4 py-3 bg-orange-500/10 hover:bg-orange-500/20 text-orange-300 border border-orange-500/30 rounded-lg font-bold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                              >
                                <Clock size={15} />
                                Mark Result Pending
                              </button>
                            )}

                            <motion.button
                              whileHover={{ scale: 1.01 }}
                              whileTap={{ scale: 0.98 }}
                              onClick={() => handleMarkMatchCompleted(match.id)}
                              disabled={startingEvidenceId === match.id}
                              className={`flex-1 bg-gradient-to-r text-white font-bold py-3 px-4 rounded-lg hover:opacity-95 transition-all text-sm flex items-center justify-center gap-2 disabled:opacity-50 ${matchIsOneKill
                                ? "from-[#7E22CE] to-[#C026D3] shadow-[0_0_16px_rgba(183,108,255,0.34)]"
                                : "from-neon-purple via-pink-600 to-neon-pink shadow-[0_0_15px_rgba(255,0,127,0.35)]"
                                }`}
                            >
                              {startingEvidenceId === match.id ? (
                                <>
                                  <Loader2 size={16} className="animate-spin" />
                                  Starting 7-Min Window...
                                </>
                              ) : (
                                <>
                                  <Trophy size={16} />
                                  Match Completed • Upload Screenshot (7m)
                                </>
                              )}
                            </motion.button>
                          </div>

                          {Boolean(match.playerB) &&
                            Boolean(match.roomCode) &&
                            !isCreator &&
                            match.roomCodeSubmittedBy !== user?.uid && (
                              <button
                                type="button"
                                onClick={() =>
                                  setReportModalMatch({
                                    matchId: match.matchId || match.id,
                                    entryAmount: Number(match.entryAmount || 0),
                                    roomCode: match.roomCode || null,
                                    opponentName,
                                    gameMode: match.gameMode,
                                  })
                                }
                                className={`w-full py-2.5 px-4 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition-colors ${matchIsOneKill
                                  ? "bg-[#191124] hover:border-[#B76CFF] hover:shadow-[0_0_14px_rgba(183,108,255,0.22)] border-[#49305F] text-[#E0B3FF] hover:text-white"
                                  : "bg-amber-950/25 hover:bg-amber-950/40 hover:border-amber-400 border-amber-500/40 text-amber-300 hover:text-white"
                                  }`}
                              >
                                <AlertTriangle size={14} className={matchIsOneKill ? "text-[#B76CFF]" : "text-amber-400"} />
                                REPORT WRONG GAME MODE
                              </button>
                            )}
                        </motion.div>
                      )
                    )}

                    <div className="text-[11px] text-gray-500 flex items-center justify-between pt-1">
                      <span>Created: {new Date(match.createdAt).toLocaleString()}</span>
                      <span>Pool: 🪙 {match.poolAmount}</span>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )
      ) : activeTab === "HISTORY" ? (
        <div className="space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-gray-400">
            {modeLabelPrefix} – Match History
          </h3>
          {loading ? (
            <div className="flex justify-center p-8">
              <Loader2 className="animate-spin text-neon-purple" size={32} />
            </div>
          ) : historyMatches.length === 0 ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className={`glass-card p-8 text-center border-dashed border-2 ${isOneKillMode ? "bg-[#140E1D] border-[#49305F]" : "border-gray-700/50"}`}
            >
              <p className="text-gray-400">No historical {modeLabelPrefix} matches yet.</p>
            </motion.div>
          ) : (
            historyMatches.map((match) => {
              const isCancelled = match.status === MATCH_STATUSES.CANCELLED;
              const isRejected = match.status === MATCH_STATUSES.REJECTED;
              const isAdminResolved = match.status === MATCH_STATUSES.ADMIN_RESOLVED;
              const matchIsOneKill = normalizeGameMode(match.gameMode) === GAME_MODES.ONE_KILL;
              const isDraw =
                match.verifiedWinner === "DRAW" || match.status === MATCH_STATUSES.DRAW_APPROVED;
              const won =
                !isCancelled && !isRejected && !isDraw && match.verifiedWinner === user?.uid;
              const opponentName =
                match.playerA === user?.uid
                  ? match.playerBName || "Opponent"
                  : match.playerAName || "Creator";
              const penaltyAppliedToMe =
                match.oneKillPenaltyApplied === true && match.oneKillPenaltyUserId === user?.uid;

              return (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  key={match.id}
                  className={`glass-card p-5 sm:p-6 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 opacity-90 hover:opacity-100 transition-all cursor-default ${matchIsOneKill ? "ludo-1kill-theme ludo-one-kill-theme bg-[#140E1D] border-[#49305F]" : ""
                    }`}
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-gray-800 flex items-center justify-center shrink-0">
                      {isCancelled || isDraw ? (
                        <Undo2 className="text-amber-400" />
                      ) : isRejected ? (
                        <X className="text-red-500" />
                      ) : won ? (
                        <CheckCircle2 className="text-green-500" />
                      ) : (
                        <AlertTriangle className="text-red-500" />
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                        <span
                          className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${matchIsOneKill
                            ? "bg-[#191124] border-[#B76CFF]/60 text-[#E0B3FF]"
                            : "bg-neon-cyan/10 border-neon-cyan/25 text-neon-cyan"
                            }`}
                        >
                          {matchIsOneKill ? "1 Kill" : "Classic"}
                        </span>
                        <p className="font-bold text-white">
                          {match.playerB ? `vs ${opponentName}` : `🪙 ${match.entryAmount} Match`}
                        </p>
                      </div>
                      <p className="text-sm text-gray-400 mt-0.5">
                        {isCancelled
                          ? `🪙 ${match.entryAmount} Refunded (${(match.cancelledReason || match.cancelReason) === "USER_CANCELLED"
                            ? "Cancelled by you"
                            : (match.cancelledReason || match.cancelReason) === "ROOM_CODE_TIMEOUT"
                              ? "Room code not uploaded in 4 mins — auto-cancelled"
                              : (match.cancelledReason || match.cancelReason) === "ADMIN_FORCE_CANCEL"
                                ? "Cancelled by Admin"
                                : "Cancelled & Refunded"
                          })`
                          : isDraw
                            ? `Draw • 🪙 ${match.entryAmount} Entry Returned`
                            : isRejected
                              ? `Both claims rejected (${sanitizeUserVisibleReportText(match.disputeNotes, "No payout")})`
                              : isAdminResolved && won
                                ? `Admin Resolved (1 Kill Dispute) • Awarded 🪙 ${match.settlement === "REFUNDED"
                                  ? match.entryAmount
                                  : match.winnerPrize ??
                                  calculateMatchFee(
                                    Number(match.entryAmount || 0),
                                    2,
                                    platformSettings?.feeConfig
                                  ).winnerPrize
                                }`
                                : won
                                  ? `Won 🪙 ${match.winnerPrize ??
                                  calculateMatchFee(
                                    Number(match.entryAmount || 0),
                                    2,
                                    platformSettings?.feeConfig
                                  ).winnerPrize
                                  }`
                                  : penaltyAppliedToMe
                                    ? `Forfeited 🪙 ${match.entryAmount} + ₹${match.oneKillPenaltyAmount || 0} Wrong Mode Penalty`
                                    : `Lost 🪙 ${match.entryAmount}`}
                        {match.roomCode ? ` • Room: ${match.roomCode}` : ""}
                      </p>
                      {match.decisionReason && (
                        <p className="text-[11px] font-mono text-gray-500 mt-0.5">
                          Decision: {match.decisionReason}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="text-left sm:text-right flex sm:flex-col items-center sm:items-end justify-between gap-2">
                    <p
                      className={`font-bold ${isCancelled || isDraw
                        ? "text-amber-400"
                        : won
                          ? "text-green-400"
                          : "text-red-400"
                        }`}
                    >
                      {isCancelled
                        ? "REFUNDED"
                        : isDraw
                          ? "DRAW"
                          : isRejected
                            ? "REJECTED"
                            : isAdminResolved
                              ? won
                                ? "WON (ADMIN RESOLVED)"
                                : "FORFEITED (PENALIZED)"
                              : won
                                ? "WON"
                                : "LOST"}
                    </p>
                    <p className="text-xs text-gray-500">
                      {new Date(match.settledAt || match.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </motion.div>
              );
            })
          )}
        </div>
      ) : activeTab === "RUNNING" ? (
        <BattlesArenaPanel gameMode={gameMode} />
      ) : (
        <div className="space-y-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-gray-400">
            {modeLabelPrefix} – My Game History
          </h3>
          {loading ? (
            <div className="flex justify-center p-8">
              <Loader2 className="animate-spin text-neon-cyan" size={32} />
            </div>
          ) : modeMyGames.length === 0 ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className={`glass-card p-8 text-center border-dashed border-2 ${isOneKillMode ? "bg-[#140E1D] border-[#49305F]" : "border-gray-700/50"}`}
            >
              <p className="text-gray-400">No {modeLabelPrefix} listings or game history right now.</p>
            </motion.div>
          ) : (
            modeMyGames.map((game) => {
              const linkedMatch = getListingLinkedMatch(game);
              const isOpenListing =
                OPEN_PUBLIC_GAME_STATUSES.includes(game.status) &&
                !game.joinedBy &&
                (!game.expiresAt || Number(game.expiresAt) > Date.now());
              const isPairedStatus = PAIRED_PUBLIC_GAME_STATUSES.includes(game.status);
              const isExpiredWaiting =
                OPEN_PUBLIC_GAME_STATUSES.includes(game.status) &&
                game.expiresAt &&
                Number(game.expiresAt) <= Date.now();
              const effectiveStatus = linkedMatch
                ? linkedMatch.status
                : isExpiredWaiting
                  ? "EXPIRED"
                  : isPairedStatus
                    ? MATCH_STATUSES.COMPLETED
                    : game.status;
              const canEnterActiveRoom =
                isPairedStatus &&
                Boolean(linkedMatch) &&
                isPublicGameActiveForUser(game, linkedMatch, Date.now(), user?.uid);
              const isTempUnmatched =
                effectiveStatus === MATCH_STATUSES.CANCELLED ||
                effectiveStatus === "EXPIRED" ||
                effectiveStatus === "CLEANUP_PENDING";
              const statusToneClass = isOpenListing
                ? "text-green-400"
                : canEnterActiveRoom
                  ? "text-neon-cyan"
                  : effectiveStatus === MATCH_STATUSES.SETTLED ||
                    effectiveStatus === MATCH_STATUSES.COMPLETED ||
                    effectiveStatus === MATCH_STATUSES.WINNER_APPROVED
                    ? "text-green-400"
                    : isTempUnmatched || effectiveStatus === MATCH_STATUSES.REJECTED
                      ? "text-gray-400"
                      : "text-amber-400";

              return (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  key={game.id}
                  className="glass-card p-5 sm:p-6 flex flex-col sm:flex-row sm:justify-between sm:items-center transition-all cursor-default gap-4"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full border ${normalizeGameMode(game.gameMode) === GAME_MODES.ONE_KILL
                            ? "bg-[#191124] border-[#B76CFF]/60 text-[#E0B3FF]"
                            : "bg-neon-cyan/10 border-neon-cyan/25 text-neon-cyan"
                            }`}
                        >
                          {normalizeGameMode(game.gameMode) === GAME_MODES.ONE_KILL ? "1 Kill" : "Classic"}
                        </span>
                        <p className="font-bold text-white">Entry: 🪙 {game.entryFee}</p>
                      </div>
                      <p className="text-sm text-gray-400">
                        {game.joinedByName
                          ? `vs ${game.joinedByName}`
                          : isTempUnmatched
                            ? game.cancelledReason === "ENTERED_OTHER_MATCH"
                              ? "Auto-cancelled upon entering a match — coins released (Not in Match History)"
                              : "Temporary listing — coins released (Not in Match History)"
                            : `Status: ${getMatchStatusLabel(effectiveStatus)}`}
                      </p>
                    </div>
                  </div>
                  <div className="text-left sm:text-right flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                    {isOpenListing && (
                      <button
                        type="button"
                        onClick={() => handleCancelPublicListing(game.id)}
                        disabled={cancellingListingId === game.id}
                        className="px-3.5 py-2 bg-red-500/10 hover:bg-red-500 text-red-400 hover:text-white border border-red-500/30 rounded-lg text-xs font-bold transition-all flex items-center gap-1 disabled:opacity-50"
                      >
                        {cancellingListingId === game.id ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <X size={12} />
                        )}
                        Cancel Listing
                      </button>
                    )}
                    {canEnterActiveRoom && (
                      <button
                        type="button"
                        onClick={() => setActiveTab("ACTIVE")}
                        className="px-3 py-1.5 bg-gradient-to-r from-neon-purple to-neon-pink text-white rounded-lg text-xs font-bold hover:opacity-90 transition-all flex items-center gap-1 shadow-[0_0_10px_rgba(255,0,127,0.4)]"
                      >
                        <Swords size={12} /> Enter Room
                      </button>
                    )}
                    <div>
                      <p className={`font-bold text-xs sm:text-sm ${statusToneClass}`}>
                        {getMatchStatusLabel(effectiveStatus).toUpperCase()}
                      </p>
                      <p className="text-xs text-gray-500 mt-1">
                        {new Date(game.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                </motion.div>
              );
            })
          )}
        </div>
      )}

      {/* Direct 1 Kill Report Wrong Game Mode Modal (during active room play) */}
      {reportModalMatch && (
        <ReportWrongModeModal
          open={Boolean(reportModalMatch)}
          onClose={() => setReportModalMatch(null)}
          match={reportModalMatch}
        />
      )}

      {/* FULLSCREEN IMAGE PREVIEW MODAL */}
      <AnimatePresence>
        {previewImage && (
          <div
            onClick={() => setPreviewImage(null)}
            className="fixed inset-0 bg-black/90 z-[60] flex items-center justify-center p-4 backdrop-blur-sm cursor-zoom-out"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-4xl max-h-[88dvh] flex flex-col items-center"
            >
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                aria-label="Close image preview"
                className="absolute top-3 right-3 z-10 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-black/75 border border-white/25 text-white hover:text-gray-200 p-2 shadow-lg"
              >
                <X size={22} />
              </button>
              <img
                src={previewImage}
                alt="Enlarged Proof Screenshot"
                className="max-w-full max-h-[85dvh] object-contain rounded-xl border border-gray-700 shadow-2xl"
              />
            </div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
