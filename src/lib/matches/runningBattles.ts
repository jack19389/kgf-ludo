import {
  FINALIZED_MATCH_STATUSES,
  GameMode,
  isRecordAmbiguousGameMode,
  isRecordInGameMode,
  MATCH_STATUSES,
  normalizeGameMode,
} from './constants';
import { calculateMatchFee, FeeConfig } from '../utils/fee';

export const MAX_RUNNING_BATTLES = 10;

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
}

export interface PlayerAvatarProfile {
  displayName?: string | null;
  photoURL?: string | null;
  avatarUrl?: string | null;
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

  const eligible = matches.filter((m) => isEligibleRunningBattle(m, activeMode));

  eligible.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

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
      typeof (profileA?.photoURL || profileA?.avatarUrl || m.playerAAvatar) === 'string' &&
      (profileA?.photoURL || profileA?.avatarUrl || m.playerAAvatar).startsWith('https://')
        ? String(profileA?.photoURL || profileA?.avatarUrl || m.playerAAvatar)
        : null;

    const playerBAvatar =
      typeof (profileB?.photoURL || profileB?.avatarUrl || m.playerBAvatar) === 'string' &&
      (profileB?.photoURL || profileB?.avatarUrl || m.playerBAvatar).startsWith('https://')
        ? String(profileB?.photoURL || profileB?.avatarUrl || m.playerBAvatar)
        : null;

    return {
      id,
      gameMode: activeMode,
      entryAmount,
      winnerPrize,
      playerAName,
      playerBName,
      playerAAvatar,
      playerBAvatar,
      badgeStatus: resolveRunningBattleBadgeStatus(m),
      rawStatus: String(m.status || ''),
      createdAt: Number(m.createdAt || 0),
    };
  });
}
