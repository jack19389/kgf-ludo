"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { auth, db } from "@/lib/firebase/config";
import { DISPUTE_QUEUE_STATUSES, REPORT_STATUSES } from "@/lib/matches/constants";
import {
  AdminBadgeCounts,
  AdminBadgeHref,
  countActionableDisputes,
  countAwaitingAdminPayments,
  countOpenSupportTickets,
  countPendingOneKillDisputes,
  countPendingReferralWithdrawals,
  countPendingWithdrawals,
  EMPTY_ADMIN_BADGE_COUNTS,
  getTotalAdminBadgeCount,
} from "./sectionBadges";

interface UseAdminSectionBadgesOptions {
  enabled: boolean;
  adminUid?: string | null;
}

export function useAdminSectionBadges({
  enabled,
  adminUid,
}: UseAdminSectionBadgesOptions) {
  const [counts, setCounts] = useState<AdminBadgeCounts>(EMPTY_ADMIN_BADGE_COUNTS);
  const triggeredExpireIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!enabled || !adminUid || !db) {
      setCounts(EMPTY_ADMIN_BADGE_COUNTS);
      return;
    }

    const updateHrefCount = (href: AdminBadgeHref, nextCount: number) => {
      setCounts((prev) =>
        prev[href] === nextCount ? prev : { ...prev, [href]: nextCount }
      );
    };

    const unsubscribes: Array<() => void> = [];
    let nextExpireTimer: ReturnType<typeof setTimeout> | null = null;
    let latestPaymentDocs: Array<{ id?: string; status?: string | null; expiresAt?: number | null }> = [];

    const triggerAdminPaymentExpire = async (expiredIds: string[]) => {
      const freshIds = expiredIds.filter((id) => !triggeredExpireIdsRef.current.has(id));
      if (freshIds.length === 0) return;
      freshIds.forEach((id) => triggeredExpireIdsRef.current.add(id));
      try {
        const token = await auth?.currentUser?.getIdToken();
        if (!token) return;
        await fetch("/api/payments/expire", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ scope: "all" }),
        });
      } catch (err) {
        console.warn("[AdminBadges] payment auto-expire sweep failed:", err);
      }
    };

    const evaluatePaymentDocs = (docs: Array<{ id?: string; status?: string | null; expiresAt?: number | null }>) => {
      if (nextExpireTimer) {
        clearTimeout(nextExpireTimer);
        nextExpireTimer = null;
      }
      const now = Date.now();
      updateHrefCount("/admin/payments", countAwaitingAdminPayments(docs, now));

      const expiredIds: string[] = [];
      let soonestExpiresAt: number | null = null;
      for (const d of docs) {
        if (d.status !== "AWAITING_ADMIN" || typeof d.expiresAt !== "number" || !Number.isFinite(d.expiresAt)) {
          continue;
        }
        if (now >= d.expiresAt) {
          if (d.id) expiredIds.push(d.id);
        } else if (soonestExpiresAt === null || d.expiresAt < soonestExpiresAt) {
          soonestExpiresAt = d.expiresAt;
        }
      }

      if (expiredIds.length > 0) {
        void triggerAdminPaymentExpire(expiredIds);
      }

      if (soonestExpiresAt !== null) {
        const waitMs = Math.max(250, soonestExpiresAt - now + 250);
        nextExpireTimer = setTimeout(() => {
          evaluatePaymentDocs(latestPaymentDocs);
        }, waitMs);
      }
    };

    // 1. Payments & Refunds (awaiting admin verification)
    unsubscribes.push(
      onSnapshot(
        query(collection(db, "paymentRequests"), where("status", "==", "AWAITING_ADMIN")),
        (snap) => {
          latestPaymentDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          evaluatePaymentDocs(latestPaymentDocs);
        },
        (err) => console.warn("[AdminBadges] paymentRequests error:", err)
      )
    );

    // 2. Withdrawal Requests (pending approval)
    unsubscribes.push(
      onSnapshot(
        query(collection(db, "withdrawRequests"), where("status", "==", "PENDING")),
        (snap) => {
          const docs = snap.docs.map((d) => d.data());
          updateHrefCount("/admin/withdrawals", countPendingWithdrawals(docs));
        },
        (err) => console.warn("[AdminBadges] withdrawRequests error:", err)
      )
    );

    // 3. Disputes & Evidence (matches needing admin resolution)
    unsubscribes.push(
      onSnapshot(
        query(collection(db, "matches"), where("status", "in", DISPUTE_QUEUE_STATUSES)),
        (snap) => {
          const docs = snap.docs.map((d) => d.data());
          updateHrefCount("/admin/disputes", countActionableDisputes(docs));
        },
        (err) => console.warn("[AdminBadges] matches dispute error:", err)
      )
    );

    // 4. 1 Kill Mode Disputes (pending wrong-mode reports)
    unsubscribes.push(
      onSnapshot(
        query(
          collection(db, "matchReports"),
          where("status", "in", [
            REPORT_STATUSES.PENDING_ADMIN_REVIEW,
            REPORT_STATUSES.INSUFFICIENT_EVIDENCE,
          ])
        ),
        (snap) => {
          const docs = snap.docs.map((d) => d.data());
          updateHrefCount("/admin/one-kill-disputes", countPendingOneKillDisputes(docs));
        },
        (err) => console.warn("[AdminBadges] matchReports error:", err)
      )
    );

    // 5. Referral Program Withdrawals (pending payouts)
    unsubscribes.push(
      onSnapshot(
        query(collection(db, "referralWithdrawals"), where("status", "==", "PENDING")),
        (snap) => {
          const docs = snap.docs.map((d) => d.data());
          updateHrefCount("/admin/referrals", countPendingReferralWithdrawals(docs));
        },
        (err) => console.warn("[AdminBadges] referralWithdrawals error:", err)
      )
    );

    // 6. Support Tickets (open inquiries)
    unsubscribes.push(
      onSnapshot(
        query(collection(db, "supportTickets"), where("status", "==", "OPEN")),
        (snap) => {
          const docs = snap.docs.map((d) => d.data());
          updateHrefCount("/admin/support", countOpenSupportTickets(docs));
        },
        (err) => console.warn("[AdminBadges] supportTickets error:", err)
      )
    );

    return () => {
      if (nextExpireTimer) clearTimeout(nextExpireTimer);
      for (const unsub of unsubscribes) {
        try {
          unsub();
        } catch {
          // ignore cleanup failures
        }
      }
    };
  }, [enabled, adminUid]);

  const totalPendingCount = useMemo(
    () => getTotalAdminBadgeCount(counts),
    [counts]
  );

  return {
    counts,
    totalPendingCount,
  };
}
