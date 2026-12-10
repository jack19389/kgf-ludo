"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Loader2, Trophy, Users, X, KeyRound, Flame } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";
import { useSettings } from "@/providers/SettingsProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import { calculateMatchFee } from "@/lib/utils/fee";
import {
  GAME_MODES,
  GameMode,
  normalizeGameMode,
  validateLudoRoomCode,
} from "@/lib/matches/constants";
import LudoRoomCodeInput from "./LudoRoomCodeInput";
import OneKillWarningBox from "@/components/OneKillWarningBox";

interface QuickPlaySectionProps {
  matchPrices: any[];
  gameMode?: GameMode;
}

export default function QuickPlaySection({ matchPrices, gameMode: propGameMode }: QuickPlaySectionProps) {
  const { user, profile } = useAuth();
  const { platformSettings } = useSettings();
  const { gameMode: contextGameMode } = useGameMode();
  const activeMode = normalizeGameMode(propGameMode ?? contextGameMode);
  const isOneKill = activeMode === GAME_MODES.ONE_KILL;

  const router = useRouter();
  const [isJoining, setIsJoining] = useState<number | null>(null);
  const [pendingEntryFee, setPendingEntryFee] = useState<number | null>(null);
  const [codeWarningConfirmed, setCodeWarningConfirmed] = useState(false);
  const [quickRoomCode, setQuickRoomCode] = useState("");
  const [quickRoomCodeError, setQuickRoomCodeError] = useState<string | null>(null);
  const [isSubmittingCode, setIsSubmittingCode] = useState(false);

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const quickRoomInputRef = useRef<HTMLInputElement>(null);
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    setCodeWarningConfirmed(false);
    setPendingEntryFee(null);
    setQuickRoomCode("");
    setQuickRoomCodeError(null);
  }, [activeMode]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (pendingEntryFee !== null) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
      dialog.returnValue = "";
    }
  }, [pendingEntryFee]);

  const closeRoomCodeDialog = () => {
    if (isSubmittingCode) return;
    setPendingEntryFee(null);
    setQuickRoomCode("");
    setQuickRoomCodeError(null);
    setCodeWarningConfirmed(false);
  };

  const handleQuickPlayTap = (entryFee: number) => {
    if (!profile) return;
    const userBal = Number(profile.balance || 0);
    if (userBal < 0) {
      toast.error(`Outstanding penalty debt of ${Math.abs(userBal)} coins. Clear your negative balance before playing.`);
      return;
    }
    if (userBal < entryFee) {
      toast.error(`Insufficient balance. You need ${entryFee} coins.`);
      return;
    }
    void handleQuickPlay(entryFee);
  };

  const handleQuickPlay = async (
    entryFee: number,
    submittedCode?: string,
    warningAck?: boolean
  ) => {
    if (!profile) return;
    const userBal = Number(profile.balance || 0);
    if (userBal < 0) {
      toast.error(`Outstanding penalty debt of ${Math.abs(userBal)} coins. Clear your negative balance before playing.`);
      return;
    }
    if (userBal < entryFee) {
      toast.error(`Insufficient balance. You need ${entryFee} coins.`);
      return;
    }

    const effectiveWarningAck = submittedCode
      ? Boolean(warningAck ?? codeWarningConfirmed)
      : false;

    if (submittedCode && !effectiveWarningAck) {
      toast.error(
        isOneKill
          ? "Please confirm the 1 Kill room-code warning first."
          : "Please confirm the Ludo Classic room-code warning first."
      );
      return;
    }

    try {
      if (submittedCode) {
        setIsSubmittingCode(true);
      } else {
        setIsJoining(entryFee);
      }

      const token = await user?.getIdToken();
      const res = await fetch("/api/matches/join", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          entryAmount: entryFee,
          gameMode: activeMode,
          ...(submittedCode ? { roomCodeWarningConfirmed: effectiveWarningAck } : {}),
          ...(submittedCode ? { roomCode: submittedCode } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to join match");
      }

      if (data.requiresRoomCode) {
        setPendingEntryFee(entryFee);
        setCodeWarningConfirmed(false);
        setQuickRoomCode("");
        setQuickRoomCodeError(null);
        return;
      }

      setPendingEntryFee(null);
      setQuickRoomCode("");
      setQuickRoomCodeError(null);
      setCodeWarningConfirmed(false);

      if (data.joinedExisting && typeof window !== "undefined" && data.matchId) {
        try {
          window.sessionStorage.setItem(`kgf_redirected_match_${data.matchId}`, "true");
        } catch {}
      }

      if (data.joinedExisting && data.roomCodeReady) {
        toast.success("Opponent matched! Room code is ready in Matches.");
      } else if (data.joinedExisting) {
        toast.success("Match ready! Redirecting to Matches...");
      } else {
        toast.success("Match created! You'll enter the room code once an opponent joins.");
      }
      router.push(`/matches?mode=${activeMode}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to join match");
    } finally {
      setIsJoining(null);
      setIsSubmittingCode(false);
    }
  };

  const handleConfirmQuickPlayCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingEntryFee === null) return;
    if (!codeWarningConfirmed) {
      toast.error(
        isOneKill
          ? "Please confirm the 1 Kill Ludo room-code checkbox first."
          : "Please confirm the Ludo Classic room-code checkbox first."
      );
      return;
    }

    const check = validateLudoRoomCode(quickRoomCode);
    if (!check.valid) {
      const msg = check.error || "Please enter a valid 6 to 8 digit Ludo King room code.";
      setQuickRoomCodeError(msg);
      toast.error(msg);
      quickRoomInputRef.current?.focus();
      return;
    }

    await handleQuickPlay(pendingEntryFee, check.code, codeWarningConfirmed);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-white">
          {isOneKill ? (
            <Flame className="text-[#B76CFF] shrink-0" size={20} />
          ) : (
            <Trophy className="text-neon-pink shrink-0" size={20} />
          )}
          Quick Play
        </h3>
        <span className="text-[11px] text-gray-400 font-medium sm:hidden">Swipe cards →</span>
      </div>

      <div className="flex sm:grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-6 overflow-x-auto sm:overflow-visible no-scrollbar pb-2 sm:pb-0 snap-x snap-mandatory -mx-3.5 px-3.5 sm:mx-0 sm:px-0">
        {matchPrices.map((match, i) => {
          const feeDetails = calculateMatchFee(match.entryFee, 2, platformSettings?.feeConfig);
          const totalStack = feeDetails.totalStack;
          const pool = feeDetails.winnerPrize;
          const waitingCount = 12 + ((Number(match.entryFee || 0) + i * 7) % 35);

          return (
            <motion.article
              key={match.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              className={`w-[78vw] max-w-[280px] shrink-0 snap-center sm:w-auto sm:max-w-none glass-card p-4 sm:p-6 neon-border group transition-all relative overflow-hidden ${isOneKill ? "bg-[#140E1D] border-[#49305F] hover:bg-[#191124] hover:border-[#B76CFF]" : "hover:bg-[#1a1a24]"
                }`}
            >
              <div className="absolute top-0 right-0 bg-white/10 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-bl-lg text-[11px] sm:text-xs font-bold text-gray-300">
                <Users size={12} className={`inline mr-1 ${isOneKill ? "text-[#B76CFF]" : "text-neon-cyan"}`} />
                {waitingCount} Waiting
              </div>

              <div className="text-center mb-4 sm:mb-6 mt-2 sm:mt-4">
                <p className="text-gray-400 text-xs sm:text-sm font-medium mb-1">ENTRY FEE</p>
                <h4 className="text-2xl sm:text-3xl font-bold text-white">🪙 {match.entryFee}</h4>
              </div>

              <div className={`space-y-2 mb-4 sm:mb-6 p-3 sm:p-4 rounded-xl border ${isOneKill ? "bg-[#191124] border-[#49305F]" : "bg-black/20 border-white/5"}`}>
                <div className="flex justify-between text-xs sm:text-sm">
                  <span className="text-gray-400">Prize Pool</span>
                  <span className="font-semibold text-gray-200">🪙 {totalStack}</span>
                </div>
                <div className="w-full h-px bg-gray-800/50 my-1" />
                <div className="flex justify-between text-xs sm:text-sm">
                  <span className="text-gray-400">Winner Takes</span>
                  <span
                    className={`font-bold ${isOneKill
                      ? "text-[#E0B3FF] drop-shadow-[0_0_5px_rgba(183,108,255,0.5)]"
                      : "text-neon-cyan drop-shadow-[0_0_5px_rgba(0,245,212,0.5)]"
                      }`}
                  >
                    🪙 {pool}
                  </span>
                </div>
              </div>

              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => handleQuickPlayTap(match.entryFee)}
                disabled={isJoining !== null}
                className={`w-full bg-white/5 hover:bg-gradient-to-r border border-white/10 group-hover:border-transparent transition-all py-3 min-h-[44px] rounded-lg font-bold text-xs sm:text-sm flex items-center justify-center gap-2 disabled:opacity-50 active:scale-98 ${isOneKill
                  ? "hover:from-[#7E22CE] hover:to-[#C026D3] hover:border-[#B76CFF] text-white"
                  : "hover:from-neon-purple hover:to-neon-pink"
                  }`}
              >
                {isJoining === match.entryFee ? (
                  <Loader2 className="animate-spin" size={18} />
                ) : (
                  "Play Now"
                )}
              </motion.button>
            </motion.article>
          );
        })}
      </div>

      {/* Native Modal Dialog for Quick Play Creator Room Code Pre-Entry */}
      <dialog
        ref={dialogRef}
        aria-labelledby="quick-play-room-title"
        onClose={closeRoomCodeDialog}
        onPointerDown={(e) => {
          const dialog = dialogRef.current;
          if (!dialog) return;
          const r = dialog.getBoundingClientRect();
          pressedOutsideRef.current =
            e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        }}
        onPointerUp={(e) => {
          const dialog = dialogRef.current;
          if (!dialog || !pressedOutsideRef.current) return;
          const r = dialog.getBoundingClientRect();
          const stillOutside =
            e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
          pressedOutsideRef.current = false;
          if (stillOutside) closeRoomCodeDialog();
        }}
        className="fixed inset-0 m-auto w-[min(calc(100vw-1.5rem),28rem)] max-h-[90dvh] overflow-y-auto max-w-none bg-transparent p-0 backdrop:bg-black/75 backdrop:backdrop-blur-sm text-white rounded-2xl"
      >
        <div
          className={`rounded-2xl p-4 sm:p-6 space-y-4 border ${isOneKill
            ? "bg-[#140E1D] border-[#49305F] shadow-[0_0_32px_rgba(183,108,255,0.24)]"
            : "bg-[#12121c] border-neon-purple/50 shadow-[0_0_30px_rgba(139,92,246,0.28)]"
            }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${isOneKill
                  ? "bg-[#191124] border-[#49305F] text-[#B76CFF]"
                  : "bg-neon-cyan/10 border-neon-cyan/30 text-neon-cyan"
                  }`}
              >
                <KeyRound size={20} />
              </div>
              <div>
                <h1 id="quick-play-room-title" className="text-base sm:text-lg font-bold text-white">
                  {isOneKill ? "Enter 1 Kill Room Code" : "Enter Ludo King Room Code"}
                </h1>
                {pendingEntryFee !== null && (
                  <p className={`text-xs font-semibold ${isOneKill ? "text-[#E0B3FF]" : "text-neon-cyan"}`}>
                    Quick Play Entry: 🪙 {pendingEntryFee} Coins
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={closeRoomCodeDialog}
              disabled={isSubmittingCode}
              aria-label="Close room code dialog"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
            No opponent is waiting yet. Open <strong>Ludo King</strong>, create a{" "}
            <strong>{isOneKill ? "1 Kill / 1 Goti" : "Private"}</strong> Room, and enter the room code below before searching for an opponent.
          </p>

          <form onSubmit={handleConfirmQuickPlayCode} noValidate className="space-y-4">
            <OneKillWarningBox
              gameMode={activeMode}
              variant="room-code"
              confirmed={codeWarningConfirmed}
              onChange={setCodeWarningConfirmed}
              compact
              disabled={isSubmittingCode}
            />

            <LudoRoomCodeInput
              id="quick-play-room-code"
              value={quickRoomCode}
              onChange={(clean) => {
                setQuickRoomCode(clean);
                if (quickRoomCodeError && validateLudoRoomCode(clean).valid) {
                  setQuickRoomCodeError(null);
                }
              }}
              onBlurValidate={() => {
                if (!quickRoomCode) return;
                const check = validateLudoRoomCode(quickRoomCode);
                setQuickRoomCodeError(check.valid ? null : check.error || "Enter a 6–8 digit numeric room code.");
              }}
              error={quickRoomCodeError}
              disabled={isSubmittingCode}
              autoFocus
              inputRef={quickRoomInputRef}
            />

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={closeRoomCodeDialog}
                disabled={isSubmittingCode}
                className={`w-full sm:w-auto px-4 py-3 min-h-[48px] rounded-xl border font-semibold text-sm transition-colors disabled:opacity-50 ${isOneKill
                  ? "bg-[#191124] hover:border-[#B76CFF] border-[#49305F] text-[#A7A0B2] hover:text-white"
                  : "bg-white/5 hover:bg-white/10 border-white/10 text-gray-300"
                  }`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmittingCode || !codeWarningConfirmed}
                className={`flex-1 px-4 py-3 min-h-[48px] rounded-xl bg-gradient-to-r text-white font-bold text-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-50 ${isOneKill
                  ? "from-[#7E22CE] to-[#C026D3] shadow-[0_0_16px_rgba(183,108,255,0.32)]"
                  : "from-neon-purple to-neon-pink shadow-[0_0_15px_rgba(139,92,246,0.35)]"
                  }`}
              >
                {isSubmittingCode ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Connecting...
                  </>
                ) : (
                  "Save Code & Find Opponent"
                )}
              </button>
            </div>
          </form>
        </div>
      </dialog>
    </div>
  );
}
