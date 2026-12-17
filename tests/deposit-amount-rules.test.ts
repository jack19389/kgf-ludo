import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCreateDepositClientPayload,
  computeFractionalSlotAmount,
  DEPOSIT_DRAFTS_COLLECTION,
  DEPOSIT_EXPIRY_MS,
  isDepositRequestExpired,
  isValidScreenshotUrl,
  isValidUtr,
  MIN_DEPOSIT_AMOUNT,
  normalizeUtr,
  QR_DEPOSIT_MAX_AMOUNT,
  resolveDepositMethod,
  resolveInitialDepositStatus,
  sanitizeUtrDigitsInput,
  shouldCreateAdminPaymentOnInitiate,
} from '@/lib/payments/depositRules';
import {
  cancelDepositOrder,
  createDepositOrder,
  DepositWorkflowError,
  expireDepositOrderIfNeeded,
  expireStaleDepositOrders,
  submitDepositProof,
} from '@/lib/payments/depositWorkflow';

class InMemoryDepositFirestore {
  private cols = new Map<string, Map<string, Record<string, any>>>();

  private ensureCol(name: string) {
    let col = this.cols.get(name);
    if (!col) {
      col = new Map();
      this.cols.set(name, col);
    }
    return col;
  }

  private matchesFilter(data: Record<string, any>, field: string, op: string, value: any) {
    const fieldVal = data[field];
    if (op === '==') return fieldVal === value;
    if (op === 'in' && Array.isArray(value)) return value.includes(fieldVal);
    return false;
  }

  private buildQuery(name: string, filters: Array<{ field: string; op: string; value: any }>) {
    return {
      where: (field: string, op: string, value: any) =>
        this.buildQuery(name, [...filters, { field, op, value }]),
      get: async () => {
        const col = this.ensureCol(name);
        const docs = Array.from(col.entries())
          .filter(([, data]) =>
            filters.every((f) => this.matchesFilter(data, f.field, f.op, f.value))
          )
          .map(([id, data]) => ({
            id,
            exists: true,
            data: () => ({ ...data }),
          }));
        return {
          docs,
          forEach: (cb: (doc: any) => void) => docs.forEach(cb),
        };
      },
    };
  }

  collection(name: string) {
    const col = this.ensureCol(name);
    let autoIdCounter = col.size + 1;
    const baseQuery = this.buildQuery(name, []);
    return {
      where: baseQuery.where,
      get: baseQuery.get,
      doc: (id?: string) => {
        const resolvedId = id || `AUTO_${name}_${autoIdCounter++}_${Math.random().toString(36).slice(2, 6)}`;
        return {
          collectionName: name,
          id: resolvedId,
          get: async () => {
            const data = col.get(resolvedId);
            return {
              exists: data !== undefined,
              id: resolvedId,
              data: () => (data ? { ...data } : undefined),
            };
          },
          set: async (data: Record<string, any>) => {
            col.set(resolvedId, { ...data });
          },
        };
      },
    };
  }

  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const ops: Array<() => void> = [];
    const tx = {
      get: async (ref: any) => ref.get(),
      set: (ref: any, data: Record<string, any>) => {
        ops.push(() => {
          this.ensureCol(ref.collectionName).set(ref.id, { ...data });
        });
      },
      update: (ref: any, updates: Record<string, any>) => {
        ops.push(() => {
          const col = this.ensureCol(ref.collectionName);
          const prev = col.get(ref.id);
          if (!prev) throw new Error(`Missing doc ${ref.collectionName}/${ref.id}`);
          col.set(ref.id, { ...prev, ...updates });
        });
      },
      delete: (ref: any) => {
        ops.push(() => {
          this.ensureCol(ref.collectionName).delete(ref.id);
        });
      },
    };
    const res = await fn(tx);
    for (const op of ops) op();
    return res;
  }

  getAllDocs(name: string): Record<string, any>[] {
    return Array.from(this.ensureCol(name).entries()).map(([id, data]) => ({ id, ...data }));
  }
}

async function seedDepositDb() {
  const db = new InMemoryDepositFirestore();
  await db.collection('settings').doc('platform').set({ maintenanceMode: false });
  await db.collection('settings').doc('paymentConfig').set({
    upiId: 'kgfadmin@ybl',
    payeeName: 'KGF LUDO',
    version: 3,
  });
  await db.collection('users').doc('user1').set({
    uid: 'user1',
    displayName: 'Test Player',
    phoneNumber: '9876543210',
  });
  return db;
}

