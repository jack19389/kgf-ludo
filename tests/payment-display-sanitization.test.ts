import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getUserVisibleReferenceId,
  sanitizeUserTransactionDescription,
  sanitizeUserVisibleReportText,
} from '@/lib/payments/sanitizeTransactionDisplay';

test('sanitizeUserVisibleReportText hides internal RPT_ report IDs from user-facing notes', () => {
  assert.equal(
    sanitizeUserVisibleReportText(
      'Ludo Classic wrong-mode report (RPT_M_F207CEB9EA77_uVNeurzQLSPvraXsPBxz8i9zVF02) submitted with screenshot evidence. Match frozen pending Admin review.'
    ),
    'Ludo Classic wrong-mode report submitted with screenshot evidence. Match frozen pending Admin review.'
  );
  assert.equal(
    sanitizeUserVisibleReportText('Report RPT_M_F207CEB9EA77_uVNeurzQLSPvraXsPBxz8i9zVF02 reviewed'),
    'reviewed'
  );
  assert.equal(
    sanitizeUserVisibleReportText(null, 'Default note'),
    'Default note'
  );
});

test('sanitizeUserTransactionDescription removes legacy and inline order IDs', () => {
  assert.equal(
    sanitizeUserTransactionDescription('QR Deposit Approved (Order ORD_17DFEEB7F174)'),
    'QR Deposit Approved'
  );
  assert.equal(
    sanitizeUserTransactionDescription('QR Deposit Rejected by Admin (Order ORD_17DFEEB7F174)'),
    'QR Deposit Rejected'
  );
  assert.equal(
    sanitizeUserTransactionDescription('Deposit Reversal (Admin Undo) - Order ORD_17DFEEB7F174'),
    'Deposit Reversal'
  );
  assert.equal(
    sanitizeUserTransactionDescription('Payment ORD_ABCDEF123456 confirmed'),
    'Payment confirmed'
  );
  assert.equal(
    sanitizeUserTransactionDescription('Withdrawal Processed'),
    'Withdrawal Processed'
  );
  assert.equal(
    sanitizeUserTransactionDescription('', 'Coin Deposit'),
    'Coin Deposit'
  );
});

test('getUserVisibleReferenceId hides ORD_ payment order IDs and admin refs while keeping user withdrawal refs', () => {
  assert.equal(getUserVisibleReferenceId('ORD_17DFEEB7F174', 'coinDoc123456789'), null);
  assert.equal(getUserVisibleReferenceId(undefined, 'PAY_ORD_17DFEEB7F174'), null);
  assert.equal(getUserVisibleReferenceId('ADMIN_99887766', 'coinDoc123456789'), 'TXN_23456789');
  assert.equal(getUserVisibleReferenceId('ADMIN_99887766', 'PAY_ORD_17DFEEB7F174'), null);
  assert.equal(getUserVisibleReferenceId('withdrawReqABC123', 'withdrawReqABC123'), 'withdrawReqABC123');
});
