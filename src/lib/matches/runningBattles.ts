import {
  FINALIZED_MATCH_STATUSES,
  GAME_MODES,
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

export const RUNNING_BATTLES_SETTINGS_COLLECTION = 'settings';
export const RUNNING_BATTLES_SETTINGS_DOC_ID = 'runningBattles';
export const RUNNING_BATTLES_ADMIN_META_DOC_ID = 'runningBattlesAdminMeta';
export const RUNNING_BATTLES_HISTORY_COLLECTION = 'runningBattlesConfigHistory';

export const RUNNING_BATTLES_POOL_DEFAULT = 100;
export const RUNNING_BATTLES_POOL_MIN = 10;
export const RUNNING_BATTLES_POOL_MAX = 200;

export const RUNNING_BATTLES_CARDS_DEFAULT = 10;
export const RUNNING_BATTLES_CARDS_MIN = 1;
export const RUNNING_BATTLES_CARDS_MAX = 25;

export const RUNNING_BATTLES_INTERVAL_DEFAULT = 5;
export const RUNNING_BATTLES_INTERVAL_MIN = 3;
export const RUNNING_BATTLES_INTERVAL_MAX = 300;
export const RUNNING_BATTLES_INTERVAL_PRESETS = [5, 10, 15, 20, 30] as const;

export const RUNNING_BATTLES_SIM_DEFAULT = 30;
export const RUNNING_BATTLES_SIM_MIN = 1;
export const RUNNING_BATTLES_SIM_MAX = 60;

export interface RunningBattlesModeConfig {
  autoRotateEnabled: boolean;
  maxPoolSize: number;
  cardsPerSet: number;
  rotationIntervalSeconds: number;
  shuffleEnabled: boolean;
  simulatedFallbackEnabled: boolean;
  maxSimulatedCards: number;
  rotationEpoch: number;
  resetCounter: number;
  simulatedRefreshCounter: number;
  updatedAt: number;
}

export interface RunningBattlesPublicSettings {
  modes: Record<GameMode, RunningBattlesModeConfig>;
  updatedAt: number;
}

export interface RunningBattlesAdminMeta {
  modes: Record<
    GameMode,
    {
      updatedAt: number;
      updatedBy: string;
      updatedByName: string;
      updatedByEmail: string;
    }
  >;
  updatedAt: number;
  updatedBy: string;
  updatedByName: string;
  updatedByEmail: string;
}

export function createDefaultRunningBattlesModeConfig(
  updatedAt: number = 0
): RunningBattlesModeConfig {
  return {
    autoRotateEnabled: true,
    maxPoolSize: RUNNING_BATTLES_POOL_DEFAULT,
    cardsPerSet: RUNNING_BATTLES_CARDS_DEFAULT,
    rotationIntervalSeconds: RUNNING_BATTLES_INTERVAL_DEFAULT,
    shuffleEnabled: true,
    simulatedFallbackEnabled: true,
    maxSimulatedCards: RUNNING_BATTLES_SIM_DEFAULT,
    rotationEpoch: 1,
    resetCounter: 1,
    simulatedRefreshCounter: 1,
    updatedAt,
  };
}

export const DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS: RunningBattlesPublicSettings = {
  modes: {
    CLASSIC: createDefaultRunningBattlesModeConfig(0),
    ONE_KILL: createDefaultRunningBattlesModeConfig(0),
  },
  updatedAt: 0,
};

export function validateRunningBattlesModeConfigInput(
  raw: Record<string, any> | null | undefined,
  base: RunningBattlesModeConfig = createDefaultRunningBattlesModeConfig(0)
): { valid: true; config: RunningBattlesModeConfig } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Configuration object is required.' };
  }

  const autoRotateEnabled =
    typeof raw.autoRotateEnabled === 'boolean'
      ? raw.autoRotateEnabled
      : base.autoRotateEnabled;
  const shuffleEnabled =
    typeof raw.shuffleEnabled === 'boolean' ? raw.shuffleEnabled : base.shuffleEnabled;
  const simulatedFallbackEnabled =
    typeof raw.simulatedFallbackEnabled === 'boolean'
      ? raw.simulatedFallbackEnabled
      : base.simulatedFallbackEnabled;

  const maxPoolSize =
    raw.maxPoolSize !== undefined ? Number(raw.maxPoolSize) : base.maxPoolSize;
  if (
    !Number.isInteger(maxPoolSize) ||
    maxPoolSize < RUNNING_BATTLES_POOL_MIN ||
    maxPoolSize > RUNNING_BATTLES_POOL_MAX
  ) {
    return {
      valid: false,
      error: `Maximum pool size must be a whole number between ${RUNNING_BATTLES_POOL_MIN} and ${RUNNING_BATTLES_POOL_MAX}.`,
    };
  }

  const maxSimulatedCards =
    raw.maxSimulatedCards !== undefined
      ? Number(raw.maxSimulatedCards)
      : base.maxSimulatedCards;
  if (
    !Number.isInteger(maxSimulatedCards) ||
    maxSimulatedCards < RUNNING_BATTLES_SIM_MIN ||
    maxSimulatedCards > RUNNING_BATTLES_SIM_MAX
  ) {
    return {
      valid: false,
      error: `Maximum simulated cards must be a whole number between ${RUNNING_BATTLES_SIM_MIN} and ${RUNNING_BATTLES_SIM_MAX}.`,
    };
  }

  const cardsPerSet =
    raw.cardsPerSet !== undefined ? Number(raw.cardsPerSet) : base.cardsPerSet;
  if (
    !Number.isInteger(cardsPerSet) ||
    cardsPerSet < RUNNING_BATTLES_CARDS_MIN ||
    cardsPerSet > RUNNING_BATTLES_CARDS_MAX
  ) {
    return {
      valid: false,
      error: `Cards per set must be a whole number between ${RUNNING_BATTLES_CARDS_MIN} and ${RUNNING_BATTLES_CARDS_MAX}.`,
    };
  }
  if (cardsPerSet > maxPoolSize) {
    return {
      valid: false,
      error: 'Cards per set cannot exceed Maximum pool size.',
    };
  }

  const rotationIntervalSeconds =
    raw.rotationIntervalSeconds !== undefined
      ? Number(raw.rotationIntervalSeconds)
      : base.rotationIntervalSeconds;
  if (
    !Number.isInteger(rotationIntervalSeconds) ||
    rotationIntervalSeconds < RUNNING_BATTLES_INTERVAL_MIN ||
    rotationIntervalSeconds > RUNNING_BATTLES_INTERVAL_MAX
  ) {
    return {
      valid: false,
      error: `Rotation interval must be a whole number between ${RUNNING_BATTLES_INTERVAL_MIN} and ${RUNNING_BATTLES_INTERVAL_MAX} seconds.`,
    };
  }

  return {
    valid: true,
    config: {
      autoRotateEnabled,
      maxPoolSize,
      cardsPerSet,
      rotationIntervalSeconds,
      shuffleEnabled,
      simulatedFallbackEnabled,
      maxSimulatedCards,
      rotationEpoch:
        typeof base.rotationEpoch === 'number' && Number.isFinite(base.rotationEpoch)
          ? base.rotationEpoch
          : 1,
      resetCounter:
        typeof base.resetCounter === 'number' && Number.isFinite(base.resetCounter)
          ? base.resetCounter
          : 1,
      simulatedRefreshCounter:
        typeof base.simulatedRefreshCounter === 'number' &&
        Number.isFinite(base.simulatedRefreshCounter)
          ? base.simulatedRefreshCounter
          : 1,
      updatedAt: Number(base.updatedAt || 0),
    },
  };
}

