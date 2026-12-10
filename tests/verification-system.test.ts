import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  EVIDENCE_WINDOW_MS,
  MATCH_STATUSES,
  doesMatchBlockNewGameForUser,
  isPublicGameActiveForUser,
  validateLudoRoomCode,
} from '@/lib/matches/constants';
import {
  analyzeOcrText,
  buildEvidenceAntiFraudReport,
  inspectImageBuffer,
} from '@/lib/matches/antifraud';
import {
  declareMatchWinnerOrResolveDispute,
  finalizeEvidenceSubmission,
  MatchVerificationError,
  startResultSubmissionTimer,
  submitMatchEvidence,
} from '@/lib/matches/verification';

/**
 * Faithful transactional in-memory Firestore simulator with serializable optimistic
 * concurrency control (mutex + queued transactions + dot-path update support) so
 * concurrent race-condition tests behave accurately like production Firestore.
 */
class InMemoryFirestore {
  collections: Map<string, Map<string, Record<string, any>>> = new Map();
  private txChain: Promise<any> = Promise.resolve();
  private autoIdCounter = 0;

  private ensureCol(name: string) {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  private nextId(prefix = 'doc') {
    this.autoIdCounter += 1;
    return `${prefix}_${this.autoIdCounter}`;
  }

  private assertNoUndefined(val: any, path = 'root'): void {
    if (val === undefined) {
      throw new Error(`Value for argument "data" is not a valid Firestore document. Cannot use "undefined" as a Firestore value (found in field "${path}").`);
    }
    if (val === null || typeof val !== 'object') return;
    if (Array.isArray(val)) {
      val.forEach((item, idx) => this.assertNoUndefined(item, `${path}[${idx}]`));
      return;
    }
    for (const [k, v] of Object.entries(val)) {
      this.assertNoUndefined(v, path === 'root' ? k : `${path}.${k}`);
    }
  }

  private deepClone<T>(val: T): T {
    this.assertNoUndefined(val);
    return JSON.parse(JSON.stringify(val));
  }

  private applyDotUpdate(target: Record<string, any>, updates: Record<string, any>) {
    this.assertNoUndefined(updates);
    const out = this.deepClone(target);
    for (const [k, v] of Object.entries(updates)) {
      if (k.includes('.')) {
        const parts = k.split('.');
        let cursor: any = out;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!cursor[parts[i]] || typeof cursor[parts[i]] !== 'object') {
            cursor[parts[i]] = {};
          }
          cursor = cursor[parts[i]];
        }
        cursor[parts[parts.length - 1]] = this.deepClone(v);
      } else {
        out[k] = this.deepClone(v);
      }
    }
    return out;
  }

  collection(name: string): any {
    const col = this.ensureCol(name);
    const makeDocRef = (id?: string) => {
      const docId = id || this.nextId(name.slice(0, 4));
      return {
        id: docId,
        path: `${name}/${docId}`,
        collectionName: name,
        get: async () => {
          const data = col.get(docId);
          return {
            exists: Boolean(data),
            id: docId,
            data: () => (data ? this.deepClone(data) : undefined),
          };
        },
        set: async (data: Record<string, any>, opts?: { merge?: boolean }) => {
          const prev = col.get(docId) || {};
          const next = opts?.merge ? { ...prev, ...this.deepClone(data) } : this.deepClone(data);
          col.set(docId, next);
        },
        update: async (updates: Record<string, any>) => {
          const prev = col.get(docId);
          if (!prev) throw new Error(`Missing document ${name}/${docId}`);
          col.set(docId, this.applyDotUpdate(prev, updates));
        },
      };
    };

    return {
      doc: (id?: string) => makeDocRef(id),
      _colMap: col,
    };
  }

  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const run = this.txChain.then(async () => {
      // Snapshot-and-stage commit model enforcing reads before writes
      let wrote = false;
      const pendingOps: Array<() => void> = [];

      const tx = {
        get: async (ref: any) => {
          if (wrote) {
            throw new Error('FIRESTORE_ORDER_VIOLATION: transaction.get called after writes!');
          }
          return await ref.get();
        },
        set: (ref: any, data: Record<string, any>, opts?: { merge?: boolean }) => {
          wrote = true;
          pendingOps.push(() => {
            const col = this.ensureCol(ref.collectionName);
            const prev = col.get(ref.id) || {};
            const cloned = this.deepClone(data);
            const next = opts?.merge ? { ...prev, ...cloned } : cloned;
            col.set(ref.id, next);
          });
        },
        update: (ref: any, updates: Record<string, any>) => {
          wrote = true;
          pendingOps.push(() => {
            const col = this.ensureCol(ref.collectionName);
            const prev = col.get(ref.id);
            if (!prev) throw new Error(`Missing document ${ref.path}`);
            col.set(ref.id, this.applyDotUpdate(prev, updates));
          });
        },
      };

      const res = await fn(tx);
      for (const op of pendingOps) op();
      return res;
    });

    this.txChain = run.catch(() => { });
    return run;
  }

  getAllDocs(collectionName: string): Record<string, any>[] {
    const col = this.ensureCol(collectionName);
    return Array.from(col.entries()).map(([id, data]) => ({ id, ...this.deepClone(data) }));
  }
}

