"use client";

import { useEffect, useRef } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/providers/AuthProvider";
import { db } from "@/lib/firebase/config";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import toast from "react-hot-toast";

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
    osc.frequency.exponentialRampToValueAtTime(1046.50, now + 0.3); // C6
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);
    osc.start(now);
    osc.stop(now + 0.5);
  } catch {
    // Autoplay or audio context error - ignore gracefully
  }
}

export default function LiveMatchWatcher() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const previousStatusMap = useRef<Map<string, string>>(new Map());
  const isFirstSnapshot = useRef(true);

  useEffect(() => {
    if (!db || !user?.uid) return;

    // Listen to all public games created by this user in real time
    const q = query(
      collection(db, "publicGames"),
      where("creatorId", "==", user.uid)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const now = Date.now();

        snapshot.forEach((doc) => {
          const gameId = doc.id;
          const game = doc.data();
          const prevStatus = previousStatusMap.current.get(gameId);
          const currentStatus = game.status;
          const redirectedKey = `kgf_redirected_game_${gameId}`;
          const alreadyRedirected = typeof window !== 'undefined' && sessionStorage.getItem(redirectedKey) === 'true';

          // Criteria to detect opponent joined:
          // 1. Transitioned from 'WAITING' to 'MATCHED' live in this session
          // 2. OR was matched very recently (within 60s) and not yet acknowledged
          const justJoinedRecently = 
            currentStatus === "MATCHED" && 
            game.joinedAt && 
            (now - Number(game.joinedAt)) < 60000;

          const isLiveTransition = prevStatus === "WAITING" && currentStatus === "MATCHED";

          if ((isLiveTransition || (justJoinedRecently && !isFirstSnapshot.current)) && !alreadyRedirected) {
            if (typeof window !== 'undefined') {
              sessionStorage.setItem(redirectedKey, 'true');
            }

            playMatchFoundSound();

            const opponentName = game.joinedByName || "Opponent";

            if (pathname === "/matches") {
              toast.success(`🎮 ${opponentName} joined your live game! Room ready in Active Matches.`, {
                duration: 5000,
                icon: "⚔️",
                style: {
                  background: '#14141e',
                  color: '#fff',
                  border: '1px solid rgba(0, 245, 212, 0.4)',
                  boxShadow: '0 0 20px rgba(0, 245, 212, 0.2)'
                }
              });
              // Switch to ACTIVE tab if user was on HISTORY or MY_GAMES
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('kgf:switch_to_active_matches'));
              }
            } else {
              toast.success(`🎮 ${opponentName} joined your live game! Entering match...`, {
                duration: 5000,
                icon: "⚔️",
                style: {
                  background: '#14141e',
                  color: '#fff',
                  border: '1px solid rgba(0, 245, 212, 0.4)',
                  boxShadow: '0 0 20px rgba(0, 245, 212, 0.2)'
                }
              });
              router.push("/matches");
            }
          }

          // Record current status for next snapshot evaluation
          previousStatusMap.current.set(gameId, currentStatus);
        });

        isFirstSnapshot.current = false;
      },
      (error) => {
        console.error("LiveMatchWatcher error:", error);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [user?.uid, pathname, router]);

  return null;
}
