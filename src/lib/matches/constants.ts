export const MATCH_STATUSES = {
  WAITING_FOR_PLAYER: 'WAITING_FOR_PLAYER',
  MATCH_READY: 'MATCH_READY',
  WAITING_FOR_ROOM_CODE: 'WAITING_FOR_ROOM_CODE',
  ROOM_CODE_SUBMITTED: 'ROOM_CODE_SUBMITTED',
  PLAYING: 'PLAYING',
  RESULT_PENDING: 'RESULT_PENDING',
  MATCH_COMPLETED: 'MATCH_COMPLETED',
  EVIDENCE_SUBMISSION_OPEN: 'EVIDENCE_SUBMISSION_OPEN',
  EVIDENCE_SUBMITTED: 'EVIDENCE_SUBMITTED',
  AWAITING_DEADLINE: 'AWAITING_DEADLINE',
  AUTO_WINNER_PROVISIONAL: 'AUTO_WINNER_PROVISIONAL',
  DISPUTED: 'DISPUTED',
  NO_EVIDENCE: 'NO_EVIDENCE',
  ADMIN_REVIEW: 'ADMIN_REVIEW',
  WINNER_APPROVED: 'WINNER_APPROVED',
  DRAW_APPROVED: 'DRAW_APPROVED',
  REJECTED: 'REJECTED',
  SETTLED: 'SETTLED',
  COMPLETED: 'COMPLETED',
  ADMIN_RESOLVED: 'ADMIN_RESOLVED',
  CANCELLED: 'CANCELLED',
} as const;

export type MatchStatus = (typeof MATCH_STATUSES)[keyof typeof MATCH_STATUSES];

export const EVIDENCE_WINDOW_MINUTES = 7;
export const EVIDENCE_WINDOW_MS = EVIDENCE_WINDOW_MINUTES * 60 * 1000; // Strictly 7 minutes server-side deadline

export const ROOM_CODE_SUBMISSION_WINDOW_MINUTES = 4;
export const ROOM_CODE_SUBMISSION_WINDOW_MS =
  ROOM_CODE_SUBMISSION_WINDOW_MINUTES * 60 * 1000; // Strictly 4 minutes for creator to upload room code after join

export function getRoomCodeDeadlineAt(matchData: {
  roomCodeDeadlineAt?: unknown;
  matchReadyAt?: unknown;
  matchedAt?: unknown;
  createdAt?: unknown;
} | null | undefined): number | null {
  if (!matchData) return null;
  if (
    typeof matchData.roomCodeDeadlineAt === 'number' &&
    Number.isFinite(matchData.roomCodeDeadlineAt) &&
    matchData.roomCodeDeadlineAt > 0
  ) {
    return matchData.roomCodeDeadlineAt;
  }
  const baseAt = Number(
    matchData.matchReadyAt || matchData.matchedAt || matchData.createdAt || 0
  );
  if (Number.isFinite(baseAt) && baseAt > 0) {
    return baseAt + ROOM_CODE_SUBMISSION_WINDOW_MS;
  }
  return null;
}

export const AUTO_SETTLE_MODES = {
  ADMIN_REVIEW: 'ADMIN_REVIEW',
  AUTO_SETTLE: 'AUTO_SETTLE',
} as const;

export type AutoSettleMode = (typeof AUTO_SETTLE_MODES)[keyof typeof AUTO_SETTLE_MODES];

/**
 * Active match statuses blocking concurrent game creation/joining.
 * Kept to 10 items to remain universally safe across all Firestore `in` limits.
 */
export const ACTIVE_MATCH_STATUSES: string[] = [
  MATCH_STATUSES.WAITING_FOR_PLAYER,
  MATCH_STATUSES.MATCH_READY,
  MATCH_STATUSES.WAITING_FOR_ROOM_CODE,
  MATCH_STATUSES.ROOM_CODE_SUBMITTED,
  MATCH_STATUSES.PLAYING,
  MATCH_STATUSES.RESULT_PENDING,
  MATCH_STATUSES.MATCH_COMPLETED,
  MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
  MATCH_STATUSES.AWAITING_DEADLINE,
  'WAITING',
];