function makeFakePng(width = 720, height = 1280, extraText = ''): Buffer {
  // Valid PNG signature + IHDR chunk + optional tEXt metadata chunk + filler bytes >= 1.5KB
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrLen = Buffer.alloc(4);
  ihdrLen.writeUInt32BE(13, 0);
  const ihdrType = Buffer.from('IHDR', 'ascii');
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // RGBA
  const ihdrCrc = Buffer.alloc(4);

  const paddingText = `${extraText}_${crypto.randomBytes(16).toString('hex')}`;
  const textPayload = Buffer.from(`Software\0${paddingText}${'A'.repeat(1400)}`, 'latin1');
  const textLen = Buffer.alloc(4);
  textLen.writeUInt32BE(textPayload.length, 0);
  const textType = Buffer.from('tEXt', 'ascii');
  const textCrc = Buffer.alloc(4);

  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, ihdrCrc, textLen, textType, textPayload, textCrc]);
}

async function seedMatchFixture(autoSettleMode: 'ADMIN_REVIEW' | 'AUTO_SETTLE' = 'ADMIN_REVIEW') {
  const db = new InMemoryFirestore();
  const baseTime = 1_750_000_000_000;

  await db.collection('settings').doc('platform').set({
    feeConfig: {
      feeMode: 'tiered',
      defaultFeePercent: 10,
      highStakesFeePercent: 6,
      highStakesThreshold: 500,
    },
    resultVerification: { autoSettleMode },
  });

  await db.collection('settings').doc('referrals').set({
    enabled: true,
    commissionPercentage: 2,
    minWithdrawal: 100,
  });

  await db.collection('users').doc('admin_1').set({
    uid: 'admin_1',
    displayName: 'Super Admin',
    role: 'SUPER_ADMIN',
    balance: 0,
    lockedBalance: 0,
  });

  await db.collection('users').doc('referrer_1').set({
    uid: 'referrer_1',
    displayName: 'Referrer King',
    role: 'USER',
    balance: 0,
    lockedBalance: 0,
  });

  await db.collection('users').doc('player_a').set({
    uid: 'player_a',
    displayName: 'Player Alpha',
    role: 'USER',
    balance: 500,
    lockedBalance: 500,
  });

  await db.collection('users').doc('player_b').set({
    uid: 'player_b',
    displayName: 'Player Beta',
    role: 'USER',
    balance: 500,
    lockedBalance: 500,
  });

  await db.collection('referrals').doc('player_a').set({
    id: 'player_a',
    referrerId: 'referrer_1',
    referrerCode: 'KGF12345',
    referredUserId: 'player_a',
    status: 'ACTIVE',
    matchesPlayed: 0,
    totalWinningsProfit: 0,
    totalCommissionGenerated: 0,
    createdAt: baseTime - 50000,
  });

  await db.collection('matches').doc('M_500TEST').set({
    matchId: 'M_500TEST',
    playerA: 'player_a',
    playerAName: 'Player Alpha',
    playerB: 'player_b',
    playerBName: 'Player Beta',
    entryAmount: 500,
    poolAmount: 1000,
    platformFee: 100,
    winnerPrize: 900,
    roomCode: '12345678',
    status: MATCH_STATUSES.PLAYING,
    settled: false,
    createdAt: baseTime,
  });

  return { db, baseTime };
}

