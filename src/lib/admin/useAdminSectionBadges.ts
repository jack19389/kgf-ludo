"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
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

    // 1. Payments & Refunds (awaiting admin verification)
    unsubscribes.push(
      onSnapshot(
        query(collection(db, "paymentRequests"), where("status", "==", "AWAITING_ADMIN")),
        (snap) => {
          const docs = snap.docs.map((d) => d.data());
          updateHrefCount("/admin/payments", countAwaitingAdminPayments(docs));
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
