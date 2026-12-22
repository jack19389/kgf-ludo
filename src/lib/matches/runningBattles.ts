import {
  FINALIZED_MATCH_STATUSES,
  GameMode,
  isRecordAmbiguousGameMode,
  isRecordInGameMode,
  isValidGameMode,
  MATCH_STATUSES,
  normalizeGameMode,
} from './constants';
import { calculateMatchFee, FeeConfig } from '../utils/fee';

export const MAX_RUNNING_BATTLES = 10;
export const LIVE_MATCHES_COLLECTION = 'liveMatches';

export type RunningBattleBadgeStatus = 'LIVE' | 'PENDING' | 'CONFLICT';

export interface RunningBattleSummary {
  id: string;
  gameMode: GameMode;
  entryAmount: number;
  winnerPrize: number;
  playerAName: string;
  playerBName: string;
  playerAAvatar: string | null;
  playerBAvatar: string | null;
  badgeStatus: RunningBattleBadgeStatus;
  rawStatus: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlayerAvatarProfile {
  displayName?: string | null;
  photoURL?: string | null;
  avatarUrl?: string | null;
}

export function sanitizePublicAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.startsWith('https://') ? trimmed : null;
}

/**
 * Classifies a running match into one of the three reference visual pill states:
 * - CONFLICT (red): disputed, frozen, admin review, or no-evidence conflict
 * - PENDING (amber): waiting for room code or awaiting result/evidence deadline
 * - LIVE (green): room code submitted / actively playing
 */
export function resolveRunningBattleBadgeStatus(match: {
  status?: unknown;
  frozen?: unknown;
}): RunningBattleBadgeStatus {
  const status = typeof match.status === 'string' ? match.status : '';
  if (
    match.frozen === true ||
    status === MATCH_STATUSES.DISPUTED ||
    status === MATCH_STATUSES.ADMIN_REVIEW ||
    status === MATCH_STATUSES.NO_EVIDENCE
  ) {
    return 'CONFLICT';
  }

  if (
    status === MATCH_STATUSES.WAITING_FOR_ROOM_CODE ||
    status === MATCH_STATUSES.MATCH_READY ||
    status === MATCH_STATUSES.RESULT_PENDING ||
    status === MATCH_STATUSES.EVIDENCE_SUBMISSION_OPEN ||
    status === MATCH_STATUSES.EVIDENCE_SUBMITTED ||
    status === MATCH_STATUSES.AWAITING_DEADLINE ||
    status === MATCH_STATUSES.AUTO_WINNER_PROVISIONAL ||
    status === MATCH_STATUSES.MATCH_COMPLETED ||
    status === 'MATCHED'
  ) {
    return 'PENDING';
  }

  return 'LIVE';
}

/**
 * Returns true if a Firestore match record is an active, real, two-player running
 * battle belonging strictly to `targetMode` (excluding settled, finalized, cancelled,
 * temporary, ambiguous, or single-player waiting records).
 */
export function isEligibleRunningBattle(
  match: Record<string, any> | null | undefined,
  targetMode: GameMode
): boolean {
  if (!match) return false;
  if (match.temporaryMatchmakingOnly === true) return false;
  if (match.settled === true || match.decisionFinalized === true) return false;
  if (!match.playerA || !match.playerB) return false;

  const status = typeof match.status === 'string' ? match.status : '';
  if (!status || FINALIZED_MATCH_STATUSES.includes(status)) return false;
  if (status === MATCH_STATUSES.WAITING_FOR_PLAYER || status === 'WAITING') return false;

  if (isRecordAmbiguousGameMode(match)) return false;
  return isRecordInGameMode(match, targetMode);
}

export interface LiveMatchProjection extends RunningBattleSummary {
  matchId: string;
  status: string;
  isLiveMatchProjection: true;
  gameModeVerified: true;
  gameModeStatus: 'VERIFIED';
}

export function isEligibleLiveProjection(
  record: Record<string, any> | null | undefined,
  targetMode: GameMode
): boolean {
  if (!record) return false;
  if (record.temporaryMatchmakingOnly === true) return false;
  if (record.settled === true || record.decisionFinalized === true) return false;
  const status = typeof record.status === 'string' ? record.status : typeof record.rawStatus === 'string' ? record.rawStatus : '';
  if (!status || FINALIZED_MATCH_STATUSES.includes(status)) return false;
  if (status === MATCH_STATUSES.WAITING_FOR_PLAYER || status === 'WAITING') return false;
  if (isRecordAmbiguousGameMode(record)) return false;
  if (!isRecordInGameMode(record, targetMode)) return false;

  const hasIds = Boolean(record.playerA && record.playerB);
  const isProjection =
    record.isLiveMatchProjection === true &&
    Boolean(record.playerAName) &&
    Boolean(record.playerBName);
  return hasIds || isProjection;
}

function getLatestActivityAt(record: Record<string, any>): number {
  const candidates = [
    record.updatedAt,
    record.evidenceSubmittedAt,
    record.roomCodeSubmittedAt,
    record.matchedAt,
    record.matchReadyAt,
    record.createdAt,
  ];
  let best = 0;
  for (const val of candidates) {
    const num = Number(val || 0);
    if (Number.isFinite(num) && num > best) best = num;
  }
  return best;
}

/**
 * Builds sanitized, public-safe Running Battle card summaries capped at `limit` (default 10).
 * Never exposes room codes, phone numbers, emails, or internal user IDs.
 */
