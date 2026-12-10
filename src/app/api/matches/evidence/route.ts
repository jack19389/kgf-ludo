import { NextRequest, NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import {
  buildEvidenceAntiFraudReport,
  inspectImageBuffer,
  runOcrOnBuffer,
} from '@/lib/matches/antifraud';
import {
  DISPUTE_QUEUE_STATUSES,
  EVIDENCE_UPLOAD_ALLOWED_STATUSES,
  FINALIZED_MATCH_STATUSES,
  isRecordAmbiguousGameMode,
  isValidGameMode,
} from '@/lib/matches/constants';
import {
  MatchVerificationError,
  submitMatchEvidence,
} from '@/lib/matches/verification';

cloudinary.config({
  cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || 'ludo1972',
  api_key: process.env.CLOUDINARY_API_KEY || '652245734956822',
  api_secret: process.env.CLOUDINARY_API_SECRET || 'GXjfy1l2VJiOf6W9tmZX5yv1cXw',
  secure: true,
});

async function countUserDisputeHistory(userId: string): Promise<number> {
  try {
    const [asASnap, asBSnap] = await Promise.all([
      adminDb.collection('matches').where('playerA', '==', userId).limit(30).get(),
      adminDb.collection('matches').where('playerB', '==', userId).limit(30).get(),
    ]);
    let count = 0;
    const seen = new Set<string>();
    for (const snap of [asASnap, asBSnap]) {
      snap.forEach((doc) => {
        if (seen.has(doc.id)) return;
        seen.add(doc.id);
        const d = doc.data();
        if (d.wasDisputed === true || DISPUTE_QUEUE_STATUSES.includes(d.status) || d.status === 'REJECTED') {
          count++;
        }
      });
    }
    return count;
  } catch {
    return 0;
  }
}

export async function POST(req: NextRequest) {
  let uploadedPublicId: string | null = null;

  try {
    const callerId = await verifyRequestUser(req);
    const contentType = req.headers.get('content-type') || '';

    if (!contentType.includes('multipart/form-data')) {
      return NextResponse.json(
        { error: 'Please submit match evidence as multipart/form-data containing the screenshot image.' },
        { status: 400 }
      );
    }

    const formData = await req.formData();
    const matchId = String(formData.get('matchId') || '').trim();
    const rawExpectedMode = formData.get('expectedGameMode');
    const expectedGameMode = rawExpectedMode ? String(rawExpectedMode).trim() : undefined;
    if (expectedGameMode !== undefined && !isValidGameMode(expectedGameMode)) {
      return NextResponse.json({ error: 'Invalid expectedGameMode specified.' }, { status: 400 });
    }
    const claimedOutcomeRaw = String(formData.get('claimedOutcome') || 'WON').toUpperCase();
    const claimedOutcome: 'WON' | 'LOST' = claimedOutcomeRaw === 'LOST' ? 'LOST' : 'WON';
    const correctionReason = String(formData.get('correctionReason') || '').trim() || undefined;
    const file = formData.get('file') as File | null;

    if (!matchId) {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }
    if (!file) {
      return NextResponse.json({ error: 'Please select a screenshot image to upload.' }, { status: 400 });
    }

    // 1. Pre-check match participation and submission eligibility before processing or uploading to Cloudinary
    const matchSnap = await adminDb.collection('matches').doc(matchId).get();
    if (!matchSnap.exists) {
      return NextResponse.json({ error: 'Match not found' }, { status: 404 });
    }

    const matchData = matchSnap.data()!;
    if (expectedGameMode !== undefined) {
      if (isRecordAmbiguousGameMode(matchData)) {
        return NextResponse.json(
          { error: 'This legacy match requires admin game-mode review first.', code: 'AMBIGUOUS_GAME_MODE' },
          { status: 409 }
        );
      }
      if (matchData.gameMode !== expectedGameMode) {
        return NextResponse.json(
          { error: 'Game mode mismatch for this match.', code: 'GAME_MODE_MISMATCH' },
          { status: 409 }
        );
      }
    }
    const isPlayerA = matchData.playerA === callerId;
    const isPlayerB = matchData.playerB === callerId;

    if (!isPlayerA && !isPlayerB) {
      return NextResponse.json({ error: 'Only match participants can submit match evidence.' }, { status: 403 });
    }

    if (FINALIZED_MATCH_STATUSES.includes(matchData.status) || matchData.settled === true) {
      return NextResponse.json({ error: 'Match is already finalized.' }, { status: 400 });
    }

    if (matchData.frozen === true) {
      return NextResponse.json({ error: 'Match is frozen by administrator.' }, { status: 409 });
    }

    const playerRole = isPlayerA ? 'playerA' : 'playerB';
    const correctionOpen =
      matchData.additionalEvidenceRequested === true &&
      (!Array.isArray(matchData.correctionAllowedFor) ||
        matchData.correctionAllowedFor.includes(callerId));

    if (!EVIDENCE_UPLOAD_ALLOWED_STATUSES.includes(matchData.status) && !correctionOpen) {
      return NextResponse.json(
        { error: 'Please mark match completed first to open the 7-minute screenshot window.' },
        { status: 400 }
      );
    }

    const now = Date.now();
    if (matchData.evidenceDeadlineAt && now > Number(matchData.evidenceDeadlineAt) && !correctionOpen) {
      return NextResponse.json(
        { error: 'The 7-minute screenshot submission deadline has expired.' },
        { status: 400 }
      );
    }

    if (matchData.evidence?.[playerRole]?.screenshotUrl && !correctionOpen) {
      return NextResponse.json(
        {
          error:
            'Evidence already submitted and locked. Only an admin request for additional evidence permits correction.',
          code: 'EVIDENCE_LOCKED',
        },
        { status: 409 }
      );
    }

    // 2. Backend binary image validation, SHA-256 hashing & metadata inspection
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const inspection = inspectImageBuffer(buffer, {
      declaredMime: file.type || undefined,
      matchCreatedAt: Number(matchData.createdAt || 0) || undefined,
    });

    if (!inspection.valid || !inspection.mimeType) {
      return NextResponse.json(
        { error: inspection.error || 'Invalid screenshot image.' },
        { status: 400 }
      );
    }

    // 3. Run OCR extraction & player dispute history lookup concurrently
    const [ocrResult, uploaderDisputeCount] = await Promise.all([
      runOcrOnBuffer(buffer, {
        timeoutMs: 5500,
        roomCode: matchData.roomCode || null,
        playerAName: matchData.playerAName || null,
        playerBName: matchData.playerBName || null,
        claimedOutcome,
      }),
      countUserDisputeHistory(callerId),
    ]);

    const antiFraudReport = buildEvidenceAntiFraudReport({
      metadata: inspection,
      ocr: ocrResult,
      uploaderDisputeCount,
    });

    // 4. Upload verified image buffer directly to Cloudinary
    const dataUri = `data:${inspection.mimeType};base64,${buffer.toString('base64')}`;
    const uploadRes = await cloudinary.uploader.upload(dataUri, {
      folder: 'kgf_ludo/match_proofs',
      resource_type: 'image',
      context: `matchId=${matchId}|userId=${callerId}|hash=${inspection.sha256.slice(0, 16)}`,
    });

    uploadedPublicId = uploadRes.public_id;

    // 5. Commit transactional Firestore evidence submission & status transitions
    const submissionResult = await submitMatchEvidence(adminDb, {
      matchId,
      callerId,
      screenshotUrl: uploadRes.secure_url,
      cloudinaryPublicId: uploadRes.public_id,
      fileHash: inspection.sha256,
      mimeType: inspection.mimeType,
      byteSize: inspection.byteSize,
      width: inspection.width || uploadRes.width || null,
      height: inspection.height || uploadRes.height || null,
      claimedOutcome,
      antiFraudReport,
      correctionReason,
      expectedGameMode,
    });

    uploadedPublicId = null; // committed successfully

    return NextResponse.json({
      success: true,
      ...submissionResult,
      screenshotUrl: uploadRes.secure_url,
      cloudinaryPublicId: uploadRes.public_id,
      fileHash: inspection.sha256,
    });
  } catch (error: any) {
    // Cleanup orphaned Cloudinary upload if DB transaction failed cleanly
    if (uploadedPublicId) {
      try {
        await cloudinary.uploader.destroy(uploadedPublicId);
      } catch {
        // Ignore cleanup failure
      }
    }

    console.error('[Match Evidence API Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof MatchVerificationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: error.message || 'Failed to submit match evidence' },
      { status: 500 }
    );
  }
}