export const WAITING_MATCH_STATUSES: string[] = [
  MATCH_STATUSES.WAITING_FOR_PLAYER,
  'WAITING',
];

export const ROOM_CODE_ALLOWED_STATUSES: string[] = [
  MATCH_STATUSES.MATCH_READY,
  MATCH_STATUSES.WAITING_FOR_ROOM_CODE,
  MATCH_STATUSES.ROOM_CODE_SUBMITTED,
];

export const EVIDENCE_START_ALLOWED_STATUSES: string[] = [
  MATCH_STATUSES.ROOM_CODE_SUBMITTED,
  MATCH_STATUSES.PLAYING,
  MATCH_STATUSES.RESULT_PENDING,
  MATCH_STATUSES.MATCH_COMPLETED,
  'ROOM_READY',
];

export const EVIDENCE_UPLOAD_ALLOWED_STATUSES: string[] = [
  MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
  MATCH_STATUSES.EVIDENCE_SUBMITTED,
  MATCH_STATUSES.AWAITING_DEADLINE,
  MATCH_STATUSES.MATCH_COMPLETED,
];

export const EVIDENCE_DEADLINE_ACTIVE_STATUSES: string[] = [
  MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
  MATCH_STATUSES.EVIDENCE_SUBMITTED,
  MATCH_STATUSES.AWAITING_DEADLINE,
  MATCH_STATUSES.MATCH_COMPLETED,
];

export const SETTLEABLE_MATCH_STATUSES: string[] = [
  MATCH_STATUSES.ROOM_CODE_SUBMITTED,
  MATCH_STATUSES.PLAYING,
  MATCH_STATUSES.RESULT_PENDING,
  MATCH_STATUSES.AUTO_WINNER_PROVISIONAL,
  MATCH_STATUSES.ADMIN_REVIEW,
  MATCH_STATUSES.DISPUTED,
  MATCH_STATUSES.NO_EVIDENCE,
  'ROOM_READY',
];

export const DISPUTE_QUEUE_STATUSES: string[] = [
  MATCH_STATUSES.DISPUTED,
  MATCH_STATUSES.ADMIN_REVIEW,
  MATCH_STATUSES.NO_EVIDENCE,
  MATCH_STATUSES.AUTO_WINNER_PROVISIONAL,
  MATCH_STATUSES.RESULT_PENDING,
  'WAITING_RESULT',
  'REVIEW',
];

export const FINALIZED_MATCH_STATUSES: string[] = [
  MATCH_STATUSES.SETTLED,
  MATCH_STATUSES.COMPLETED,
  MATCH_STATUSES.ADMIN_RESOLVED,
  MATCH_STATUSES.WINNER_APPROVED,
  MATCH_STATUSES.DRAW_APPROVED,
  MATCH_STATUSES.REJECTED,
  MATCH_STATUSES.CANCELLED,
];

export const BLOCKING_MATCH_STATUSES: string[] = [
  MATCH_STATUSES.WAITING_FOR_PLAYER,
  MATCH_STATUSES.MATCH_READY,
  MATCH_STATUSES.WAITING_FOR_ROOM_CODE,
  MATCH_STATUSES.ROOM_CODE_SUBMITTED,
  MATCH_STATUSES.PLAYING,
  MATCH_STATUSES.RESULT_PENDING,
  'WAITING',
  'MATCHED',
  'ROOM_READY',
];

export const EVIDENCE_WAIT_STATUSES: string[] = [
  MATCH_STATUSES.MATCH_COMPLETED,
  MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN,
  MATCH_STATUSES.EVIDENCE_SUBMITTED,
  MATCH_STATUSES.AWAITING_DEADLINE,
];

/**
 * Checks whether the given user has already uploaded their screenshot for this match.
 */
export function hasUserSubmittedEvidence(matchData: any, userId?: string | null): boolean {
  if (!matchData || !userId) return false;
  if (matchData.playerA === userId) {
    return Boolean(matchData.evidence?.playerA?.screenshotUrl || matchData.proofUrlA);
  }
  if (matchData.playerB === userId) {
    return Boolean(matchData.evidence?.playerB?.screenshotUrl || matchData.proofUrlB);
  }
  return false;
}