test('resolveDepositMethod enforces ₹100-₹2000 QR_ONLY and above-₹2000 UPI_ID_MANUAL', () => {
  assert.equal(MIN_DEPOSIT_AMOUNT, 100);
  assert.equal(QR_DEPOSIT_MAX_AMOUNT, 2000);
  assert.equal(resolveInitialDepositStatus('QR_ONLY'), 'AWAITING_ADMIN');
  assert.equal(resolveInitialDepositStatus('UPI_ID_MANUAL'), 'PENDING');

  for (const small of [100, 500, 1000, 1500, 1999, 2000]) {
    assert.equal(resolveDepositMethod(small), 'QR_ONLY', `Expected QR_ONLY for ₹${small}`);
  }

  for (const large of [2001, 2500, 3500, 5000, 10000]) {
    assert.equal(resolveDepositMethod(large), 'UPI_ID_MANUAL', `Expected UPI_ID_MANUAL for ₹${large}`);
  }
});

test('createDepositOrder rejects deposits below minimum ₹100', async () => {
  const db = await seedDepositDb();
  for (const invalidAmount of [0, 1, 50, 99]) {
    await assert.rejects(
      () =>
        createDepositOrder(db as any, {
          userId: 'user1',
          amount: invalidAmount,
          now: 1_760_600_000_000,
        }),
      (err: any) =>
        err instanceof DepositWorkflowError &&
        err.statusCode === 400 &&
        err.message.includes('Minimum deposit amount is ₹100')
    );
  }
  assert.equal(db.getAllDocs('paymentRequests').length, 0);
});

test('buildCreateDepositClientPayload never exposes admin upiId on QR_ONLY and never emits QR on UPI_ID_MANUAL', () => {
  const qrPayload = buildCreateDepositClientPayload({
    depositMethod: 'QR_ONLY',
    orderId: 'ORD_SMALL1',
    paymentAmount: 1499.98,
    requestedCoins: 1500,
    expiresAt: Date.now() + 900000,
    qrImageUrl: 'data:image/png;base64,AAA',
    upiId: 'secretadmin@okaxis',
    payeeName: 'KGF LUDO',
    qrConfigVersion: 2,
  });

  assert.equal(qrPayload.depositMethod, 'QR_ONLY');
  assert.equal('upiId' in qrPayload, false);
  assert.equal(qrPayload.qrImageUrl, 'data:image/png;base64,AAA');

  const upiManualPayload = buildCreateDepositClientPayload({
    depositMethod: 'UPI_ID_MANUAL',
    orderId: 'ORD_LARGE1',
    paymentAmount: 3500,
    requestedCoins: 3500,
    expiresAt: Date.now() + 900000,
    qrImageUrl: null,
    upiId: 'kgfadmin@ybl',
    payeeName: 'KGF LUDO',
    qrConfigVersion: 2,
  });

  assert.equal(upiManualPayload.depositMethod, 'UPI_ID_MANUAL');
  assert.equal(upiManualPayload.upiId, 'kgfadmin@ybl');
  assert.equal(upiManualPayload.paymentAmount, 3500);
  assert.equal('qrImageUrl' in upiManualPayload, false);
});

test('computeFractionalSlotAmount prevents zero or negative amounts on ₹1 deposits', () => {
  assert.equal(computeFractionalSlotAmount(1, 1), 0.99);
  assert.equal(computeFractionalSlotAmount(1, 99), 0.01);
  assert.equal(computeFractionalSlotAmount(1, 100), null);
  assert.equal(computeFractionalSlotAmount(1, 150), null);
  assert.equal(computeFractionalSlotAmount(2000, 5), 1999.95);
});

test('UTR and screenshot validation reject non-12-digit UTRs, letters, duplicate spaces, and unsafe inputs', () => {
  assert.equal(normalizeUtr(' 4123 4567 8901 '), '412345678901');
  assert.equal(isValidUtr(normalizeUtr('412345678901')), true);
  assert.equal(isValidUtr(normalizeUtr('4123 4567 8901')), true);
  assert.equal(isValidUtr(normalizeUtr('41234567ABCD')), false);
  assert.equal(isValidUtr(normalizeUtr('12345678901')), false);
  assert.equal(isValidUtr(normalizeUtr('1234567890123')), false);
  assert.equal(isValidUtr(normalizeUtr('UTR-2026_991')), false);
  assert.equal(isValidUtr(normalizeUtr('')), false);

  assert.equal(sanitizeUtrDigitsInput('41a23-4567 890199'), '412345678901');

  assert.equal(isValidScreenshotUrl('https://res.cloudinary.com/demo/image/upload/v1/proof.png'), true);
  assert.equal(isValidScreenshotUrl('http://insecure.example/proof.png'), false);
  assert.equal(isValidScreenshotUrl('javascript:alert(1)'), false);
  assert.equal(isValidScreenshotUrl(''), false);
});

