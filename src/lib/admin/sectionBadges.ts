import {
  DISPUTE_QUEUE_STATUSES,
  FINALIZED_MATCH_STATUSES,
  isWrongModeOnlyDisputeMatch,
  REPORT_STATUSES,
} from "@/lib/matches/constants";

export type AdminBadgeHref =
  | "/admin/payments"
  | "/admin/withdrawals"
  | "/admin/disputes"
  | "/admin/one-kill-disputes"
  | "/admin/referrals"
  | "/admin/support";

export type AdminBadgeCounts = Record<AdminBadgeHref, number>;

export const EMPTY_ADMIN_BADGE_COUNTS: AdminBadgeCounts = {
  "/admin/payments": 0,
  "/admin/withdrawals": 0,
  "/admin/disputes": 0,
  "/admin/one-kill-disputes": 0,
  "/admin/referrals": 0,
  "/admin/support": 0,
};

export function isAuthorizedAdminRole(role?: string | null): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

export function countAwaitingAdminPayments(
  docs: Array<{ status?: string | null; expiresAt?: number | null }>,
  now: number = Date.now()
): number {
  let count = 0;
  for (const d of docs) {
    if (d.status !== "AWAITING_ADMIN") continue;
    if (typeof d.expiresAt === "number" && Number.isFinite(d.expiresAt) && now >= d.expiresAt) {
      continue;
    }
    count += 1;
  }
  return count;
}

export function countPendingWithdrawals(
  docs: Array<{ status?: string | null }>
): number {
  let count = 0;
  for (const d of docs) {
    if (d.status === "PENDING") count += 1;
  }
  return count;
}

export function countActionableDisputes(
  docs: Array<{
    status?: string | null;
    settled?: boolean;
    decisionFinalized?: boolean;
    frozen?: boolean;
    temporaryMatchmakingOnly?: boolean;
    wrongModeReportId?: string | null;
    wrongModeReportIds?: string[] | null;
    wrongModeDisputeOutcome?: string | null;
    resolutionMethod?: string | null;
  }>
): number {
  let count = 0;
  for (const m of docs) {
    if (m.temporaryMatchmakingOnly) continue;
    if (isWrongModeOnlyDisputeMatch(m)) continue;
    if (
      m.settled === true ||
      m.decisionFinalized === true ||
      (m.status && FINALIZED_MATCH_STATUSES.includes(m.status))
    ) {
      continue;
    }
    if (
      (m.status && DISPUTE_QUEUE_STATUSES.includes(m.status)) ||
      m.frozen === true
    ) {
      count += 1;
    }
  }
  return count;
}

export function countPendingOneKillDisputes(
  docs: Array<{ status?: string | null }>
): number {
  let count = 0;
  for (const r of docs) {
    if (
      r.status === REPORT_STATUSES.PENDING_ADMIN_REVIEW ||
      r.status === REPORT_STATUSES.INSUFFICIENT_EVIDENCE
    ) {
      count += 1;
    }
  }
  return count;
}

export function countPendingReferralWithdrawals(
  docs: Array<{ status?: string | null }>
): number {
  let count = 0;
  for (const w of docs) {
    if (w.status === "PENDING") count += 1;
  }
  return count;
}

export function countOpenSupportTickets(
  docs: Array<{ status?: string | null }>
): number {
  let count = 0;
  for (const t of docs) {
    if (!t.status || t.status === "OPEN") count += 1;
  }
  return count;
}

export function formatAdminBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 99 ? "99+" : String(Math.floor(count));
}

export function getTotalAdminBadgeCount(counts: AdminBadgeCounts): number {
  return Object.values(counts).reduce((sum, n) => sum + (n > 0 ? n : 0), 0);
}