/**
 * Determines whether an existing match should block creating/joining another game.
 * Only pre-completion active gameplay matches block; matches already at completion /
 * 15-min evidence upload / deadline / dispute / finalized stages allow starting a new game.
 */
export function doesMatchBlockNewGameForUser(
  matchData: any,
  userId: string,
  now: number = Date.now()
): boolean {
  if (!matchData) return false;
  if (
    matchData.settled === true ||
    matchData.decisionFinalized === true ||
    FINALIZED_MATCH_STATUSES.includes(matchData.status)
  ) {
    return false;
  }

  if (EVIDENCE_WAIT_STATUSES.includes(matchData.status)) {
    return false;
  }

  if (matchData.evidenceDeadlineAt && Number(matchData.evidenceDeadlineAt) <= now) {
    return false;
  }

  return BLOCKING_MATCH_STATUSES.includes(matchData.status) && Boolean(userId);
}

export const PUBLIC_LISTING_STATUSES = {
  OPEN: 'OPEN',
  WAITING: 'WAITING', // legacy alias
  MATCHING: 'MATCHING',
  MATCHED: 'MATCHED',
  MATCH_READY: 'MATCH_READY', // legacy alias
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
  CLEANUP_PENDING: 'CLEANUP_PENDING',
} as const;

export const OPEN_PUBLIC_GAME_STATUSES: string[] = [
  PUBLIC_LISTING_STATUSES.OPEN,
  PUBLIC_LISTING_STATUSES.WAITING,
];

export const PAIRED_PUBLIC_GAME_STATUSES: string[] = [
  PUBLIC_LISTING_STATUSES.MATCHED,
  PUBLIC_LISTING_STATUSES.MATCH_READY,
  PUBLIC_LISTING_STATUSES.MATCHING,
];

export const MATCHMAKING_LOCK_STATUSES = {
  UNLOCKED: 'UNLOCKED',
  LOCKED: 'LOCKED',
  MATCHING: 'MATCHING',
  MATCHED: 'MATCHED',
} as const;

export const MATCHMAKING_LOCK_SUBCOLLECTION = 'matchmaking';
export const MATCHMAKING_LOCK_DOC_ID = 'current';
export const MATCHMAKING_CLEANUPS_COLLECTION = 'matchmakingCleanups';

export interface UserMatchmakingLock {
  userId: string;
  activeListingId: string | null;
  activeMatchId: string | null;
  lockStatus: (typeof MATCHMAKING_LOCK_STATUSES)[keyof typeof MATCHMAKING_LOCK_STATUSES];
  lockedAt: number | null;
  updatedAt: number;
}

/**
 * Active match statuses considered live in the Dashboard "My Games" card.
 * Excludes finalized matches as well as post-deadline dispute/review queues.
 */
export const ACTIVE_DASHBOARD_MATCH_STATUSES: string[] = [
  ...ACTIVE_MATCH_STATUSES,
  MATCH_STATUSES.EVIDENCE_SUBMITTED,
  'MATCHED',
  'ROOM_READY',
];

/**
 * Determines whether a public game entry is genuinely active for a user's Dashboard "My Games" widget.
 * Filters out cancelled, expired, finalized, disputed/admin-review, already-uploaded, and orphaned entries.
 */
export function isPublicGameActiveForUser(
  game: any,
  linkedMatch: any,
  now: number = Date.now(),
  currentUserId?: string | null
): boolean {
  if (!game || game.settled === true) return false;

  if (OPEN_PUBLIC_GAME_STATUSES.includes(game.status)) {
    if (game.joinedBy) return false;
    if (game.expiresAt && Number(game.expiresAt) <= now) return false;
    return true;
  }

  if (PAIRED_PUBLIC_GAME_STATUSES.includes(game.status)) {
    if (!linkedMatch) return false;
    if (
      linkedMatch.settled === true ||
      linkedMatch.decisionFinalized === true ||
      FINALIZED_MATCH_STATUSES.includes(linkedMatch.status)
    ) {
      return false;
    }
    if (EVIDENCE_WAIT_STATUSES.includes(linkedMatch.status)) {
      if (linkedMatch.evidenceDeadlineAt && Number(linkedMatch.evidenceDeadlineAt) <= now) {
        return false;
      }
      if (currentUserId && hasUserSubmittedEvidence(linkedMatch, currentUserId)) {
        return false;
      }
    }
    return ACTIVE_DASHBOARD_MATCH_STATUSES.includes(linkedMatch.status);
  }

  return false;
}

