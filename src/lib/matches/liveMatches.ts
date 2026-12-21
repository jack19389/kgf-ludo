import {
  GAME_MODES,
  GameMode,
  MATCH_STATUSES,
  getVerifiedGameMode,
} from './constants';

export const LIVE_MATCHES_COLLECTION = 'liveMatches';
export const MAX_LIVE_MATCHES_DISPLAY = 10;

export const LIVE_MATCH_ACTIVE_STATUSES: readonly string[] = [
  MATCH_STATUSES.PLAYING,
  MATCH_STATUSES.ROOM_CODE_SUBMITTED,
  'ROOM_READY',
];

export interface LiveMatchPublicRecord {
  matchId: string;
  playerAName: string;
  playerBName: string;
  entryAmount: number;
  gameMode: GameMode;
  status: string;
  startedAt: number;
  updatedAt: number;
}

function isPlaceholderOrTestId(id: unknown): boolean {
  if (typeof id !== 'string') return true;
  const trimmed = id.trim();
  if (!trimmed) return true;
  const upper = trimmed.toUpperCase();
  return (
    upper.startsWith('MOCK_') ||
    upper.startsWith('DEMO_') ||
    upper.startsWith('TEST_')
  );
}

/**
 * Ensures public live-match display names never expose emails or phone numbers.
 */
export function sanitizePublicPlayerName(
  rawName: unknown,
  fallback: string = 'Player'
): string {
  if (typeof rawName !== 'string') return fallback;
  const trimmed = rawName.trim();
  if (!trimmed) return fallback;

  // Mask email addresses
  if (trimmed.includes('@')) {
    const local = trimmed.split('@')[0]?.trim() || '';
    if (!local) return fallback;
    return local.length > 2 ? `${local.slice(0, 2)}***` : fallback;
  }

  // Mask raw phone numbers (9+ digits)
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (/^\+?[\d\s\-()]{8,}$/.test(trimmed) && digitsOnly.length >= 8) {
    return `Player ${digitsOnly.slice(-4)}`;
  }

  return trimmed.slice(0, 32);
}

/**
 * Checks whether a match document represents a genuine, two-player, actively playing
 * public match (excluding waiting listings, cancelled, completed, settled, disputed,
 * frozen, or test/demo matches).
 */
export function isEligibleLiveMatch(matchData: Record<string, any> | null | undefined): boolean {
  if (!matchData) return false;
  if (matchData.temporaryMatchmakingOnly === true) return false;
  if (matchData.isDemo === true || matchData.isTest === true || matchData.demo === true) {
    return false;
  }
  if (
    matchData.settled === true ||
    matchData.decisionFinalized === true ||
    matchData.frozen === true
  ) {
    return false;
  }

  const matchId = typeof matchData.matchId === 'string' ? matchData.matchId.trim() : '';
  if (!matchId || isPlaceholderOrTestId(matchId)) return false;

  const playerA = typeof matchData.playerA === 'string' ? matchData.playerA.trim() : '';
  const playerB = typeof matchData.playerB === 'string' ? matchData.playerB.trim() : '';
  if (isPlaceholderOrTestId(playerA) || isPlaceholderOrTestId(playerB) || playerA === playerB) {
    return false;
  }

  const gameMode = getVerifiedGameMode(matchData.gameMode);
  if (!gameMode) return false;

  const entryAmount = Number(matchData.entryAmount ?? matchData.entryFee ?? 0);
  if (!Number.isFinite(entryAmount) || entryAmount <= 0) return false;

  const status = typeof matchData.status === 'string' ? matchData.status : '';
  if (!LIVE_MATCH_ACTIVE_STATUSES.includes(status)) return false;

  // An active playing / room-code-submitted match must have an entered room code
  const roomCode = typeof matchData.roomCode === 'string' ? matchData.roomCode.trim() : '';
  if (!roomCode) return false;

  return true;
}

/**
 * Builds the minimal sanitized public projection stored in `liveMatches/{matchId}`.
 * Explicitly strips UIDs, room codes, phones, emails, balances, and evidence URLs.
 */
export function buildLiveMatchPublicRecord(
  matchData: Record<string, any>,
  fallbackMatchId?: string,
  now: number = Date.now()
): LiveMatchPublicRecord | null {
  const matchId = String(matchData?.matchId || fallbackMatchId || '').trim();
  const normalizedData: Record<string, any> = { ...matchData, matchId };
  if (!isEligibleLiveMatch(normalizedData)) {
    return null;
  }

  const gameMode = getVerifiedGameMode(normalizedData.gameMode) ?? GAME_MODES.CLASSIC;
  const startedAtRaw = Number(
    normalizedData.playingStartedAt ||
      normalizedData.roomCodeSubmittedAt ||
      normalizedData.matchedAt ||
      normalizedData.createdAt ||
      now
  );
  const startedAt = Number.isFinite(startedAtRaw) && startedAtRaw > 0 ? startedAtRaw : now;

  return {
    matchId,
    playerAName: sanitizePublicPlayerName(normalizedData.playerAName, 'Player A'),
    playerBName: sanitizePublicPlayerName(normalizedData.playerBName, 'Player B'),
    entryAmount: Number(normalizedData.entryAmount ?? normalizedData.entryFee ?? 0),
    gameMode,
    status: String(normalizedData.status),
    startedAt,
    updatedAt: now,
  };
}