export function buildRunningBattleSummaries(
  matches: Array<Record<string, any>>,
  options: {
    gameMode: GameMode;
    userProfiles?: Record<string, PlayerAvatarProfile>;
    feeConfig?: Partial<FeeConfig>;
    limit?: number;
  }
): RunningBattleSummary[] {
  const activeMode = normalizeGameMode(options.gameMode);
  const profiles = options.userProfiles || {};
  const maxItems = Math.max(1, Math.min(options.limit ?? MAX_RUNNING_BATTLES, MAX_RUNNING_BATTLES));

  const eligible = matches.filter((m) => isEligibleLiveProjection(m, activeMode));

  eligible.sort((a, b) => getLatestActivityAt(b) - getLatestActivityAt(a));

  return eligible.slice(0, maxItems).map((m) => {
    const id = String(m.matchId || m.id || '');
    const entryAmount = Number(m.entryAmount || m.entryFee || 0);
    const fee = calculateMatchFee(entryAmount, 2, options.feeConfig);
    const winnerPrize =
      typeof m.winnerPrize === 'number' && Number.isFinite(m.winnerPrize) && m.winnerPrize > 0
        ? m.winnerPrize
        : fee.winnerPrize;

    const playerAId = String(m.playerA || '');
    const playerBId = String(m.playerB || '');
    const profileA = profiles[playerAId];
    const profileB = profiles[playerBId];

    const playerAName =
      String(profileA?.displayName || m.playerAName || 'Player 1').trim() || 'Player 1';
    const playerBName =
      String(profileB?.displayName || m.playerBName || 'Player 2').trim() || 'Player 2';

    const playerAAvatar =
      sanitizePublicAvatarUrl(profileA?.photoURL) ||
      sanitizePublicAvatarUrl(profileA?.avatarUrl) ||
      sanitizePublicAvatarUrl(m.playerAAvatar);

    const playerBAvatar =
      sanitizePublicAvatarUrl(profileB?.photoURL) ||
      sanitizePublicAvatarUrl(profileB?.avatarUrl) ||
      sanitizePublicAvatarUrl(m.playerBAvatar);

    const createdAt = Number(m.createdAt || 0);
    const updatedAt = getLatestActivityAt(m) || createdAt;

    return {
      id,
      gameMode: activeMode,
      entryAmount,
      winnerPrize,
      playerAName,
      playerBName,
      playerAAvatar,
      playerBAvatar,
      badgeStatus: resolveRunningBattleBadgeStatus({
        status: m.rawStatus || m.status,
        frozen: m.frozen,
      }),
      rawStatus: String(m.rawStatus || m.status || ''),
      createdAt,
      updatedAt,
    };
  });
}

export function buildLiveMatchProjection(
  matchId: string,
  match: Record<string, any>,
  options: {
    userProfiles?: Record<string, PlayerAvatarProfile>;
    feeConfig?: Partial<FeeConfig>;
    now?: number;
  } = {}
): LiveMatchProjection | null {
  if (!match || !isValidGameMode(match.gameMode)) return null;
  if (!isEligibleRunningBattle(match, match.gameMode)) return null;

  const [summary] = buildRunningBattleSummaries(
    [{ ...match, id: matchId, matchId, updatedAt: match.updatedAt ?? options.now ?? match.createdAt }],
    {
      gameMode: match.gameMode,
      userProfiles: options.userProfiles,
      feeConfig: options.feeConfig,
      limit: 1,
    }
  );
  if (!summary) return null;

  return {
    ...summary,
    matchId,
    status: summary.rawStatus,
    isLiveMatchProjection: true,
    gameModeVerified: true,
    gameModeStatus: 'VERIFIED',
  };
}

/**
 * Synchronizes the public-safe `liveMatches/{matchId}` projection inside the caller's
 * Firestore transaction WITHOUT executing any reads (no read-after-write hazard).
 */
export function syncLiveMatchInTransaction(
  db: any,
  transaction: any,
  matchId: string,
  matchData: Record<string, any> | null | undefined,
  options: {
    userProfiles?: Record<string, PlayerAvatarProfile>;
    feeConfig?: Partial<FeeConfig>;
    now?: number;
  } = {}
): void {
  if (!db || !transaction || !matchId) return;
  const liveRef = db.collection(LIVE_MATCHES_COLLECTION).doc(matchId);
  const projection = matchData
    ? buildLiveMatchProjection(matchId, matchData, options)
    : null;

  if (projection) {
    if (typeof transaction.set === 'function') {
      transaction.set(liveRef, projection);
    }
  } else if (typeof transaction.delete === 'function') {
    transaction.delete(liveRef);
  }
}

export function mergeAndCapRunningBattles(
  primary: Array<Record<string, any>>,
  secondary: Array<Record<string, any>>,
  options: {
    gameMode: GameMode;
    excludeIds?: Set<string>;
    feeConfig?: Partial<FeeConfig>;
    limit?: number;
  }
): RunningBattleSummary[] {
  const activeMode = normalizeGameMode(options.gameMode);
  const exclude = options.excludeIds || new Set<string>();
  const byId = new Map<string, Record<string, any>>();

  const ingest = (list: Array<Record<string, any>>) => {
    for (const item of list) {
      const id = String(item.matchId || item.id || '').trim();
      if (!id || exclude.has(id)) continue;
      if (!isEligibleLiveProjection(item, activeMode)) continue;
      const existing = byId.get(id);
      if (!existing || getLatestActivityAt(item) >= getLatestActivityAt(existing)) {
        byId.set(id, { ...item, id, matchId: id });
      }
    }
  };

  ingest(secondary);
  ingest(primary);

  return buildRunningBattleSummaries(Array.from(byId.values()), {
    gameMode: activeMode,
    feeConfig: options.feeConfig,
    limit: options.limit ?? MAX_RUNNING_BATTLES,
  });
}