export interface RoomCodeHistoryEntry {
  roomCode: string;
  previousRoomCode: string | null;
  action: 'SUBMITTED' | 'UPDATED';
  submittedBy: string;
  submittedByName: string;
  submittedByRole: 'CREATOR' | 'ADMIN';
  timestamp: number;
}

export interface EvidenceSubmissionRecord {
  matchId: string;
  userId: string;
  playerRole: 'playerA' | 'playerB';
  playerName: string;
  gameMode?: GameMode;
  screenshotUrl: string;
  cloudinaryPublicId: string;
  fileHash: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  claimedOutcome: 'WON' | 'LOST';
  submittedAt: number;
  submissionStatus: 'EVIDENCE_SUBMITTED' | 'SUPERSEDED_BY_CORRECTION';
  isCorrection?: boolean;
  correctionReason?: string;
  antiFraudReport?: Record<string, any>;
}

/**
 * Validate Ludo King private room code entered manually by the match creator.
 * Official Ludo King room codes are strictly 6 to 8 numeric digits.
 */
export function validateLudoRoomCode(raw: unknown): {
  valid: boolean;
  code: string;
  error?: string;
} {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return { valid: false, code: '', error: 'Room code is required.' };
  }

  const code = String(raw).trim();
  if (!code) {
    return { valid: false, code: '', error: 'Please enter a Ludo King room code.' };
  }

  if (!/^\d{6,8}$/.test(code)) {
    return {
      valid: false,
      code,
      error: 'Invalid room code. Enter a 6 to 8 digit numeric room code from Ludo King.',
    };
  }

  return { valid: true, code };
}

export function getMatchStatusLabel(status?: string): string {
  switch (status) {
    case MATCH_STATUSES.WAITING_FOR_PLAYER:
    case 'WAITING':
      return 'Waiting for Player';
    case MATCH_STATUSES.MATCH_READY:
    case 'MATCHED':
      return 'Match Ready';
    case MATCH_STATUSES.WAITING_FOR_ROOM_CODE:
      return 'Waiting for Room Code';
    case MATCH_STATUSES.ROOM_CODE_SUBMITTED:
    case 'ROOM_READY':
      return 'Room Code Submitted';
    case MATCH_STATUSES.PLAYING:
      return 'Playing';
    case MATCH_STATUSES.RESULT_PENDING:
    case 'WAITING_RESULT':
    case 'REVIEW':
      return 'Result Pending';
    case MATCH_STATUSES.MATCH_COMPLETED:
      return 'Match Completed';
    case MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN:
      return '7-Min Evidence Window Open';
    case MATCH_STATUSES.EVIDENCE_SUBMITTED:
      return 'Evidence Submitted';
    case MATCH_STATUSES.AWAITING_DEADLINE:
      return 'Awaiting 7-Min Deadline';
    case MATCH_STATUSES.AUTO_WINNER_PROVISIONAL:
      return 'Provisional Winner Selected';
    case MATCH_STATUSES.DISPUTED:
      return 'Disputed (Admin Review)';
    case MATCH_STATUSES.NO_EVIDENCE:
      return 'No Evidence Uploaded';
    case MATCH_STATUSES.ADMIN_REVIEW:
      return 'Pending Admin Approval';
    case MATCH_STATUSES.WINNER_APPROVED:
      return 'Winner Approved';
    case MATCH_STATUSES.DRAW_APPROVED:
      return 'Draw Approved';
    case MATCH_STATUSES.REJECTED:
      return 'Claims Rejected';
    case MATCH_STATUSES.SETTLED:
      return 'Settled';
    case MATCH_STATUSES.COMPLETED:
      return 'Completed';
    case MATCH_STATUSES.ADMIN_RESOLVED:
      return 'Admin Resolved';
    case 'OPEN':
      return 'Open';
    case 'MATCHING':
      return 'Matching';
    case 'CLEANUP_PENDING':
      return 'Cancelling';
    case 'EXPIRED':
      return 'Expired';
    case MATCH_STATUSES.CANCELLED:
      return 'Cancelled';
    default:
      return status || 'Unknown';
  }
}