test('<= ₹2,000 QR_ONLY sends request to admin immediately on create', async () => {
  assert.equal(shouldCreateAdminPaymentOnInitiate('QR_ONLY'), true);
  assert.equal(shouldCreateAdminPaymentOnInitiate('UPI_ID_MANUAL'), false);

  const db = await seedDepositDb();
  const created = await createDepositOrder(db as any, {
    userId: 'user1',
    amount: 2000,
    orderId: 'ORD_QR_2000',
    now: 1_760_600_000_000,
    generateQrDataUrl: async () => 'data:image/png;base64,QR2000',
  });

  assert.equal(created.depositMethod, 'QR_ONLY');
  assert.equal('upiId' in created, false);
  assert.equal(db.getAllDocs('paymentRequests').length, 1);
  assert.equal(db.getAllDocs(DEPOSIT_DRAFTS_COLLECTION).length, 0);
  const reqDoc = db.getAllDocs('paymentRequests')[0];
  assert.equal(reqDoc.status, 'AWAITING_ADMIN');
  assert.equal(reqDoc.requestedCoins, 2000);
});

test('> ₹2,000 UPI_ID_MANUAL stays invisible to admin until Submit Deposit Request is tapped', async () => {
  const db = await seedDepositDb();
  const now = 1_760_600_000_000;

  // Step 1: User initiates > ₹2,000 deposit -> returns locked UPI ID details, creates ZERO paymentRequests
  const initiated = await createDepositOrder(db as any, {
    userId: 'user1',
    amount: 2500,
    orderId: 'ORD_MANUAL_2500',
    now,
  });

  assert.equal(initiated.depositMethod, 'UPI_ID_MANUAL');
  assert.equal(initiated.upiId, 'kgfadmin@ybl');
  assert.equal(initiated.paymentAmount, 2500);
  assert.equal(db.getAllDocs('paymentRequests').length, 0);
  assert.equal(db.getAllDocs(DEPOSIT_DRAFTS_COLLECTION).length, 1);

  // Submitting without valid screenshot or 12-digit UTR must fail without touching paymentRequests
  await assert.rejects(
    () =>
      submitDepositProof(db as any, {
        userId: 'user1',
        orderId: 'ORD_MANUAL_2500',
        utr: '1234',
        screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/proof.png',
        now: now + 5000,
      }),
    (err: any) => err instanceof DepositWorkflowError && err.statusCode === 400
  );
  assert.equal(db.getAllDocs('paymentRequests').length, 0);

  // Step 2: User taps "Submit Deposit Request" with valid screenshot + 12-digit UTR -> now enters admin queue as AWAITING_ADMIN
  const submitted = await submitDepositProof(db as any, {
    userId: 'user1',
    orderId: 'ORD_MANUAL_2500',
    utr: '4123 4567 8901',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/v1/proof2500.png',
    now: now + 10_000,
  });

  assert.equal(submitted.success, true);
  assert.equal(db.getAllDocs(DEPOSIT_DRAFTS_COLLECTION).length, 0);
  assert.equal(db.getAllDocs('paymentRequests').length, 1);
  const adminReq = db.getAllDocs('paymentRequests')[0];
  assert.equal(adminReq.status, 'AWAITING_ADMIN');
  assert.equal(adminReq.requestedCoins, 2500);
  assert.equal(adminReq.utrNormalized, '412345678901');
  assert.equal(adminReq.screenshotUrl, 'https://res.cloudinary.com/demo/image/upload/v1/proof2500.png');

  // Re-submitting same orderId or reusing same UTR on another >₹2,000 order must reject cleanly
  await createDepositOrder(db as any, {
    userId: 'user1',
    amount: 3500,
    orderId: 'ORD_MANUAL_3500',
    now: now + 20_000,
  });
  await assert.rejects(
    () =>
      submitDepositProof(db as any, {
        userId: 'user1',
        orderId: 'ORD_MANUAL_3500',
        utr: '412345678901',
        screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/v1/proof3500.png',
        now: now + 25_000,
      }),
    (err: any) => err instanceof DepositWorkflowError && err.message.includes('already been submitted')
  );

  // Cancelling an unsubmitted > ₹2,000 draft deletes it with ZERO paymentRequests ever sent to admin
  const cancelled = await cancelDepositOrder(db as any, {
    userId: 'user1',
    orderId: 'ORD_MANUAL_3500',
    now: now + 30_000,
  });
  assert.equal(cancelled.success, true);
  assert.equal(db.getAllDocs(DEPOSIT_DRAFTS_COLLECTION).length, 0);
  assert.equal(db.getAllDocs('paymentRequests').length, 1);
});

