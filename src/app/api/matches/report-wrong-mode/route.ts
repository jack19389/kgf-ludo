import { NextRequest, NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { adminDb, ServerConfigError } from '@/lib/firebase/admin';
import { verifyRequestUser, UnauthorizedError } from '@/lib/auth/server';
import { inspectImageBuffer } from '@/lib/matches/antifraud';
import {
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
  MATCH_REPORTS_COLLECTION,
  REPORT_STATUSES,
  getVerifiedGameMode,
  isRecordAmbiguousGameMode,
  isValidGameMode,
} from '@/lib/matches/constants';
import {
  OneKillReportError,
  computeImageSha256,
  submitWrongModeReport,
} from '@/lib/matches/oneKillReports';

cloudinary.config({
  cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || 'ludo1972',
  api_key: process.env.CLOUDINARY_API_KEY || '652245734956822',
  api_secret: process.env.CLOUDINARY_API_SECRET || 'GXjfy1l2VJiOf6W9tmZX5yv1cXw',
  secure: true,
});

export async function POST(req: NextRequest) {
  let uploadedPublicId: string | null = null;

  try {
    const callerId = await verifyRequestUser(req);
    const contentType = req.headers.get('content-type') || '';

    if (!contentType.includes('multipart/form-data')) {
      return NextResponse.json(
        {
          error:
            'Please submit your wrong game mode report as multipart/form-data with screenshot proof.',
        },
        { status: 400 }
      );
    }

    const formData = await req.formData();
    const matchId = String(formData.get('matchId') || '').trim();
    const expectedGameMode = formData.get('expectedGameMode');
    if (expectedGameMode && !isValidGameMode(expectedGameMode)) {
      return NextResponse.json(
        { error: 'Invalid expectedGameMode specified.' },
        { status: 400 }
      );
    }
    const description = String(formData.get('description') || '').trim();
    const file = formData.get('file') as File | null;

    if (!matchId) {
      return NextResponse.json({ error: 'Missing matchId.' }, { status: 400 });
    }
    if (!file) {
      return NextResponse.json(
        { error: 'Screenshot evidence is required to report a wrong game mode.' },
        { status: 400 }
      );
    }

    const reportId = `RPT_${matchId}_${callerId}`;
    const [matchSnap, existingReportSnap] = await Promise.all([
      adminDb.collection('matches').doc(matchId).get(),
      adminDb.collection(MATCH_REPORTS_COLLECTION).doc(reportId).get(),
    ]);

    if (!matchSnap.exists) {
      return NextResponse.json({ error: 'Match not found.' }, { status: 404 });
    }

    const matchData = matchSnap.data()!;
    const matchGameMode = getVerifiedGameMode(matchData.gameMode);
    if (
      isRecordAmbiguousGameMode(matchData) ||
      (matchGameMode !== GAME_MODES.ONE_KILL && matchGameMode !== GAME_MODES.CLASSIC)
    ) {
      return NextResponse.json(
        { error: 'Wrong game mode reporting is only supported for verified Ludo Classic and 1 Kill Ludo matches.' },
        { status: 400 }
      );
    }
    if (expectedGameMode && matchGameMode !== expectedGameMode) {
      return NextResponse.json(
        { error: `Mode mismatch: this match belongs to ${matchGameMode}.` },
        { status: 409 }
      );
    }

    const isParticipant = matchData.playerA === callerId || matchData.playerB === callerId;
    if (!isParticipant) {
      return NextResponse.json(
        { error: 'Only match participants can report a wrong game mode.' },
        { status: 403 }
      );
    }

    const opponentId = matchData.playerA === callerId ? matchData.playerB : matchData.playerA;
    if (!opponentId) {
      return NextResponse.json(
        { error: 'Match does not have a confirmed opponent yet.' },
        { status: 400 }
      );
    }

    if (!matchData.roomCode) {
      return NextResponse.json(
        { error: 'Room code has not been submitted for this match yet.' },
        { status: 400 }
      );
    }

    if (
      FINALIZED_MATCH_STATUSES.includes(matchData.status) ||
      matchData.settled === true ||
      matchData.wrongModeDisputeOutcome === 'VERIFIED'
    ) {
      return NextResponse.json(
        { error: 'Cannot report a match that has already been finalized or settled.' },
        { status: 400 }
      );
    }

    if (existingReportSnap.exists) {
      const existingData = existingReportSnap.data()!;
      const canReupload =
        existingData.status === REPORT_STATUSES.INSUFFICIENT_EVIDENCE &&
        existingData.additionalEvidenceRequested === true;
      if (!canReupload) {
        return NextResponse.json(
          { error: 'You have already submitted a wrong game mode report for this match.' },
          { status: 409 }
        );
      }
    }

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

    const fileHash = inspection.sha256 || computeImageSha256(buffer);
    const dataUri = `data:${inspection.mimeType};base64,${buffer.toString('base64')}`;
    const uploadRes = await cloudinary.uploader.upload(dataUri, {
      folder: matchGameMode === GAME_MODES.ONE_KILL ? 'kgf_ludo/one_kill_reports' : 'kgf_ludo/classic_wrong_mode_reports',
      resource_type: 'image',
      context: `matchId=${matchId}|userId=${callerId}|hash=${fileHash.slice(0, 16)}`,
    });

    uploadedPublicId = uploadRes.public_id;

    const result = await submitWrongModeReport(adminDb, {
      matchId,
      reporterId: callerId,
      screenshotUrl: uploadRes.secure_url,
      cloudinaryPublicId: uploadRes.public_id,
      fileHash,
      description,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    if (uploadedPublicId) {
      await cloudinary.uploader.destroy(uploadedPublicId).catch(() => {});
    }
    console.error('[One Kill Wrong Mode Report Error]:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ServerConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof OneKillReportError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