test('Room code validator accepts 6-8 digits and rejects invalid formats', () => {
  assert.equal(validateLudoRoomCode('123456').valid, true);
  assert.equal(validateLudoRoomCode('12345678').valid, true);
  assert.equal(validateLudoRoomCode('12345').valid, false);
  assert.equal(validateLudoRoomCode('12AB567').valid, false);
});

test('Anti-fraud inspects image headers, rejects fake files, detects Photoshop/duplicate hash & OCR mismatch', () => {
  const fakePayload = Buffer.from('not really a png image at all ' + 'x'.repeat(2000));
  const invalidRes = inspectImageBuffer(fakePayload);
  assert.equal(invalidRes.valid, false);

  const editedPng = makeFakePng(720, 1280, 'Adobe Photoshop CC');
  const editedRes = inspectImageBuffer(editedPng);
  assert.equal(editedRes.valid, true);
  assert.equal(editedRes.mimeType, 'image/png');
  assert.equal(editedRes.width, 720);
  assert.equal(editedRes.height, 1280);
  assert.ok(editedRes.flags.some((f) => f.code === 'EDITED_SOFTWARE_SIGNATURE'));

  const ocr = analyzeOcrText({
    text: 'Room 99998888 Defeat You Lost Better Luck',
    roomCode: '12345678',
    playerAName: 'Player Alpha',
    claimedOutcome: 'WON',
  });
  assert.equal(ocr.roomCodeMatched, false);
  assert.ok(ocr.flags.some((f) => f.code === 'ROOM_CODE_MISMATCH'));
  assert.ok(ocr.flags.some((f) => f.code === 'OCR_OUTCOME_CONTRADICTION'));

  const report = buildEvidenceAntiFraudReport({
    metadata: editedRes,
    ocr,
    duplicateHashMatchIds: ['M_OLD1'],
    sameMatchDuplicateHash: false,
    uploaderDisputeCount: 2,
  });
  assert.equal(report.riskLevel, 'HIGH');
  assert.ok(report.flags.some((f) => f.code === 'DUPLICATE_HASH_PREVIOUSLY_USED'));
  assert.ok(report.flags.some((f) => f.code === 'FREQUENT_DISPUTE_PLAYER'));
});

test('Synchronized 7-min timer starts once cleanly and rejects non-participants', async () => {
  const { db, baseTime } = await seedMatchFixture();
  assert.equal(EVIDENCE_WINDOW_MS, 7 * 60 * 1000);

  await assert.rejects(
    () =>
      startResultSubmissionTimer(db as any, {
        matchId: 'M_500TEST',
        callerId: 'intruder_uid',
        now: baseTime + 1000,
      }),
    (err: any) => err instanceof MatchVerificationError && err.statusCode === 403
  );

  const first = await startResultSubmissionTimer(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_a',
    now: baseTime + 1000,
  });
  assert.equal(first.status, MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN);
  assert.equal(first.evidenceDeadlineAt, baseTime + 1000 + EVIDENCE_WINDOW_MS);

  // Second call by Player B does NOT reset deadline
  const second = await startResultSubmissionTimer(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_b',
    now: baseTime + 60_000,
  });
  assert.equal(second.alreadyStarted, true);
  assert.equal(second.evidenceDeadlineAt, first.evidenceDeadlineAt);
});

