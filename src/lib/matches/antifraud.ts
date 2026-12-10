import crypto from 'crypto';

export type SupportedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

export interface ImageMetadataInspection {
  valid: boolean;
  error?: string;
  mimeType: SupportedImageMime | null;
  byteSize: number;
  width: number | null;
  height: number | null;
  aspectRatio: number | null;
  sha256: string;
  softwareTags: string[];
  exifTimestampRaw: string | null;
  exifTimestampMs: number | null;
  flags: AntiFraudFlag[];
}

export interface AntiFraudFlag {
  code: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  message: string;
}

export interface OcrExtractionResult {
  status: 'OK' | 'TIMEOUT' | 'UNAVAILABLE' | 'ERROR';
  rawText: string;
  confidence: number | null;
  detectedRoomCodes: string[];
  roomCodeMatched: boolean | null;
  matchedPlayers: string[];
  detectedOutcomeKeywords: string[];
  inferredOutcome: 'WON' | 'LOST' | 'UNKNOWN';
  flags: AntiFraudFlag[];
}

export interface EvidenceAntiFraudReport {
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  flagCount: number;
  flags: AntiFraudFlag[];
  ocrSummary: {
    status: OcrExtractionResult['status'];
    snippet: string;
    confidence: number | null;
    roomCodeMatched: boolean | null;
    detectedRoomCodes: string[];
    matchedPlayers: string[];
    inferredOutcome: 'WON' | 'LOST' | 'UNKNOWN';
  };
  duplicateHashMatchIds: string[];
  sameMatchDuplicateHash: boolean;
  analyzedAt: number;
}

export const MAX_EVIDENCE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MIN_EVIDENCE_SIZE_BYTES = 1024; // 1 KB minimum to block corrupt/empty payloads

const EDITING_SOFTWARE_SIGNATURES = [
  'adobe photoshop',
  'photoshop',
  'gimp',
  'picsart',
  'snapseed',
  'canva',
  'photopea',
  'pixellab',
  'lightroom',
  'remini',
  'paint.net',
  'inshot',
  'fotor',
  'coreldraw',
  'affinity photo',
];

export function computeFileSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function detectImageMimeFromMagicBytes(buffer: Buffer): SupportedImageMime | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

function parsePngDimensions(buffer: Buffer): { width: number | null; height: number | null } {
  if (buffer.length < 24) return { width: null, height: null };
  // IHDR chunk starts at byte 12 ("IHDR")
  if (buffer.subarray(12, 16).toString('ascii') !== 'IHDR') {
    return { width: null, height: null };
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return { width, height };
}

function parseJpegDimensions(buffer: Buffer): { width: number | null; height: number | null } {
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buffer[offset + 1];
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 9 < buffer.length) {
        const height = buffer.readUInt16BE(offset + 5);
        const width = buffer.readUInt16BE(offset + 7);
        return { width, height };
      }
      return { width: null, height: null };
    }
    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (offset + 4 >= buffer.length) break;
    const segmentLen = buffer.readUInt16BE(offset + 2);
    if (segmentLen < 2) break;
    offset += 2 + segmentLen;
  }
  return { width: null, height: null };
}

