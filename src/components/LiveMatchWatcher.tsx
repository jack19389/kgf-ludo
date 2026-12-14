"use client";

import { useEffect, useRef } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/providers/AuthProvider";
import { useGameMode } from "@/providers/GameModeProvider";
import { db } from "@/lib/firebase/config";
import { collection, limit, onSnapshot, or, orderBy, query, where } from "firebase/firestore";
import toast from "react-hot-toast";
import {
  GAME_MODES,
  GameMode,
  MATCH_STATUSES,
  OPEN_PUBLIC_GAME_STATUSES,
  PAIRED_PUBLIC_GAME_STATUSES,
  getVerifiedGameMode,
  normalizeGameMode,
} from "@/lib/matches/constants";

function playMatchFoundSound() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = "sine";
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.15); // G5
    osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.3); // C6
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);
    osc.start(now);
    osc.stop(now + 0.5);
  } catch {
    // Ignore autoplay errors gracefully
  }
}

function markMatchRedirected(matchId?: string | null, publicGameId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (matchId) window.sessionStorage.setItem(`kgf_redirected_match_${matchId}`, "true");
    if (publicGameId) window.sessionStorage.setItem(`kgf_redirected_game_${publicGameId}`, "true");
  } catch {
    // Ignore storage errors
  }
}

function wasMatchRedirected(matchId?: string | null, publicGameId?: string | null): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (matchId && window.sessionStorage.getItem(`kgf_redirected_match_${matchId}`) === "true") {
      return true;
    }
    if (publicGameId && window.sessionStorage.getItem(`kgf_redirected_game_${publicGameId}`) === "true") {
      return true;
    }
  } catch {
    // Ignore storage errors
  }
  return false;
}