test('Duplicate submission is blocked; simultaneous both-player uploads trigger DISPUTED cleanly with zero coin release', async () => {
  const { db, baseTime } = await seedMatchFixture();
  await startResultSubmissionTimer(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_a',
    now: baseTime,
  });

  // Player A and Player B upload concurrently
  const [resA, resB] = await Promise.all([
    submitMatchEvidence(db as any, {
      matchId: 'M_500TEST',
      callerId: 'player_a',
      screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/a.png',
      cloudinaryPublicId: 'kgf_ludo/match_proofs/a',
      fileHash: 'hash_player_a_unique',
      mimeType: 'image/png',
      byteSize: 2048,
      width: 720,
      height: 1280,
      claimedOutcome: 'WON',
      now: baseTime + 10_000,
    }),
    submitMatchEvidence(db as any, {
      matchId: 'M_500TEST',
      callerId: 'player_b',
      screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/b.png',
      cloudinaryPublicId: 'kgf_ludo/match_proofs/b',
      fileHash: 'hash_player_b_unique',
      mimeType: 'image/png',
      byteSize: 2048,
      width: 720,
      height: 1280,
      claimedOutcome: 'WON',
      now: baseTime + 10_050,
    }),
  ]);

  assert.equal(resA.status, MATCH_STATUSES.AWAITING_DEADLINE);
  assert.equal(resB.status, MATCH_STATUSES.DISPUTED);
  assert.equal(resB.bothSubmitted, true);

  // Balances remain locked & uncredited
  const playerADoc = await db.collection('users').doc('player_a').get();
  const playerBDoc = await db.collection('users').doc('player_b').get();
  assert.equal(playerADoc.data().balance, 500);
  assert.equal(playerBDoc.data().balance, 500);
  assert.equal(db.getAllDocs('settlements').length, 0);

  // Attempt duplicate re-upload by Player A -> blocked unless Admin requests additional evidence
  await assert.rejects(
    () =>
      submitMatchEvidence(db as any, {
        matchId: 'M_500TEST',
        callerId: 'player_a',
        screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/a2.png',
        cloudinaryPublicId: 'kgf_ludo/match_proofs/a2',
        fileHash: 'hash_player_a_2',
        mimeType: 'image/png',
        byteSize: 2048,
        width: 720,
        height: 1280,
        claimedOutcome: 'WON',
        now: baseTime + 20_000,
      }),
    (err: any) => err instanceof MatchVerificationError && err.code === 'EVIDENCE_LOCKED'
  );
});

test('Timer expiration Case 1 (ADMIN_REVIEW default) selects provisional winner without releasing coins until Admin approves', async () => {
  const { db, baseTime } = await seedMatchFixture('ADMIN_REVIEW');
  await startResultSubmissionTimer(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_a',
    now: baseTime,
  });

  await submitMatchEvidence(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_a',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/a.png',
    cloudinaryPublicId: 'kgf_ludo/match_proofs/a',
    fileHash: 'hash_a_only',
    mimeType: 'image/png',
    byteSize: 2048,
    width: 720,
    height: 1280,
    claimedOutcome: 'WON',
    now: baseTime + 5000,
  });

  // Cannot finalize before 7 minutes pass
  const early = await finalizeEvidenceSubmission(db as any, {
    matchId: 'M_500TEST',
    now: baseTime + 6 * 60 * 1000,
  });
  assert.equal(early.pendingDeadline, true);

  // Expired -> provisional winner + ADMIN_REVIEW
  const expired = await finalizeEvidenceSubmission(db as any, {
    matchId: 'M_500TEST',
    now: baseTime + EVIDENCE_WINDOW_MS + 1000,
  });
  assert.equal(expired.status, MATCH_STATUSES.ADMIN_REVIEW);
  assert.equal(expired.decisionReason, 'ONLY_PLAYER_A_SUBMITTED');
  assert.equal(expired.provisionalWinner, 'player_a');
  assert.equal((await db.collection('users').doc('player_a').get()).data().balance, 500);

  // Admin approves winner -> 500 + 500 => 900 prize, 100 fee, + referral commission (2% of 400 extra profit = 8)
  const adminRes = await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_500TEST',
    adminId: 'admin_1',
    action: 'PLAYER_A_WIN',
    reason: 'Approved sole screenshot proof after deadline',
    now: baseTime + EVIDENCE_WINDOW_MS + 5000,
  });
  assert.equal(adminRes.settlement?.prizeAmount, 900);
  assert.equal((await db.collection('users').doc('player_a').get()).data().balance, 1400);
  assert.equal((await db.collection('users').doc('player_a').get()).data().lockedBalance, 0);
  assert.equal((await db.collection('users').doc('player_b').get()).data().lockedBalance, 0);
  assert.equal((await db.collection('referralWallets').doc('referrer_1').get()).data().availableBalance, 8);
});