/**
 * Atomically updates or deletes the sanitized `liveMatches/{matchId}` document inside
 * any Firestore transaction whenever a match transitions into or out of active play.
 * Uses only writes (set/delete) so it never violates Firestore read-before-write ordering.
 */
export function syncLiveMatchInTx(
  transaction: any,
  db: any,
  params: {
    matchId: string;
    matchData: Record<string, any> | null | undefined;
    now?: number;
  }
) {
  const matchId = String(params.matchData?.matchId || params.matchId || '').trim();
  if (!matchId || !db || typeof db.collection !== 'function') return;

  const liveRef = db.collection(LIVE_MATCHES_COLLECTION).doc(matchId);
  const now = params.now ?? Date.now();
  const publicRecord = params.matchData
    ? buildLiveMatchPublicRecord(params.matchData, matchId, now)
    : null;

  if (publicRecord) {
    if (typeof transaction?.set === 'function') {
      transaction.set(liveRef, publicRecord);
    }
  } else if (typeof transaction?.delete === 'function') {
    transaction.delete(liveRef);
  }
}

/**
 * Reconciles active matches from `matches` into `liveMatches` using a bounded status query
 * (no full collection scan). Useful for backfilling pre-existing active matches.
 */
export async function syncActiveLiveMatches(
  db: any,
  now: number = Date.now()
): Promise<{ syncedCount: number; removedCount: number }> {
  const activeStatuses = [...LIVE_MATCH_ACTIVE_STATUSES];
  const [activeMatchesSnap, existingLiveSnap] = await Promise.all([
    db.collection('matches').where('status', 'in', activeStatuses).limit(25).get(),
    db.collection(LIVE_MATCHES_COLLECTION).limit(30).get(),
  ]);

  const activeRecords = new Map<string, LiveMatchPublicRecord>();
  activeMatchesSnap.forEach((docSnap: any) => {
    const data = docSnap.data();
    const record = buildLiveMatchPublicRecord(data, docSnap.id, now);
    if (record) {
      activeRecords.set(record.matchId, record);
    }
  });

  const existingIds = new Set<string>();
  existingLiveSnap.forEach((docSnap: any) => {
    existingIds.add(docSnap.id);
  });

  let syncedCount = 0;
  let removedCount = 0;

  // Write missing or updated active records
  for (const [matchId, record] of activeRecords.entries()) {
    await db.collection(LIVE_MATCHES_COLLECTION).doc(matchId).set(record);
    syncedCount += 1;
  }

  // Delete any stale docs that are no longer active
  for (const oldId of existingIds) {
    if (!activeRecords.has(oldId)) {
      await db.collection(LIVE_MATCHES_COLLECTION).doc(oldId).delete();
      removedCount += 1;
    }
  }

  return { syncedCount, removedCount };
}

/**
 * Validates, deduplicates, sorts (newest started first), and caps client snapshot records at 10.
 */
export function normalizeLiveMatchesList(
  rawDocs: Array<Record<string, any>>,
  maxCount: number = MAX_LIVE_MATCHES_DISPLAY
): LiveMatchPublicRecord[] {
  const deduped = new Map<string, LiveMatchPublicRecord>();

  for (const raw of rawDocs) {
    if (!raw || raw.isDemo === true || raw.isTest === true) continue;
    const matchId = typeof raw.matchId === 'string' ? raw.matchId.trim() : '';
    if (!matchId || isPlaceholderOrTestId(matchId)) continue;

    const status = typeof raw.status === 'string' ? raw.status : '';
    if (!LIVE_MATCH_ACTIVE_STATUSES.includes(status)) continue;

    const gameMode = getVerifiedGameMode(raw.gameMode);
    if (!gameMode) continue;

    const entryAmount = Number(raw.entryAmount ?? 0);
    if (!Number.isFinite(entryAmount) || entryAmount <= 0) continue;

    const playerAName = sanitizePublicPlayerName(raw.playerAName, '');
    const playerBName = sanitizePublicPlayerName(raw.playerBName, '');
    if (!playerAName || !playerBName) continue;

    const startedAt = Number(raw.startedAt || 0);
    if (!Number.isFinite(startedAt) || startedAt <= 0) continue;

    const existing = deduped.get(matchId);
    if (!existing || Number(raw.updatedAt || 0) >= existing.updatedAt) {
      deduped.set(matchId, {
        matchId,
        playerAName,
        playerBName,
        entryAmount,
        gameMode,
        status,
        startedAt,
        updatedAt: Number(raw.updatedAt || startedAt),
      });
    }
  }

  return Array.from(deduped.values())
    .sort((a, b) => b.startedAt - a.startedAt || b.updatedAt - a.updatedAt)
    .slice(0, maxCount);
}

export function getLiveMatchStatusLabel(status?: string): string {
  switch (status) {
    case MATCH_STATUSES.PLAYING:
      return 'Live Playing';
    case MATCH_STATUSES.ROOM_CODE_SUBMITTED:
    case 'ROOM_READY':
      return 'In Progress';
    default:
      return 'Live';
  }
}

export function formatLiveMatchStartTime(startedAt: number, now: number = Date.now()): string {
  if (!Number.isFinite(startedAt) || startedAt <= 0) return 'Just now';
  const clock = new Date(startedAt).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
  const diffSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (diffSec < 60) return `${clock} • Just started`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${clock} • ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${clock} • ${diffHr}h ago`;
}