export const PUBLIC_GAME_SECRETS_COLLECTION = 'publicGameSecrets';

/**
 * Builds creator room code audit fields for pre-entered Ludo King codes.
 */
export function buildCreatorRoomCodeFields(params: {
  roomCode: string;
  creatorId: string;
  creatorName: string;
  submittedAt: number;
}) {
  const { roomCode, creatorId, creatorName, submittedAt } = params;
  return {
    roomCode,
    roomCodeSubmittedAt: submittedAt,
    roomCodeSubmittedBy: creatorId,
    roomCodeUpdatedAt: submittedAt,
    roomCodeUpdatedBy: creatorId,
    roomCodeHistory: [
      {
        roomCode,
        previousRoomCode: null,
        action: 'SUBMITTED',
        submittedBy: creatorId,
        submittedByName: creatorName,
        submittedByRole: 'CREATOR',
        timestamp: submittedAt,
      } satisfies RoomCodeHistoryEntry,
    ],
  };
}

/**
 * Builds consistent room code and status fields when pairing a match, preserving
 * pre-entered creator room codes so opponents receive the room code right away.
 */
export function buildPairedMatchRoomFields(params: {
  rawRoomCode?: unknown;
  creatorId: string;
  creatorName: string;
  joinerId: string;
  now: number;
  submittedAt?: number;
  existingRoomCodeHistory?: RoomCodeHistoryEntry[];
  prevStatusHistory?: Array<{ status: string; changedBy: string; timestamp: number }>;
}) {
  const {
    rawRoomCode,
    creatorId,
    creatorName,
    joinerId,
    now,
    submittedAt = now,
    existingRoomCodeHistory = [],
    prevStatusHistory = [],
  } = params;

  const check = validateLudoRoomCode(rawRoomCode);
  const readyEntry = { status: MATCH_STATUSES.MATCH_READY, changedBy: joinerId, timestamp: now };

  if (check.valid) {
    const baseFields = buildCreatorRoomCodeFields({
      roomCode: check.code,
      creatorId,
      creatorName,
      submittedAt,
    });
    return {
      status: MATCH_STATUSES.ROOM_CODE_SUBMITTED,
      roomCode: baseFields.roomCode,
      roomCodeDeadlineAt: null as number | null,
      roomCodeSubmittedAt: baseFields.roomCodeSubmittedAt,
      roomCodeSubmittedBy: baseFields.roomCodeSubmittedBy,
      roomCodeUpdatedAt: existingRoomCodeHistory.length > 0 ? submittedAt : now,
      roomCodeUpdatedBy: creatorId,
      roomCodeHistory:
        existingRoomCodeHistory.length > 0 ? existingRoomCodeHistory : baseFields.roomCodeHistory,
      statusHistory: [
        ...prevStatusHistory,
        readyEntry,
        { status: MATCH_STATUSES.ROOM_CODE_SUBMITTED, changedBy: creatorId, timestamp: now },
      ],
    };
  }

  return {
    status: MATCH_STATUSES.WAITING_FOR_ROOM_CODE,
    roomCode: null,
    roomCodeDeadlineAt: now + ROOM_CODE_SUBMISSION_WINDOW_MS,
    roomCodeSubmittedAt: null,
    roomCodeSubmittedBy: null,
    roomCodeUpdatedAt: null,
    roomCodeUpdatedBy: null,
    roomCodeHistory: [] as RoomCodeHistoryEntry[],
    statusHistory: [
      ...prevStatusHistory,
      readyEntry,
      { status: MATCH_STATUSES.WAITING_FOR_ROOM_CODE, changedBy: joinerId, timestamp: now },
    ],
  };
}