test('Timer expiration Case 2 (AUTO_SETTLE) settles sole Player B automatically once & blocks duplicate settlements', async () => {
  const { db, baseTime } = await seedMatchFixture('AUTO_SETTLE');
  await startResultSubmissionTimer(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_a',
    now: baseTime,
  });

  await submitMatchEvidence(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_b',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/b.png',
    cloudinaryPublicId: 'kgf_ludo/match_proofs/b',
    fileHash: 'hash_b_only',
    mimeType: 'image/png',
    byteSize: 2048,
    width: 720,
    height: 1280,
    claimedOutcome: 'WON',
    now: baseTime + 5000,
  });

  // Concurrent finalization race storm
  const [f1, f2, f3] = await Promise.all([
    finalizeEvidenceSubmission(db as any, {
      matchId: 'M_500TEST',
      now: baseTime + EVIDENCE_WINDOW_MS + 100,
    }),
    finalizeEvidenceSubmission(db as any, {
      matchId: 'M_500TEST',
      now: baseTime + EVIDENCE_WINDOW_MS + 100,
    }),
    finalizeEvidenceSubmission(db as any, {
      matchId: 'M_500TEST',
      now: baseTime + EVIDENCE_WINDOW_MS + 100,
    }),
  ]);

  assert.equal(f1.status, MATCH_STATUSES.SETTLED);
  assert.equal(f2.alreadyFinalized, true);
  assert.equal(f3.alreadyFinalized, true);

  // Player B credited ONCE: 500 + 900 = 1400
  const playerB = await db.collection('users').doc('player_b').get();
  assert.equal(playerB.data().balance, 1400);
  assert.equal(db.getAllDocs('settlements').length, 1);

  // Subsequent admin win resolution attempt must fail cleanly (already finalized)
  await assert.rejects(
    () =>
      declareMatchWinnerOrResolveDispute(db as any, {
        matchId: 'M_500TEST',
        adminId: 'admin_1',
        action: 'PLAYER_A_WIN',
        reason: 'Attempt duplicate settlement',
      }),
    (err: any) => err instanceof MatchVerificationError && err.code === 'ALREADY_FINALIZED'
  );
});

