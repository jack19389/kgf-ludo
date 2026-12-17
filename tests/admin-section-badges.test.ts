import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countActionableDisputes,
  countAwaitingAdminPayments,
  countOpenSupportTickets,
  countPendingOneKillDisputes,
  countPendingReferralWithdrawals,
  countPendingWithdrawals,
  EMPTY_ADMIN_BADGE_COUNTS,
  formatAdminBadgeCount,
  getTotalAdminBadgeCount,
  isAuthorizedAdminRole,
} from '@/lib/admin/sectionBadges';

test('isAuthorizedAdminRole grants access strictly to ADMIN and SUPER_ADMIN', () => {
  assert.equal(isAuthorizedAdminRole('ADMIN'), true);
  assert.equal(isAuthorizedAdminRole('SUPER_ADMIN'), true);
  assert.equal(isAuthorizedAdminRole('USER'), false);
  assert.equal(isAuthorizedAdminRole('REVIEWER'), false);
  assert.equal(isAuthorizedAdminRole(null), false);
});

test('count functions accurately count only actionable requests per admin section', () => {
  assert.equal(
    countAwaitingAdminPayments([
      { status: 'AWAITING_ADMIN' },
      { status: 'AWAITING_ADMIN', expiresAt: 2000 },
      { status: 'AWAITING_ADMIN', expiresAt: 500 },
      { status: 'PENDING' },
      { status: 'VERIFIED' },
      { status: 'REJECTED' },
    ], 1000),
    2
  );

  assert.equal(
    countPendingWithdrawals([
      { status: 'PENDING' },
      { status: 'APPROVED' },
      { status: 'REJECTED' },
    ]),
    1
  );

  assert.equal(
    countActionableDisputes([
      { status: 'DISPUTED', settled: false, decisionFinalized: false },
      { status: 'ADMIN_REVIEW' },
      { status: 'NO_EVIDENCE' },
      { status: 'DISPUTED', settled: true },
      { status: 'SETTLED' },
      { status: 'PLAYING', temporaryMatchmakingOnly: true },
      { status: 'PLAYING', frozen: true },
      {
        status: 'DISPUTED',
        frozen: true,
        wrongModeReportId: 'RPT_M_1_userB',
        wrongModeDisputeOutcome: 'PENDING_ADMIN_REVIEW',
      },
      {
        status: 'DISPUTED',
        wrongModeReportId: 'RPT_M_2_userB',
        wrongModeDisputeOutcome: 'REJECTED',
      },
    ]),
    5
  );

  assert.equal(
    countPendingOneKillDisputes([
      { status: 'PENDING_ADMIN_REVIEW' },
      { status: 'INSUFFICIENT_EVIDENCE' },
      { status: 'VERIFIED' },
      { status: 'REJECTED' },
    ]),
    2
  );

  assert.equal(
    countPendingReferralWithdrawals([
      { status: 'PENDING' },
      { status: 'APPROVED' },
      { status: 'PENDING' },
    ]),
    2
  );

  assert.equal(
    countOpenSupportTickets([
      { status: 'OPEN' },
      { status: undefined },
      { status: 'RESOLVED' },
      { status: 'CLOSED' },
    ]),
    2
  );
});

test('formatAdminBadgeCount and getTotalAdminBadgeCount handle zero, normal, and 99+ overflow', () => {
  assert.equal(formatAdminBadgeCount(0), '');
  assert.equal(formatAdminBadgeCount(-3), '');
  assert.equal(formatAdminBadgeCount(7), '7');
  assert.equal(formatAdminBadgeCount(99), '99');
  assert.equal(formatAdminBadgeCount(124), '99+');

  assert.equal(getTotalAdminBadgeCount(EMPTY_ADMIN_BADGE_COUNTS), 0);
  assert.equal(
    getTotalAdminBadgeCount({
      '/admin/payments': 3,
      '/admin/withdrawals': 2,
      '/admin/disputes': 1,
      '/admin/one-kill-disputes': 4,
      '/admin/referrals': 1,
      '/admin/support': 5,
    }),
    16
  );
});