export const MIN_GAME_AMOUNT = 10;
export const MAX_GAME_AMOUNT_DIGITS = 7;
export const MAX_GAME_AMOUNT = 9_999_999;

export const GAME_MODES = {
  CLASSIC: 'CLASSIC',
  ONE_KILL: 'ONE_KILL',
} as const;

export type GameMode = (typeof GAME_MODES)[keyof typeof GAME_MODES];

export const ONE_KILL_PENALTY_AMOUNT = 100;
export const MATCH_REPORTS_COLLECTION = 'matchReports';

export const REPORT_STATUSES = {
  PENDING_ADMIN_REVIEW: 'PENDING_ADMIN_REVIEW',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
  INSUFFICIENT_EVIDENCE: 'INSUFFICIENT_EVIDENCE',
} as const;

export type ReportStatus = (typeof REPORT_STATUSES)[keyof typeof REPORT_STATUSES];

export const ONE_KILL_WARNING_COPY = {
  title: 'IMPORTANT — 1 KILL LUDO ROOM CODE',
  paragraphs: [
    'You are entering a 1 Kill Ludo match.',
    'Paste ONLY the room code created inside the official 1 Kill / 1 Goti Ludo mode.',
    'Do NOT paste a Ludo Classic room code.',
    'If you paste a Classic room code instead of a 1 Kill room code, your opponent may report the match. If the admin verifies that you submitted the wrong mode\'s room code, a ₹100 penalty may apply. Your match amount may not be refunded, and the amount may be awarded to the player who submitted the correct code and evidence.',
    'Please verify the game mode before submitting your room code.',
  ],
  checkboxLabel:
    'I understand that I must enter a 1 Kill Ludo room code, not a Ludo Classic room code.',
} as const;

export const CLASSIC_HINDI_ROOM_CODE_WARNING_COPY = {
  title: 'IMPORTANT — LUDO CLASSIC ROOM CODE',
  paragraphs: [
    'आप Ludo Classic मैच में प्रवेश कर रहे हैं।',
    'कृपया केवल ऑफिशियल Ludo Classic मोड में बनाया गया रूम कोड ही डालें।',
    '1 Kill / 1 Goti Ludo का रूम कोड बिल्कुल न डालें।',
    'यदि आप Ludo Classic की जगह 1 Kill / 1 Goti का रूम कोड डालते हैं, तो आपका विरोधी इस मैच की शिकायत कर सकता है। यदि एडमिन जाँच के बाद यह पुष्टि करता है कि आपने गलत गेम मोड का रूम कोड जमा किया है, तो आप पर ₹100 का जुर्माना लगाया जा सकता है।',
    'ऐसी स्थिति में आपकी मैच की राशि वापस नहीं की जा सकती और नियमों के अनुसार सही रूम कोड तथा सबूत देने वाले खिलाड़ी को राशि दे दी जाएगी।',
    'रूम कोड जमा करने से पहले गेम मोड की अच्छी तरह जाँच कर लें।',
  ],
  checkboxLabel: 'मैंने चेतावनी पढ़ ली है और गेम मोड की पुष्टि करता/करती हूँ।',
} as const;

export const ONE_KILL_HINDI_ROOM_CODE_WARNING_COPY = {
  title: 'IMPORTANT — 1 KILL LUDO ROOM CODE',
  paragraphs: [
    'आप 1 Kill Ludo मैच में प्रवेश कर रहे हैं।',
    'कृपया केवल ऑफिशियल 1 Kill / 1 Goti Ludo मोड में बनाया गया रूम कोड ही डालें।',
    'Ludo Classic का रूम कोड बिल्कुल न डालें।',
    'यदि आप 1 Kill की जगह Ludo Classic का रूम कोड डालते हैं, तो आपका विरोधी इस मैच की शिकायत कर सकता है। यदि एडमिन जाँच के बाद यह पुष्टि करता है कि आपने गलत गेम मोड का रूम कोड जमा किया है, तो आप पर ₹100 का जुर्माना लगाया जा सकता है।',
    'ऐसी स्थिति में आपकी मैच की राशि वापस नहीं की जा सकती और नियमों के अनुसार सही रूम कोड तथा सबूत देने वाले खिलाड़ी को राशि दी जा सकती है।',
    'रूम कोड जमा करने से पहले गेम मोड की अच्छी तरह जाँच कर लें।',
  ],
  checkboxLabel: 'मैंने चेतावनी पढ़ ली है और गेम मोड की पुष्टि करता/करती हूँ।',
} as const;