export function sanitizeRunningBattlesModeConfig(
  raw: Record<string, any> | null | undefined
): RunningBattlesModeConfig {
  const defaults = createDefaultRunningBattlesModeConfig(0);
  if (!raw || typeof raw !== 'object') return defaults;

  const maxPoolNum = Number(raw.maxPoolSize);
  const maxPoolSize =
    Number.isInteger(maxPoolNum) &&
    maxPoolNum >= RUNNING_BATTLES_POOL_MIN &&
    maxPoolNum <= RUNNING_BATTLES_POOL_MAX
      ? maxPoolNum
      : defaults.maxPoolSize;

  const cardsNum = Number(raw.cardsPerSet);
  const cardsPerSet =
    Number.isInteger(cardsNum) &&
    cardsNum >= RUNNING_BATTLES_CARDS_MIN &&
    cardsNum <= RUNNING_BATTLES_CARDS_MAX
      ? Math.min(cardsNum, maxPoolSize)
      : Math.min(defaults.cardsPerSet, maxPoolSize);

  const intervalNum = Number(raw.rotationIntervalSeconds);
  const rotationIntervalSeconds =
    Number.isInteger(intervalNum) &&
    intervalNum >= RUNNING_BATTLES_INTERVAL_MIN &&
    intervalNum <= RUNNING_BATTLES_INTERVAL_MAX
      ? intervalNum
      : defaults.rotationIntervalSeconds;

  const simNum = Number(raw.maxSimulatedCards);
  const maxSimulatedCards =
    Number.isInteger(simNum) &&
    simNum >= RUNNING_BATTLES_SIM_MIN &&
    simNum <= RUNNING_BATTLES_SIM_MAX
      ? simNum
      : defaults.maxSimulatedCards;

  return {
    autoRotateEnabled:
      typeof raw.autoRotateEnabled === 'boolean'
        ? raw.autoRotateEnabled
        : defaults.autoRotateEnabled,
    maxPoolSize,
    cardsPerSet,
    rotationIntervalSeconds,
    shuffleEnabled:
      typeof raw.shuffleEnabled === 'boolean'
        ? raw.shuffleEnabled
        : defaults.shuffleEnabled,
    simulatedFallbackEnabled:
      typeof raw.simulatedFallbackEnabled === 'boolean'
        ? raw.simulatedFallbackEnabled
        : defaults.simulatedFallbackEnabled,
    maxSimulatedCards,
    rotationEpoch:
      typeof raw.rotationEpoch === 'number' && Number.isFinite(raw.rotationEpoch) && raw.rotationEpoch >= 1
        ? Math.floor(raw.rotationEpoch)
        : 1,
    resetCounter:
      typeof raw.resetCounter === 'number' && Number.isFinite(raw.resetCounter) && raw.resetCounter >= 1
        ? Math.floor(raw.resetCounter)
        : 1,
    simulatedRefreshCounter:
      typeof raw.simulatedRefreshCounter === 'number' &&
      Number.isFinite(raw.simulatedRefreshCounter) &&
      raw.simulatedRefreshCounter >= 1
        ? Math.floor(raw.simulatedRefreshCounter)
        : 1,
    updatedAt:
      typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

export function sanitizeRunningBattlesPublicSettings(
  raw: Record<string, any> | null | undefined
): RunningBattlesPublicSettings {
  const modesRaw = raw?.modes && typeof raw.modes === 'object' ? raw.modes : {};
  const classic = sanitizeRunningBattlesModeConfig(modesRaw[GAME_MODES.CLASSIC]);
  const oneKill = sanitizeRunningBattlesModeConfig(modesRaw[GAME_MODES.ONE_KILL]);
  return {
    modes: {
      CLASSIC: classic,
      ONE_KILL: oneKill,
    },
    updatedAt:
      typeof raw?.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : Math.max(classic.updatedAt, oneKill.updatedAt),
  };
}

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
  isSimulated?: boolean;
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
  if (!status || FINALIZED_MATCH_STATUSES.includes(status) || status === 'EXPIRED') return false;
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
  if (!status || FINALIZED_MATCH_STATUSES.includes(status) || status === 'EXPIRED') return false;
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
  const maxItems = Math.max(
    1,
    Math.min(options.limit ?? MAX_RUNNING_BATTLES, RUNNING_BATTLES_POOL_MAX)
  );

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

function sameOrderedIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Shuffles an eligible running battle pool using Fisher-Yates without mutating input,
 * and avoids immediately repeating the same first visible set when alternatives exist.
 */
export function shuffleRunningBattlePool(
  pool: RunningBattleSummary[],
  options: {
    cardsPerSet?: number;
    prevVisibleIds?: string[];
    randomFn?: () => number;
  } = {}
): RunningBattleSummary[] {
  const result = [...pool];
  if (result.length <= 1) return result;
  const rng = options.randomFn || Math.random;

  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }

  const cardsPerSet = Math.max(1, options.cardsPerSet ?? RUNNING_BATTLES_CARDS_DEFAULT);
  const prevIds = options.prevVisibleIds || [];
  if (result.length > cardsPerSet && prevIds.length > 0) {
    const firstSliceIds = result.slice(0, cardsPerSet).map((b) => b.id);
    if (sameOrderedIds(firstSliceIds, prevIds)) {
      const swapTargetIdx = cardsPerSet;
      const tmp = result[0];
      result[0] = result[swapTargetIdx];
      result[swapTargetIdx] = tmp;
    } else {
      const prevSet = new Set(prevIds);
      const firstSetMatchesAll =
        firstSliceIds.length === prevIds.length && firstSliceIds.every((id) => prevSet.has(id));
      if (firstSetMatchesAll) {
        const swapOutIdx = 0;
        const swapInIdx = result.findIndex((b, idx) => idx >= cardsPerSet && !prevSet.has(b.id));
        if (swapInIdx > 0) {
          const tmp = result[swapOutIdx];
          result[swapOutIdx] = result[swapInIdx];
          result[swapInIdx] = tmp;
        }
      }
    }
  }

  return result;
}

export function getRunningBattleSetWindow(
  orderedPool: RunningBattleSummary[],
  setIndex: number,
  cardsPerSet: number = RUNNING_BATTLES_CARDS_DEFAULT
): {
  totalSets: number;
  currentSetIndex: number;
  visibleBattles: RunningBattleSummary[];
} {
  const safePerSet = Math.max(1, Math.min(cardsPerSet, RUNNING_BATTLES_CARDS_MAX));
  if (orderedPool.length === 0) {
    return {
      totalSets: 1,
      currentSetIndex: 0,
      visibleBattles: [],
    };
  }
  const totalSets = Math.max(1, Math.ceil(orderedPool.length / safePerSet));
  const normalizedIdx = ((Math.floor(setIndex) % totalSets) + totalSets) % totalSets;
  const start = normalizedIdx * safePerSet;
  return {
    totalSets,
    currentSetIndex: normalizedIdx,
    visibleBattles: orderedPool.slice(start, start + safePerSet),
  };
}