test('Timer expiration Case 4 sets NO_EVIDENCE with zero payouts and Admin controls Draw / Reject / Request Additional Evidence / Freeze work', async () => {
  const { db, baseTime } = await seedMatchFixture('ADMIN_REVIEW');
  await startResultSubmissionTimer(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_a',
    now: baseTime,
  });

  // Freeze blocks finalization cleanly
  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_500TEST',
    adminId: 'admin_1',
    action: 'FREEZE_MATCH',
    reason: 'Suspicious account activity freeze',
    now: baseTime + 20_000,
  });
  const frozenFinalize = await finalizeEvidenceSubmission(db as any, {
    matchId: 'M_500TEST',
    now: baseTime + EVIDENCE_WINDOW_MS + 500,
  });
  assert.equal(frozenFinalize.frozen, true);

  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_500TEST',
    adminId: 'admin_1',
    action: 'UNFREEZE_MATCH',
    reason: 'Freeze cleared',
    now: baseTime + EVIDENCE_WINDOW_MS + 600,
  });

  // Expired with zero evidence -> NO_EVIDENCE
  const noEv = await finalizeEvidenceSubmission(db as any, {
    matchId: 'M_500TEST',
    now: baseTime + EVIDENCE_WINDOW_MS + 1000,
  });
  assert.equal(noEv.status, MATCH_STATUSES.NO_EVIDENCE);
  assert.equal(db.getAllDocs('settlements').length, 0);

  // Request additional evidence reopens upload window cleanly
  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_500TEST',
    adminId: 'admin_1',
    action: 'REQUEST_ADDITIONAL_EVIDENCE',
    reason: 'Players contacted to upload final room screenshot',
    extensionMinutes: 15,
    now: baseTime + EVIDENCE_WINDOW_MS + 2000,
  });

  // Admin Draw returns 500 to both
  const drawRes = await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_500TEST',
    adminId: 'admin_1',
    action: 'DRAW',
    reason: 'Inconclusive match declared draw',
    now: baseTime + EVIDENCE_WINDOW_MS + 5000,
  });
  assert.equal(drawRes.settlement?.status, MATCH_STATUSES.SETTLED);
  assert.equal((await db.collection('users').doc('player_a').get()).data().balance, 1000);
  assert.equal((await db.collection('users').doc('player_b').get()).data().balance, 1000);

  // Separate match test for REJECT_BOTH claims
  await db.collection('users').doc('player_a').update({ balance: 500, lockedBalance: 500 });
  await db.collection('users').doc('player_b').update({ balance: 500, lockedBalance: 500 });
  await db.collection('matches').doc('M_REJECT').set({
    matchId: 'M_REJECT',
    playerA: 'player_a',
    playerB: 'player_b',
    entryAmount: 500,
    poolAmount: 1000,
    platformFee: 100,
    winnerPrize: 900,
    roomCode: '87654321',
    status: MATCH_STATUSES.DISPUTED,
    settled: false,
    createdAt: baseTime,
  });

  const rejectRes = await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_REJECT',
    adminId: 'admin_1',
    action: 'REJECT_BOTH',
    reason: 'Edited screenshots detected for both claims',
    now: baseTime + 50_000,
  });
  assert.equal(rejectRes.settlement?.status, MATCH_STATUSES.REJECTED);
  assert.equal((await db.collection('users').doc('player_a').get()).data().balance, 500);
  assert.equal((await db.collection('users').doc('player_a').get()).data().lockedBalance, 0);
  assert.equal((await db.collection('users').doc('player_b').get()).data().balance, 500);
  assert.equal((await db.collection('users').doc('player_b').get()).data().lockedBalance, 0);
});