function parseWebpDimensions(buffer: Buffer): { width: number | null; height: number | null } {
  if (buffer.length < 30) return { width: null, height: null };
  const chunkHeader = buffer.subarray(12, 16).toString('ascii');
  if (chunkHeader === 'VP8X' && buffer.length >= 30) {
    const widthMinusOne = buffer[24] | (buffer[25] << 8) | (buffer[26] << 16);
    const heightMinusOne = buffer[27] | (buffer[28] << 8) | (buffer[29] << 16);
    return { width: widthMinusOne + 1, height: heightMinusOne + 1 };
  }
  if (chunkHeader === 'VP8L' && buffer.length >= 25) {
    const b0 = buffer[21];
    const b1 = buffer[22];
    const b2 = buffer[23];
    const b3 = buffer[24];
    const width = 1 + (((b1 & 0x3f) << 8) | b0);
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    return { width, height };
  }
  if (chunkHeader === 'VP8 ' && buffer.length >= 30) {
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  return { width: null, height: null };
}

function scanBinaryMetadata(buffer: Buffer): {
  softwareTags: string[];
  exifTimestampRaw: string | null;
  exifTimestampMs: number | null;
} {
  // Scan ASCII metadata headers cleanly (first 96 KB + tail 32 KB holds EXIF/XMP/PNG tEXt)
  const head = buffer.subarray(0, Math.min(buffer.length, 98304)).toString('latin1');
  const tail =
    buffer.length > 98304
      ? buffer.subarray(Math.max(98304, buffer.length - 32768)).toString('latin1')
      : '';
  const combinedLower = `${head}\n${tail}`.toLowerCase();

  const softwareTags: string[] = [];
  for (const sig of EDITING_SOFTWARE_SIGNATURES) {
    if (combinedLower.includes(sig) && !softwareTags.includes(sig)) {
      softwareTags.push(sig);
    }
  }

  // Look for standard EXIF or XMP date stamp (YYYY:MM:DD HH:MM:SS or ISO YYYY-MM-DDTHH:MM:SS)
  const combinedRaw = `${head}\n${tail}`;
  let exifTimestampRaw: string | null = null;
  let exifTimestampMs: number | null = null;

  const exifMatch = combinedRaw.match(/\b(20\d{2}):([01]\d):([0-3]\d)\s([0-2]\d):([0-5]\d):([0-5]\d)\b/);
  if (exifMatch) {
    exifTimestampRaw = exifMatch[0];
    const iso = `${exifMatch[1]}-${exifMatch[2]}-${exifMatch[3]}T${exifMatch[4]}:${exifMatch[5]}:${exifMatch[6]}Z`;
    const parsed = Date.parse(iso);
    if (!Number.isNaN(parsed)) exifTimestampMs = parsed;
  } else {
    const isoMatch = combinedRaw.match(/\b(20\d{2}-[01]\d-[0-3]\dT[0-2]\d:[0-5]\d:[0-5]\d)/);
    if (isoMatch) {
      exifTimestampRaw = isoMatch[1];
      const parsed = Date.parse(`${isoMatch[1]}Z`);
      if (!Number.isNaN(parsed)) exifTimestampMs = parsed;
    }
  }

  return { softwareTags, exifTimestampRaw, exifTimestampMs };
}

export function inspectImageBuffer(
  buffer: Buffer,
  options?: { declaredMime?: string; minBytes?: number; maxBytes?: number; matchCreatedAt?: number }
): ImageMetadataInspection {
  const byteSize = buffer.length;
  const sha256 = computeFileSha256(buffer);
  const minBytes = options?.minBytes ?? MIN_EVIDENCE_SIZE_BYTES;
  const maxBytes = options?.maxBytes ?? MAX_EVIDENCE_SIZE_BYTES;
  const flags: AntiFraudFlag[] = [];

  if (byteSize < minBytes) {
    return {
      valid: false,
      error: `Image file is too small (${byteSize} bytes). Please upload a valid screenshot.`,
      mimeType: null,
      byteSize,
      width: null,
      height: null,
      aspectRatio: null,
      sha256,
      softwareTags: [],
      exifTimestampRaw: null,
      exifTimestampMs: null,
      flags: [],
    };
  }

  if (byteSize > maxBytes) {
    return {
      valid: false,
      error: `Image exceeds ${Math.round(maxBytes / (1024 * 1024))}MB size limit.`,
      mimeType: null,
      byteSize,
      width: null,
      height: null,
      aspectRatio: null,
      sha256,
      softwareTags: [],
      exifTimestampRaw: null,
      exifTimestampMs: null,
      flags: [],
    };
  }

  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  if (!detectedMime) {
    return {
      valid: false,
      error: 'Unsupported or corrupted image file. Only genuine PNG, JPG, or WEBP images are accepted.',
      mimeType: null,
      byteSize,
      width: null,
      height: null,
      aspectRatio: null,
      sha256,
      softwareTags: [],
      exifTimestampRaw: null,
      exifTimestampMs: null,
      flags: [],
    };
  }

  if (
    options?.declaredMime &&
    options.declaredMime.startsWith('image/') &&
    options.declaredMime !== 'image/*'
  ) {
    const normalizedDeclared =
      options.declaredMime === 'image/jpg' ? 'image/jpeg' : options.declaredMime.toLowerCase();
    if (normalizedDeclared !== detectedMime) {
      flags.push({
        code: 'MIME_SIGNATURE_MISMATCH',
        severity: 'MEDIUM',
        message: `Declared MIME (${options.declaredMime}) differs from image header (${detectedMime}).`,
      });
    }
  }

  let dims: { width: number | null; height: number | null } = { width: null, height: null };
  if (detectedMime === 'image/png') dims = parsePngDimensions(buffer);
  else if (detectedMime === 'image/jpeg') dims = parseJpegDimensions(buffer);
  else if (detectedMime === 'image/webp') dims = parseWebpDimensions(buffer);

  if (dims.width !== null && dims.height !== null && (dims.width < 120 || dims.height < 120)) {
    return {
      valid: false,
      error: `Image dimensions (${dims.width}x${dims.height}) are too small to be a match screenshot.`,
      mimeType: detectedMime,
      byteSize,
      width: dims.width,
      height: dims.height,
      aspectRatio: dims.height ? Number((dims.width / dims.height).toFixed(2)) : null,
      sha256,
      softwareTags: [],
      exifTimestampRaw: null,
      exifTimestampMs: null,
      flags,
    };
  }

  const aspectRatio =
    dims.width && dims.height ? Number((dims.width / dims.height).toFixed(2)) : null;

  if (dims.width !== null && dims.height !== null && (dims.width < 320 || dims.height < 320)) {
    flags.push({
      code: 'LOW_RESOLUTION_SCREENSHOT',
      severity: 'MEDIUM',
      message: `Screenshot resolution is low (${dims.width}x${dims.height}), possibly heavily cropped or compressed.`,
    });
  }

  if (aspectRatio !== null && (aspectRatio < 0.35 || aspectRatio > 2.6)) {
    flags.push({
      code: 'SUSPICIOUS_ASPECT_RATIO',
      severity: 'LOW',
      message: `Unusual image aspect ratio (${aspectRatio}) compared to standard mobile screenshots.`,
    });
  }

  const { softwareTags, exifTimestampRaw, exifTimestampMs } = scanBinaryMetadata(buffer);
  if (softwareTags.length > 0) {
    flags.push({
      code: 'EDITED_SOFTWARE_SIGNATURE',
      severity: 'HIGH',
      message: `Photo-editing software tag detected in image metadata: ${softwareTags.join(', ')}.`,
    });
  }

  if (
    options?.matchCreatedAt &&
    exifTimestampMs &&
    exifTimestampMs < options.matchCreatedAt - 10 * 60 * 1000
  ) {
    flags.push({
      code: 'STALE_EXIF_TIMESTAMP',
      severity: 'HIGH',
      message: `Embedded timestamp (${exifTimestampRaw}) predates match creation.`,
    });
  }

  if (!exifTimestampRaw && softwareTags.length === 0 && detectedMime === 'image/jpeg') {
    flags.push({
      code: 'STRIPPED_EXIF_METADATA',
      severity: 'LOW',
      message: 'JPEG screenshot lacks standard EXIF timestamp metadata (common on messenger re-saves or re-exports).',
    });
  }

  return {
    valid: true,
    mimeType: detectedMime,
    byteSize,
    width: dims.width,
    height: dims.height,
    aspectRatio,
    sha256,
    softwareTags,
    exifTimestampRaw,
    exifTimestampMs,
    flags,
  };
}

export function analyzeOcrText(params: {
  text: string;
  confidence?: number | null;
  status?: OcrExtractionResult['status'];
  roomCode?: string | null;
  playerAName?: string | null;
  playerBName?: string | null;
  claimedOutcome?: 'WON' | 'LOST';
}): OcrExtractionResult {
  const status = params.status || 'OK';
  const rawText = (params.text || '').trim();
  const lower = rawText.toLowerCase();
  const flags: AntiFraudFlag[] = [];

  const detectedRoomCodes = Array.from(new Set(rawText.match(/\b\d{6,8}\b/g) || []));
  let roomCodeMatched: boolean | null = null;

  if (params.roomCode && rawText.length > 0) {
    const expected = String(params.roomCode).trim();
    if (rawText.replace(/\s+/g, '').includes(expected)) {
      roomCodeMatched = true;
    } else if (detectedRoomCodes.length > 0) {
      roomCodeMatched = false;
      flags.push({
        code: 'ROOM_CODE_MISMATCH',
        severity: 'HIGH',
        message: `Screenshot shows code(s) [${detectedRoomCodes.join(', ')}] which do not match match room code ${expected}.`,
      });
    } else {
      roomCodeMatched = false;
    }
  }

  const matchedPlayers: string[] = [];
  for (const candidate of [params.playerAName, params.playerBName]) {
    const clean = candidate?.trim();
    if (clean && clean.length >= 2 && lower.includes(clean.toLowerCase())) {
      matchedPlayers.push(clean);
    }
  }

  const winKeywords = ['won', 'winner', 'victory', '1st', 'congratulations', 'you win'];
  const lossKeywords = ['lost', 'defeat', 'loser', '2nd', 'better luck'];
  const foundWin = winKeywords.filter((kw) => lower.includes(kw));
  const foundLoss = lossKeywords.filter((kw) => lower.includes(kw));
  const detectedOutcomeKeywords = [...foundWin, ...foundLoss];

  let inferredOutcome: 'WON' | 'LOST' | 'UNKNOWN' = 'UNKNOWN';
  if (foundWin.length > 0 && foundLoss.length === 0) inferredOutcome = 'WON';
  else if (foundLoss.length > 0 && foundWin.length === 0) inferredOutcome = 'LOST';

  if (params.claimedOutcome === 'WON' && inferredOutcome === 'LOST') {
    flags.push({
      code: 'OCR_OUTCOME_CONTRADICTION',
      severity: 'HIGH',
      message: `Player claimed WIN, but OCR detected defeat wording (${foundLoss.join(', ')}).`,
    });
  }

  return {
    status,
    rawText,
    confidence: params.confidence ?? null,
    detectedRoomCodes,
    roomCodeMatched,
    matchedPlayers,
    detectedOutcomeKeywords,
    inferredOutcome,
    flags,
  };
}

export async function runOcrOnBuffer(
  buffer: Buffer,
  options?: {
    timeoutMs?: number;
    roomCode?: string | null;
    playerAName?: string | null;
    playerBName?: string | null;
    claimedOutcome?: 'WON' | 'LOST';
  }
): Promise<OcrExtractionResult> {
  const timeoutMs = options?.timeoutMs ?? 5500;

  let worker: any = null;
  try {
    const ocrPromise = (async () => {
      const Tesseract = await import('tesseract.js');
      worker = await Tesseract.createWorker('eng');
      const res = await worker.recognize(buffer);
      return {
        text: String(res?.data?.text || ''),
        confidence:
          typeof res?.data?.confidence === 'number' ? Math.round(res.data.confidence) : null,
      };
    })();

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('OCR_TIMEOUT')), timeoutMs)
    );

    const extracted = await Promise.race([ocrPromise, timeoutPromise]);
    return analyzeOcrText({
      text: extracted.text,
      confidence: extracted.confidence,
      status: 'OK',
      roomCode: options?.roomCode,
      playerAName: options?.playerAName,
      playerBName: options?.playerBName,
      claimedOutcome: options?.claimedOutcome,
    });
  } catch (err: any) {
    const isTimeout = err?.message === 'OCR_TIMEOUT';
    return analyzeOcrText({
      text: '',
      confidence: null,
      status: isTimeout ? 'TIMEOUT' : 'UNAVAILABLE',
      roomCode: options?.roomCode,
      playerAName: options?.playerAName,
      playerBName: options?.playerBName,
      claimedOutcome: options?.claimedOutcome,
    });
  } finally {
    if (worker && typeof worker.terminate === 'function') {
      try {
        await worker.terminate();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

export function buildEvidenceAntiFraudReport(params: {
  metadata: ImageMetadataInspection;
  ocr: OcrExtractionResult;
  duplicateHashMatchIds?: string[];
  sameMatchDuplicateHash?: boolean;
  uploaderDisputeCount?: number;
}): EvidenceAntiFraudReport {
  const flags: AntiFraudFlag[] = [...params.metadata.flags, ...params.ocr.flags];
  const duplicateHashMatchIds = Array.from(new Set(params.duplicateHashMatchIds || []));
  const sameMatchDuplicateHash = Boolean(params.sameMatchDuplicateHash);

  if (sameMatchDuplicateHash) {
    flags.push({
      code: 'IDENTICAL_HASH_IN_SAME_MATCH',
      severity: 'HIGH',
      message: 'Submitted screenshot has the exact same SHA-256 hash as the opponent screenshot.',
    });
  }

  if (duplicateHashMatchIds.length > 0) {
    flags.push({
      code: 'DUPLICATE_HASH_PREVIOUSLY_USED',
      severity: 'HIGH',
      message: `Identical screenshot hash was previously uploaded in match(es): ${duplicateHashMatchIds.slice(0, 3).join(', ')}.`,
    });
  }

  if ((params.uploaderDisputeCount || 0) >= 2) {
    flags.push({
      code: 'FREQUENT_DISPUTE_PLAYER',
      severity: 'MEDIUM',
      message: `Player has ${params.uploaderDisputeCount} prior disputed/rejected match records.`,
    });
  }

  let riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';
  if (flags.some((f) => f.severity === 'HIGH')) {
    riskLevel = 'HIGH';
  } else if (flags.some((f) => f.severity === 'MEDIUM') || flags.length >= 2) {
    riskLevel = 'MEDIUM';
  }

  return {
    riskLevel,
    flagCount: flags.length,
    flags,
    ocrSummary: {
      status: params.ocr.status,
      snippet: params.ocr.rawText.slice(0, 280),
      confidence: params.ocr.confidence,
      roomCodeMatched: params.ocr.roomCodeMatched,
      detectedRoomCodes: params.ocr.detectedRoomCodes,
      matchedPlayers: params.ocr.matchedPlayers,
      inferredOutcome: params.ocr.inferredOutcome,
    },
    duplicateHashMatchIds,
    sameMatchDuplicateHash,
    analyzedAt: Date.now(),
  };
}