export default function LiveMatchWatcher() {
  const { user } = useAuth();
  const { isOneKillMode, setGameMode } = useGameMode();
  const router = useRouter();
  const pathname = usePathname();

  const routerRef = useRef(router);
  const pathnameRef = useRef(pathname);
  const isOneKillRef = useRef(isOneKillMode);
  const setGameModeRef = useRef(setGameMode);

  useEffect(() => {
    routerRef.current = router;
    pathnameRef.current = pathname;
    isOneKillRef.current = isOneKillMode;
    setGameModeRef.current = setGameMode;
  }, [router, pathname, isOneKillMode, setGameMode]);

  const prevGameStatusMap = useRef<Map<string, string>>(new Map());
  const isFirstGameSnap = useRef(true);

  const prevMatchStateMap = useRef<Map<string, { status: string; roomCode?: string | null }>>(new Map());
  const isFirstMatchSnap = useRef(true);

  useEffect(() => {
    if (!db || !user?.uid) return;

    // Reset snapshot caches cleanly for the active authenticated user so page navigations
    // never tear down or drop mid-transition pairing events.
    prevGameStatusMap.current.clear();
    isFirstGameSnap.current = true;
    prevMatchStateMap.current.clear();
    isFirstMatchSnap.current = true;

    const notifyAndOpenMatches = (
      message: string,
      icon = "⚔️",
      targetMode?: GameMode | null
    ) => {
      const resolvedMode = targetMode ?? (isOneKillRef.current ? GAME_MODES.ONE_KILL : GAME_MODES.CLASSIC);
      const usePurple = resolvedMode === GAME_MODES.ONE_KILL;
      if (targetMode) {
        setGameModeRef.current(targetMode);
      }
      playMatchFoundSound();
      toast.success(message, {
        duration: 5000,
        icon,
        style: usePurple
          ? {
              background: "#140E1D",
              color: "#FFFFFF",
              border: "1px solid rgba(183, 108, 255, 0.55)",
              boxShadow: "0 0 20px rgba(183, 108, 255, 0.25)",
            }
          : {
              background: "#14141e",
              color: "#fff",
              border: "1px solid rgba(0, 245, 212, 0.4)",
              boxShadow: "0 0 20px rgba(0, 245, 212, 0.2)",
            },
      });

      if (pathnameRef.current === "/matches") {
        window.dispatchEvent(
          new CustomEvent("kgf:switch_to_active_matches", { detail: { mode: resolvedMode } })
        );
        routerRef.current.replace(`/matches?mode=${resolvedMode}`);
      } else {
        routerRef.current.push(`/matches?mode=${resolvedMode}`);
      }
    };

    // 1. Watch recent publicGames created by this user (redirects Creator immediately when Opponent joins)
    const qGames = query(
      collection(db, "publicGames"),
      where("creatorId", "==", user.uid),
      orderBy("createdAt", "desc"),
      limit(20)
    );

    const unsubGames = onSnapshot(
      qGames,
      (snapshot) => {
        const now = Date.now();
        snapshot.forEach((doc) => {
          const gameId = doc.id;
          const game = doc.data();
          const prevStatus = prevGameStatusMap.current.get(gameId);
          const currentStatus = game.status;
          const isMatchedNow = PAIRED_PUBLIC_GAME_STATUSES.includes(currentStatus);

          const justJoinedRecently =
            isMatchedNow && game.joinedAt && now - Number(game.joinedAt) < 60000;
          const isLiveTransition =
            Boolean(prevStatus && OPEN_PUBLIC_GAME_STATUSES.includes(prevStatus)) && isMatchedNow;

          if (
            (isLiveTransition || (justJoinedRecently && !isFirstGameSnap.current)) &&
            !wasMatchRedirected(game.matchId, gameId)
          ) {
            markMatchRedirected(game.matchId, gameId);
            const opponentName = game.joinedByName || "Opponent";
            notifyAndOpenMatches(
              game.hasRoomCode
                ? `⚔️ ${opponentName} joined! Match confirmed & room code ready in Matches.`
                : `🎮 ${opponentName} joined! Enter the Ludo King room code in Matches.`,
              "⚔️",
              getVerifiedGameMode(game.gameMode) ?? normalizeGameMode(game.gameMode)
            );
          }

          prevGameStatusMap.current.set(gameId, currentStatus);
        });

        isFirstGameSnap.current = false;
      },
      (error) => console.error("LiveMatchWatcher publicGames error:", error)
    );

    // 2. Watch matches for BOTH Creator and Joiner pairing transitions & room-code updates
    const qMatches = query(
      collection(db, "matches"),
      or(where("playerA", "==", user.uid), where("playerB", "==", user.uid))
    );

    const unsubMatches = onSnapshot(
      qMatches,
      (snapshot) => {
        const now = Date.now();
        snapshot.forEach((doc) => {
          const matchId = doc.id;
          const m = doc.data();
          const prev = prevMatchStateMap.current.get(matchId);
          const currentStatus = m.status;
          const currentRoomCode = m.roomCode || null;
          const isCreator = m.playerA === user.uid;
          const isJoiner = m.playerB === user.uid;
          const matchGameMode = getVerifiedGameMode(m.gameMode) ?? normalizeGameMode(m.gameMode);

          const nowPaired =
            Boolean(m.playerB) &&
            (currentStatus === MATCH_STATUSES.MATCH_READY ||
              currentStatus === MATCH_STATUSES.WAITING_FOR_ROOM_CODE ||
              currentStatus === MATCH_STATUSES.ROOM_CODE_SUBMITTED);

          const wasWaiting =
            prev &&
            (prev.status === MATCH_STATUSES.WAITING_FOR_PLAYER || prev.status === "WAITING");

          const isFreshlyPairedDoc =
            !prev &&
            !isFirstMatchSnap.current &&
            nowPaired &&
            (!m.matchedAt || now - Number(m.matchedAt) < 120000);

          // Redirect BOTH Creator and Joiner to /matches whenever an opponent joins any match
          if (
            (isCreator || isJoiner) &&
            ((wasWaiting && nowPaired) || isFreshlyPairedDoc) &&
            !wasMatchRedirected(matchId, m.publicGameId)
          ) {
            markMatchRedirected(matchId, m.publicGameId);
            const opponentName = isCreator
              ? m.playerBName || "Opponent"
              : m.playerAName || "Match Creator";
            notifyAndOpenMatches(
              isCreator
                ? currentRoomCode
                  ? `⚔️ ${opponentName} joined! Your room code ${currentRoomCode} is live.`
                  : `🎮 ${opponentName} joined! Enter the Ludo King room code now.`
                : currentRoomCode
                  ? `⚔️ Matched with ${opponentName}! Room code ${currentRoomCode} is ready.`
                  : `🎮 Matched with ${opponentName}! Redirecting to match room...`,
              "⚔️",
              matchGameMode
            );
          }

          if (!isFirstMatchSnap.current && prev) {
            // Joining player notification when creator submits or updates room code
            if (
              isJoiner &&
              currentRoomCode &&
              currentRoomCode !== prev.roomCode &&
              (currentStatus === MATCH_STATUSES.ROOM_CODE_SUBMITTED ||
                currentStatus === MATCH_STATUSES.PLAYING)
            ) {
              notifyAndOpenMatches(
                `🔑 Room Code Submitted: ${currentRoomCode} — Join the room in Ludo King!`,
                "🔑",
                matchGameMode
              );
            }

            // 7-min Evidence Window Open notification
            if (
              prev.status !== MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN &&
              currentStatus === MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN
            ) {
              notifyAndOpenMatches(
                `⏱️ Match Completed! Upload your result screenshot within 7 minutes.`,
                "⏱️",
                matchGameMode
              );
            }

            // Opponent uploaded evidence while player hasn't uploaded yet
            if (
              currentStatus === MATCH_STATUSES.AWAITING_DEADLINE &&
              prev.status !== MATCH_STATUSES.AWAITING_DEADLINE
            ) {
              const myRole = isCreator ? "playerA" : "playerB";
              if (!m.evidence?.[myRole]?.screenshotUrl) {
                notifyAndOpenMatches(
                  `📸 Opponent uploaded result proof! Submit your screenshot before the 7-min timer expires.`,
                  "📸",
                  matchGameMode
                );
              }
            }

            // Disputed or Admin Review notification
            if (
              (currentStatus === MATCH_STATUSES.DISPUTED ||
                currentStatus === MATCH_STATUSES.ADMIN_REVIEW ||
                currentStatus === MATCH_STATUSES.NO_EVIDENCE) &&
              prev.status !== currentStatus
            ) {
              toast(
                currentStatus === MATCH_STATUSES.DISPUTED
                  ? `⚖️ Match moved to Admin Dispute Review.`
                  : currentStatus === MATCH_STATUSES.NO_EVIDENCE
                    ? `⌛ 7-min window expired with no uploads. Queued for admin review.`
                    : `🛡️ Provisional result recorded — pending Admin Approval.`,
                { duration: 6000 }
              );
            }

            // Settlement notification
            if (
              (currentStatus === MATCH_STATUSES.SETTLED ||
                currentStatus === MATCH_STATUSES.COMPLETED ||
                currentStatus === MATCH_STATUSES.REJECTED) &&
              prev.status !== currentStatus
            ) {
              if (currentStatus === MATCH_STATUSES.REJECTED) {
                toast.error(`❌ Match claims were rejected.`);
              } else if (m.verifiedWinner === user.uid) {
                toast.success(`🏆 Victory! You won 🪙 ${m.winnerPrize || ""} coins!`, { duration: 6000 });
              } else if (m.verifiedWinner === "DRAW") {
                toast.success(`🤝 Match declared Draw. Entry refunded.`);
              }
            }
          }

          prevMatchStateMap.current.set(matchId, {
            status: currentStatus,
            roomCode: currentRoomCode,
          });
        });

        isFirstMatchSnap.current = false;
      },
      (error) => console.error("LiveMatchWatcher matches error:", error)
    );

    return () => {
      unsubGames();
      unsubMatches();
    };
  }, [user?.uid]);

  return null;
}