test('Same-match identical hash & cross-match duplicate hash are flagged HIGH, non-admin resolve & blank reason rejected', async () => {
  const { db, baseTime } = await seedMatchFixture('ADMIN_REVIEW');
  await startResultSubmissionTimer(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_a',
    now: baseTime,
  });

  // Pre-seed previous hash occurrence from another match
  await db.collection('evidenceHashes').doc('shared_hash_999').set({
    fileHash: 'shared_hash_999',
    matchIds: ['M_LEGACY_1'],
    uploaderIds: ['player_a'],
    firstSeenAt: baseTime - 100000,
    lastSeenAt: baseTime - 100000,
  });

  const subA = await submitMatchEvidence(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_a',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/shared.png',
    cloudinaryPublicId: 'kgf_ludo/match_proofs/shared_a',
    fileHash: 'shared_hash_999',
    mimeType: 'image/png',
    byteSize: 2048,
    width: 720,
    height: 1280,
    claimedOutcome: 'WON',
    now: baseTime + 5000,
  });

  assert.equal(subA.antiFraudReport.riskLevel, 'HIGH');
  assert.ok(subA.antiFraudReport.duplicateHashMatchIds.includes('M_LEGACY_1'));
  assert.ok(subA.antiFraudReport.flags.some((f) => f.code === 'DUPLICATE_HASH_PREVIOUSLY_USED'));

  // Player B submits identical hash -> SAME_MATCH duplicate HIGH flag + DISPUTED
  const subB = await submitMatchEvidence(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_b',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/shared_b.png',
    cloudinaryPublicId: 'kgf_ludo/match_proofs/shared_b',
    fileHash: 'shared_hash_999',
    mimeType: 'image/png',
    byteSize: 2048,
    width: 720,
    height: 1280,
    claimedOutcome: 'WON',
    now: baseTime + 6000,
  });

  assert.equal(subB.status, MATCH_STATUSES.DISPUTED);
  assert.equal(subB.antiFraudReport.sameMatchDuplicateHash, true);
  assert.ok(subB.antiFraudReport.flags.some((f) => f.code === 'IDENTICAL_HASH_IN_SAME_MATCH'));

  // Admin decision without reason -> rejected
  await assert.rejects(
    () =>
      declareMatchWinnerOrResolveDispute(db as any, {
        matchId: 'M_500TEST',
        adminId: 'admin_1',
        action: 'PLAYER_A_WIN',
        reason: '',
      }),
    (err: any) => err instanceof MatchVerificationError && err.code === 'REASON_REQUIRED'
  );

  // Regular player attempting admin resolution -> 403 UNAUTHORIZED
  await assert.rejects(
    () =>
      declareMatchWinnerOrResolveDispute(db as any, {
        matchId: 'M_500TEST',
        adminId: 'player_a',
        action: 'PLAYER_A_WIN',
        reason: 'Self-approve test',
      }),
    (err: any) => err instanceof MatchVerificationError && err.statusCode === 403
  );

  // Admin requests additional evidence -> auditable correction succeeds without wiping original trail
  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_500TEST',
    adminId: 'admin_1',
    action: 'REQUEST_ADDITIONAL_EVIDENCE',
    reason: 'Both uploaded identical image, please upload uncropped proof',
    extensionMinutes: 15,
    now: baseTime + 10_000,
  });

  const corrA = await submitMatchEvidence(db as any, {
    matchId: 'M_500TEST',
    callerId: 'player_a',
    screenshotUrl: 'https://res.cloudinary.com/demo/image/upload/corr_a.png',
    cloudinaryPublicId: 'kgf_ludo/match_proofs/corr_a',
    fileHash: 'corrected_unique_a',
    mimeType: 'image/png',
    byteSize: 4096,
    width: 720,
    height: 1280,
    claimedOutcome: 'WON',
    correctionReason: 'Uploaded fresh room result screenshot',
    now: baseTime + 12_000,
  });

  assert.equal(corrA.status, MATCH_STATUSES.DISPUTED);
  const matchSnap = await db.collection('matches').doc('M_500TEST').get();
  assert.equal(matchSnap.data().evidenceCorrectionHistory.length, 1);
  assert.ok(db.getAllDocs('auditLogs').some((a) => a.action === 'EVIDENCE_CORRECTION_SUBMITTED'));
});

test('Dashboard My Games helper excludes inactive/cancelled/expired/settled games and backend syncs publicGames on settlement', async () => {
  const now = 1_700_000_000_000;

  assert.equal(
    isPublicGameActiveForUser({ status: 'WAITING', expiresAt: now + 60_000 }, null, now),
    true
  );
  assert.equal(
    isPublicGameActiveForUser({ status: 'WAITING', expiresAt: now - 1000 }, null, now),
    false
  );
  assert.equal(
    isPublicGameActiveForUser({ status: 'CANCELLED' }, null, now),
    false
  );
  assert.equal(
    isPublicGameActiveForUser({ status: 'EXPIRED' }, null, now),
    false
  );
  assert.equal(
    isPublicGameActiveForUser({ status: 'MATCH_READY', matchId: 'M1' }, null, now),
    false
  );
  assert.equal(
    isPublicGameActiveForUser(
      { status: 'MATCH_READY', matchId: 'M1' },
      { status: MATCH_STATUSES.WAITING_FOR_ROOM_CODE, settled: false },
      now
    ),
    true
  );
  assert.equal(
    isPublicGameActiveForUser(
      { status: 'MATCH_READY', matchId: 'M1' },
      { status: MATCH_STATUSES.SETTLED, settled: true },
      now
    ),
    false
  );
  assert.equal(
    isPublicGameActiveForUser(
      { status: 'MATCH_READY', matchId: 'M1' },
      { status: MATCH_STATUSES.DISPUTED, decisionFinalized: true },
      now
    ),
    false
  );

  // Also verify backend settlement syncs linked publicGames doc
  const { db, baseTime } = await seedMatchFixture('AUTO_SETTLE');
  await db.collection('publicGames').doc('G_SYNC_TEST').set({
    gameId: 'G_SYNC_TEST',
    creatorId: 'player_a',
    status: MATCH_STATUSES.MATCH_READY,
    matchId: 'M_500TEST',
    coinsLocked: true,
    createdAt: baseTime,
  });
  await db.collection('matches').doc('M_500TEST').update({ publicGameId: 'G_SYNC_TEST' });

  await declareMatchWinnerOrResolveDispute(db as any, {
    matchId: 'M_500TEST',
    adminId: 'admin_1',
    action: 'PLAYER_A_WIN',
    reason: 'Winner verified',
    now: baseTime + 5000,
  });

  const syncedGame = (await db.collection('publicGames').doc('G_SYNC_TEST').get()).data();
  assert.equal(syncedGame.status, MATCH_STATUSES.SETTLED);
  assert.equal(syncedGame.settled, true);
  assert.equal(syncedGame.coinsLocked, false);
});