test('auto-cancels unverified/unrejected QR_ONLY & UPI_ID_MANUAL deposits after 15 mins without touching VERIFIED/REJECTED', async () => {
  const db = await seedDepositDb();
  const baseNow = 1_760_700_000_000;

  // 1. Create QR_ONLY deposit (₹500) -> enters AWAITING_ADMIN at baseNow
  await createDepositOrder(db as any, {
    userId: 'user1',
    amount: 500,
    orderId: 'ORD_EXP_QR',
    now: baseNow,
    generateQrDataUrl: async () => 'data:image/png;base64,QR500',
  });

  // 2. Create >₹2,000 draft (₹3,000) and submit proof 2 mins later -> AWAITING_ADMIN expires at baseNow + 2m + 15m
  await createDepositOrder(db as any, {
    userId: 'user1',
    amount: 3000,
    orderId: 'ORD_EXP_UPI',
    now: baseNow,
  });
  await submitDepositProof(db as any, {
    userId: 'user1',
    orderId: 'ORD_EXP_UPI',
    utr: '998877665544',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/v1/proof3000.png',
    now: baseNow + 2 * 60 * 1000,
  });

  // 3. Create unsubmitted stale draft (> ₹2,000) and already VERIFIED request
  await createDepositOrder(db as any, {
    userId: 'user1',
    amount: 2500,
    orderId: 'ORD_STALE_DRAFT',
    now: baseNow,
  });
  await db.collection('paymentRequests').doc('ORD_ALREADY_VERIFIED').set({
    orderId: 'ORD_ALREADY_VERIFIED',
    userId: 'user1',
    requestedCoins: 1000,
    paymentAmount: 999.99,
    depositMethod: 'QR_ONLY',
    status: 'VERIFIED',
    expiresAt: baseNow + DEPOSIT_EXPIRY_MS,
  });

  // Before 15 mins (at +14m 59s): nothing expires
  const earlySweep = await expireStaleDepositOrders(db as any, {
    now: baseNow + DEPOSIT_EXPIRY_MS - 1000,
  });
  assert.deepEqual(earlySweep.cancelledOrderIds, []);
  assert.deepEqual(earlySweep.deletedDraftIds, []);

  // At +15m 00s: QR_ONLY & stale draft expire; UPI_ID_MANUAL still has 2m remaining!
  const fifteenMinSweep = await expireStaleDepositOrders(db as any, {
    now: baseNow + DEPOSIT_EXPIRY_MS,
  });
  assert.deepEqual(fifteenMinSweep.cancelledOrderIds, ['ORD_EXP_QR']);
  assert.deepEqual(fifteenMinSweep.deletedDraftIds, ['ORD_STALE_DRAFT']);

  const qrDoc = (await db.collection('paymentRequests').doc('ORD_EXP_QR').get()).data()!;
  assert.equal(qrDoc.status, 'CANCELLED');
  assert.equal(qrDoc.autoCancelled, true);
  assert.equal(qrDoc.qrStatus, 'EXPIRED');
  assert.equal(db.getAllDocs('activePaymentAmounts').length, 0);

  const upiStillActive = (await db.collection('paymentRequests').doc('ORD_EXP_UPI').get()).data()!;
  assert.equal(upiStillActive.status, 'AWAITING_ADMIN');
  assert.equal(isDepositRequestExpired(upiStillActive, baseNow + DEPOSIT_EXPIRY_MS), false);

  // At +17m 00s: UPI_ID_MANUAL also auto-cancels! VERIFIED stays VERIFIED.
  const seventeenMinSweep = await expireStaleDepositOrders(db as any, {
    now: baseNow + 2 * 60 * 1000 + DEPOSIT_EXPIRY_MS,
  });
  assert.deepEqual(seventeenMinSweep.cancelledOrderIds, ['ORD_EXP_UPI']);

  const upiDoc = (await db.collection('paymentRequests').doc('ORD_EXP_UPI').get()).data()!;
  assert.equal(upiDoc.status, 'CANCELLED');
  assert.equal(upiDoc.autoCancelled, true);

  const utrDoc = (await db.collection('usedPaymentUtrs').doc('998877665544').get()).data()!;
  assert.equal(utrDoc.status, 'CANCELLED');

  const verifiedDoc = (await db.collection('paymentRequests').doc('ORD_ALREADY_VERIFIED').get()).data()!;
  assert.equal(verifiedDoc.status, 'VERIFIED');

  // Notifications created once per auto-cancelled request (idempotent re-run adds none)
  assert.equal(db.getAllDocs('notifications').length, 2);
  const idempotentRes = await expireDepositOrderIfNeeded(
    db as any,
    'ORD_EXP_QR',
    baseNow + 20 * 60 * 1000
  );
  assert.equal(idempotentRes.expired, true);
  assert.equal(idempotentRes.cancelledNow, false);
  assert.equal(db.getAllDocs('notifications').length, 2);
});