export function isValidGameMode(raw: unknown): raw is GameMode {
  return raw === GAME_MODES.CLASSIC || raw === GAME_MODES.ONE_KILL;
}

export function getVerifiedGameMode(raw?: unknown): GameMode | null {
  return isValidGameMode(raw) ? raw : null;
}

export function isRecordAmbiguousGameMode(
  record: { gameMode?: unknown; gameModeNeedsAdminReview?: unknown; gameModeStatus?: unknown } | null | undefined
): boolean {
  if (!record) return true;
  if (record.gameModeNeedsAdminReview === true || record.gameModeStatus === 'AMBIGUOUS_NEEDS_REVIEW') {
    return true;
  }
  return !isValidGameMode(record.gameMode);
}

export function isRecordInGameMode(
  record: { gameMode?: unknown; gameModeNeedsAdminReview?: unknown; gameModeStatus?: unknown } | null | undefined,
  targetMode: GameMode
): boolean {
  if (!record || isRecordAmbiguousGameMode(record)) return false;
  return record.gameMode === targetMode;
}

/**
 * Returns true when a match is governed by a Wrong Game Mode report and must appear
 * strictly in the Wrong Game Mode Disputes queue (not general Disputes & Evidence).
 */
export function isWrongModeOnlyDisputeMatch(
  match: {
    wrongModeReportId?: string | null;
    wrongModeReportIds?: string[] | null;
    wrongModeDisputeOutcome?: string | null;
    resolutionMethod?: string | null;
  } | null | undefined
): boolean {
  if (!match) return false;
  if (
    match.resolutionMethod === 'ADMIN_ONE_KILL_WRONG_MODE_VERIFIED' ||
    match.resolutionMethod === 'ADMIN_CLASSIC_WRONG_MODE_VERIFIED'
  ) {
    return true;
  }
  const hasReport =
    Boolean(match.wrongModeReportId) ||
    (Array.isArray(match.wrongModeReportIds) && match.wrongModeReportIds.length > 0);
  if (!hasReport) return false;

  if (match.wrongModeDisputeOutcome === REPORT_STATUSES.REJECTED) {
    return false;
  }
  return true;
}

export function normalizeGameMode(raw?: unknown): GameMode {
  return raw === GAME_MODES.ONE_KILL ? GAME_MODES.ONE_KILL : GAME_MODES.CLASSIC;
}

export function getGameModeLabel(mode?: unknown): string {
  return normalizeGameMode(mode) === GAME_MODES.ONE_KILL
    ? '1 Goti / 1 Kill Ludo'
    : 'Ludo Classic';
}

/**
 * Strips non-digit characters and caps game amount input to at most 7 digits.
 */
export function sanitizeGameAmountInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, MAX_GAME_AMOUNT_DIGITS);
}

/**
 * Validates a public game entry amount (10 up to 7 digits / 9,999,999 coins).
 */
export function validateGameEntryAmount(raw: unknown): {
  valid: boolean;
  amount: number;
  error?: string;
} {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    return { valid: false, amount: 0, error: 'Invalid entry amount' };
  }
  if (raw < MIN_GAME_AMOUNT) {
    return { valid: false, amount: raw, error: `Minimum entry amount is ${MIN_GAME_AMOUNT} coins.` };
  }
  if (raw > MAX_GAME_AMOUNT) {
    return {
      valid: false,
      amount: raw,
      error: `Maximum entry amount is ${MAX_GAME_AMOUNT.toLocaleString('en-US')} coins (${MAX_GAME_AMOUNT_DIGITS} digits).`,
    };
  }
  return { valid: true, amount: raw };
}