test('Players can create/join a new game immediately after completing play / uploading evidence while active gameplay still blocks', () => {
  const now = 1_700_000_000_000;

  // Still setting up / playing -> MUST block both players
  assert.equal(
    doesMatchBlockNewGameForUser(
      { status: MATCH_STATUSES.WAITING_FOR_ROOM_CODE, playerA: 'p1', playerB: 'p2' },
      'p1',
      now
    ),
    true
  );
  assert.equal(
    doesMatchBlockNewGameForUser(
      { status: MATCH_STATUSES.PLAYING, playerA: 'p1', playerB: 'p2' },
      'p2',
      now
    ),
    true
  );

  // Match completed / screenshot uploaded -> MUST NOT block new game creation
  assert.equal(
    doesMatchBlockNewGameForUser(
      {
        status: MATCH_STATUSES.AWAITING_DEADLINE,
        playerA: 'p1',
        playerB: 'p2',
        evidenceDeadlineAt: now + 600_000,
        evidence: { playerA: { screenshotUrl: 'https://img/a.png' } },
      },
      'p1',
      now
    ),
    false
  );
  assert.equal(
    doesMatchBlockNewGameForUser(
      {
        status: MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
        playerA: 'p1',
        playerB: 'p2',
        evidenceDeadlineAt: now + 600_000,
      },
      'p1',
      now
    ),
    false
  );

  // Dashboard My Games hides match once user already uploaded screenshot or timer expired
  assert.equal(
    isPublicGameActiveForUser(
      { status: MATCH_STATUSES.MATCH_READY, matchId: 'M1' },
      {
        status: MATCH_STATUSES.AWAITING_DEADLINE,
        playerA: 'p1',
        playerB: 'p2',
        evidenceDeadlineAt: now + 600_000,
        evidence: { playerA: { screenshotUrl: 'https://img/a.png' } },
      },
      now,
      'p1'
    ),
    false
  );
  // Opponent who has NOT uploaded yet still sees the active deadline reminder on Dashboard
  assert.equal(
    isPublicGameActiveForUser(
      { status: MATCH_STATUSES.MATCH_READY, matchId: 'M1' },
      {
        status: MATCH_STATUSES.AWAITING_DEADLINE,
        playerA: 'p1',
        playerB: 'p2',
        evidenceDeadlineAt: now + 600_000,
        evidence: { playerA: { screenshotUrl: 'https://img/a.png' } },
      },
      now,
      'p2'
    ),
    true
  );
  // Expired deadline hides from both players
  assert.equal(
    isPublicGameActiveForUser(
      { status: MATCH_STATUSES.MATCH_READY, matchId: 'M1' },
      {
        status: MATCH_STATUSES.AWAITING_DEADLINE,
        playerA: 'p1',
        playerB: 'p2',
        evidenceDeadlineAt: now - 1000,
        evidence: { playerA: { screenshotUrl: 'https://img/a.png' } },
      },
      now,
      'p2'
    ),
    false
  );
});

