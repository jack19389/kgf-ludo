"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { collection, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { Clock, Flame, Gamepad2, Play, Radio, Swords } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { db } from "@/lib/firebase/config";
import { GAME_MODES } from "@/lib/matches/constants";
import {
  LIVE_MATCHES_COLLECTION,
  LiveMatchPublicRecord,
  MAX_LIVE_MATCHES_DISPLAY,
  formatLiveMatchStartTime,
  getLiveMatchStatusLabel,
  normalizeLiveMatchesList,
} from "@/lib/matches/liveMatches";

interface LiveMatchesSectionProps {
  onPlayNow: () => void;
  isOneKillTheme?: boolean;
}

export default function LiveMatchesSection({
  onPlayNow,
  isOneKillTheme = false,
}: LiveMatchesSectionProps) {
  const { user } = useAuth();
  const [matches, setMatches] = useState<LiveMatchPublicRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [permissionFallbackError, setPermissionFallbackError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const syncedOnceRef = useRef(false);

  // Bounded background reconciliation so any already-playing pre-deploy match appears immediately
  useEffect(() => {
    if (!user || syncedOnceRef.current) return;
    syncedOnceRef.current = true;
    let cancelled = false;
    user
      .getIdToken()
      .then((token) => {
        if (cancelled || !token) return;
        return fetch("/api/matches/live/sync", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
      })
      .catch(() => {
        // Non-critical; primary real-time writes already sync liveMatches
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Real-time Firestore listener strictly limited to the 10 newest active live matches
  useEffect(() => {
    if (!db || !user) {
      setMatches([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setPermissionFallbackError(null);

    const liveQuery = query(
      collection(db, LIVE_MATCHES_COLLECTION),
      orderBy("startedAt", "desc"),
      limit(MAX_LIVE_MATCHES_DISPLAY)
    );

    const unsubscribe = onSnapshot(
      liveQuery,
      (snapshot) => {
        const rawDocs = snapshot.docs.map((docSnap) => ({
          matchId: docSnap.id,
          ...(docSnap.data() as Record<string, any>),
        }));
        setMatches(normalizeLiveMatchesList(rawDocs, MAX_LIVE_MATCHES_DISPLAY));
        setLoading(false);
      },
      (err) => {
        console.warn("[LiveMatches] Firestore listener warning:", err);
        setPermissionFallbackError(
          err?.code === "permission-denied"
            ? "Live match feed permissions are updating. Please refresh shortly."
            : null
        );
        setMatches([]);
        setLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [user]);

  // Lightweight 30s ticker for relative match start labels while active cards are visible
  useEffect(() => {
    if (matches.length === 0) return;
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => clearInterval(interval);
  }, [matches.length]);

  return (
    <section
      aria-label="Live Matches"
      className={`glass-card rounded-2xl border p-4 sm:p-6 transition-colors ${
        isOneKillTheme
          ? "border-[#49305F] bg-[#140E1D]/95 shadow-[0_0_24px_rgba(183,108,255,0.14)]"
          : "border-[#9d4edd]/30 bg-[#12121b]/95 shadow-[0_0_24px_rgba(157,78,221,0.12)]"
      }`}
    >
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 sm:mb-5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#9d4edd]/25 to-[#ff007f]/25 border border-[#ff007f]/40 flex items-center justify-center text-[#00f5d4] shrink-0">
            <Radio size={18} className="animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base sm:text-xl font-extrabold tracking-wide text-white uppercase">
                LIVE MATCHES
              </h3>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/35">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                Live
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-gray-400">
              Showing the {MAX_LIVE_MATCHES_DISPLAY} newest active matches in real time
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-lg bg-[#0d0d14] border border-white/10 text-[11px] font-bold text-gray-300">
            {matches.length} / {MAX_LIVE_MATCHES_DISPLAY} Active
          </span>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="rounded-xl bg-[#0d0d14] border border-white/10 p-4 space-y-3 animate-pulse"
            >
              <div className="flex justify-between">
                <div className="h-4 w-28 bg-white/10 rounded" />
                <div className="h-4 w-20 bg-white/10 rounded" />
              </div>
              <div className="h-6 w-3/4 bg-white/10 rounded" />
              <div className="h-4 w-1/2 bg-white/5 rounded" />
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && matches.length === 0 && (
        <div className="rounded-xl bg-[#0d0d14]/90 border border-dashed border-[#9d4edd]/40 p-6 sm:p-8 text-center flex flex-col items-center justify-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#9d4edd]/20 to-[#ff007f]/20 border border-[#9d4edd]/40 flex items-center justify-center text-[#00f5d4]">
            <Swords size={22} />
          </div>
          <p className="text-sm sm:text-base font-semibold text-gray-200 max-w-md">
            {permissionFallbackError ||
              "No live matches right now. Be the first to start a match!"}
          </p>
          <button
            type="button"
            onClick={onPlayNow}
            className="mt-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-gradient-to-r from-[#9d4edd] via-[#ff007f] to-[#9d4edd] bg-[length:200%_auto] hover:brightness-110 active:scale-95 text-white font-extrabold text-xs sm:text-sm shadow-[0_0_18px_rgba(255,0,127,0.35)] transition-all"
          >
            <Play size={15} /> Play Now
          </button>
        </div>
      )}

      {/* Live Match Cards (Max 10, newest on top, smooth transitions) */}
      {!loading && matches.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          <AnimatePresence mode="popLayout" initial={false}>
            {matches.map((match) => {
              const isOneKill = match.gameMode === GAME_MODES.ONE_KILL;
              const statusLabel = getLiveMatchStatusLabel(match.status);
              const startTimeLabel = formatLiveMatchStartTime(match.startedAt, nowMs);

              return (
                <motion.div
                  layout
                  key={match.matchId}
                  initial={{ opacity: 0, y: -10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ duration: 0.22 }}
                  className={`rounded-xl border p-3.5 sm:p-4 bg-[#0d0d14]/95 transition-colors ${
                    isOneKill
                      ? "border-[#9d4edd]/50 hover:border-[#ff007f]/60 shadow-[0_0_16px_rgba(157,78,221,0.14)]"
                      : "border-[#00f5d4]/30 hover:border-[#00f5d4]/60 shadow-[0_0_16px_rgba(0,245,212,0.08)]"
                  }`}
                >
                  {/* Top Row: Match ID + Mode & Status */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <span
                      className="text-[11px] font-mono font-bold text-gray-300 bg-white/5 border border-white/10 px-2 py-0.5 rounded-md truncate max-w-[165px]"
                      title={`Match ID: ${match.matchId}`}
                    >
                      {match.matchId}
                    </span>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
                          isOneKill
                            ? "bg-[#9d4edd]/20 text-[#e0b3ff] border-[#9d4edd]/50"
                            : "bg-[#00f5d4]/15 text-[#00f5d4] border-[#00f5d4]/40"
                        }`}
                      >
                        {isOneKill ? <Flame size={10} /> : <Gamepad2 size={10} />}
                        {isOneKill ? "1 Kill Ludo" : "Ludo Classic"}
                      </span>

                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#ff007f]/15 text-[#ff66b2] border border-[#ff007f]/40">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#ff007f] animate-pulse" />
                        {statusLabel}
                      </span>
                    </div>
                  </div>

                  {/* Middle Row: Player A vs Player B */}
                  <div className="flex items-center justify-between gap-2 bg-[#14141f] border border-white/5 rounded-xl px-3 py-2.5 mb-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">
                        Player A
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-white truncate">
                        {match.playerAName}
                      </p>
                    </div>

                    <div className="px-2 py-1 rounded-md bg-gradient-to-r from-[#9d4edd]/25 to-[#ff007f]/25 border border-[#ff007f]/30 text-[10px] font-black text-white shrink-0">
                      VS
                    </div>

                    <div className="min-w-0 flex-1 text-right">
                      <p className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">
                        Player B
                      </p>
                      <p className="text-xs sm:text-sm font-bold text-white truncate">
                        {match.playerBName}
                      </p>
                    </div>
                  </div>

                  {/* Bottom Row: Entry Amount + Start Time */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#00f5d4]/10 border border-[#00f5d4]/30 text-[#00f5d4] font-extrabold">
                      <span>Entry:</span>
                      <span>₹{Number(match.entryAmount || 0).toLocaleString("en-IN")}</span>
                    </div>

                    <div className="inline-flex items-center gap-1 text-[11px] text-gray-400 font-medium truncate">
                      <Clock size={12} className="text-[#9d4edd] shrink-0" />
                      <span className="truncate">{startTimeLabel}</span>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </section>
  );
}
