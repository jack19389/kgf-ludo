import { GAME_MODES, normalizeGameMode } from '@/lib/matches/constants';
import { getRealizedMatchPlatformFee, roundCurrency2 } from '@/lib/utils/fee';

export const PLATFORM_FEE_EARNINGS_COLLECTION = 'platformFeeEarnings';
export const IST_TIMEZONE = 'Asia/Kolkata';

export type DatePresetFilter =
  | 'ALL'
  | 'TODAY'
  | 'YESTERDAY'
  | 'LAST_7_DAYS'
  | 'LAST_30_DAYS'
  | 'THIS_MONTH'
  | 'PREVIOUS_MONTH'
  | 'CUSTOM';

export type FeeSortOrder = 'newest' | 'oldest';

export interface PlatformFeeEarningRecord {
  transactionId: string;
  settlementId: string;
  matchId: string;
  displayMatchId: string;
  gameMode: 'CLASSIC' | 'ONE_KILL';
  gameModeLabel: string;
  entryAmount: number;
  poolAmount: number;
  feePercent: number;
  originalPlatformFee: number;
  referralCommissionPercentage: number;
  referralCommissionDeducted: number;
  finalPlatformFee: number;
  winnerPrize: number;
  winnerExtraWinningAmount: number;
  winnerId: string;
  winnerName: string;
  settledAt: number;
  settledAtIso: string;
  settledDateIst: string; // YYYY-MM-DD
  settledMonthIst: string; // YYYY-MM
  settledDateDisplay: string; // e.g. 16 Dec 2026
  settledTimeDisplay: string; // e.g. 10:30 AM
  status: 'SETTLED';
  decisionMethod: string;
  settledBy: string;
  immutable: boolean;
  source: 'LEDGER' | 'RECONCILED';
  createdAt: number;
}

export interface PlatformFeeSummary {
  todayEarnings: number;
  todayMatchesCount: number;
  todayDateKey: string;
  todayDateLabel: string;
  yesterdayEarnings: number;
  yesterdayMatchesCount: number;
  yesterdayDateKey: string;
  yesterdayDateLabel: string;
  thisMonthEarnings: number;
  thisMonthMatchesCount: number;
  thisMonthKey: string;
  thisMonthLabel: string;
  lifetimeEarnings: number;
  lifetimeMatchesCount: number;
  totalOriginalFees: number;
  totalReferralDeducted: number;
}

export interface MonthlyPlatformFeeRow {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. December 2026
  settledMatchesCount: number;
  totalOriginalPlatformFee: number;
  totalReferralDeducted: number;
  finalPlatformFeeEarned: number;
}

export interface PlatformFeeFilterOptions {
  preset?: DatePresetFilter;
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  selectedDate?: string; // YYYY-MM-DD (single specific date inspector)
  search?: string;
  gameMode?: 'ALL' | 'CLASSIC' | 'ONE_KILL';
  status?: 'ALL' | 'SETTLED';
  sort?: FeeSortOrder;
  nowMs?: number;
}

export function getPlatformFeeDocId(matchId: string): string {
  return `FEE_${matchId}`;
}

export function toEpochMs(value: unknown, fallback: number = 0): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (value && typeof value === 'object' && 'toMillis' in (value as any)) {
    try {
      const ms = (value as { toMillis: () => number }).toMillis();
      if (Number.isFinite(ms) && ms > 0) return ms;
    } catch {
      // ignore
    }
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

export function getIstDateKey(epochMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(epochMs));

  const y = parts.find((p) => p.type === 'year')?.value || '1970';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export function getIstMonthKey(epochMs: number): string {
  return getIstDateKey(epochMs).slice(0, 7);
}

export function shiftIstDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = Date.UTC(y || 1970, (m || 1) - 1, d || 1);
  const shifted = new Date(utc + deltaDays * 86400000);
  const sy = shifted.getUTCFullYear();
  const sm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const sd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${sy}-${sm}-${sd}`;
}

export function getPreviousIstMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  if (m === 1) {
    return `${y - 1}-12`;
  }
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function formatIstDateLabel(epochMs: number): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(epochMs));
}

export function formatIstDateKeyLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  // Use noon UTC so IST conversion lands cleanly on the exact same calendar date
  return formatIstDateLabel(Date.UTC(y, m - 1, d, 6, 0, 0));
}

export function formatIstTimeLabel(epochMs: number): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date(epochMs))
    .toUpperCase();
}

export function formatMonthYearLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, 15, 6, 0, 0)));
}

export function formatInrCurrency(amount: number): string {
  const val = Number.isFinite(amount) ? roundCurrency2(amount) : 0;
  const hasDecimals = Math.abs(val - Math.round(val)) > 0.0001;
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function getGameModeDisplayName(mode: unknown): string {
  return normalizeGameMode(mode) === GAME_MODES.ONE_KILL ? '1 Kill Ludo' : 'Ludo Classic';
}

export function buildPlatformFeeEarningRecord(params: {
  matchId: string;
  displayMatchId?: string;
  settlementId?: string;
  gameMode: unknown;
  entryAmount: number;
  poolAmount: number;
  feePercent: number;
  originalPlatformFee: number;
  referralCommissionPercentage: number;
  referralCommissionAmount: number;
  finalPlatformFee: number;
  winnerPrize: number;
  winnerExtraWinningAmount: number;
  winnerId: string;
  winnerName?: string | null;
  settledAt: number;
  decisionMethod?: string;
  settledBy?: string;
}): Omit<PlatformFeeEarningRecord, 'settledDateDisplay' | 'settledTimeDisplay' | 'gameModeLabel' | 'source'> {
  const originalFee = Math.max(0, roundCurrency2(params.originalPlatformFee));
  const rawReferral = Math.max(0, roundCurrency2(params.referralCommissionAmount));
  const referralDeducted = Math.min(rawReferral, originalFee);
  const finalFee = Math.max(
    0,
    roundCurrency2(
      Number.isFinite(params.finalPlatformFee)
        ? params.finalPlatformFee
        : originalFee - referralDeducted
    )
  );
  const settledAt = toEpochMs(params.settledAt, Date.now());

  return {
    transactionId: getPlatformFeeDocId(params.matchId),
    settlementId: params.settlementId || `STL_${params.matchId}`,
    matchId: params.matchId,
    displayMatchId: params.displayMatchId || params.matchId,
    gameMode: normalizeGameMode(params.gameMode),
    entryAmount: Math.max(0, roundCurrency2(params.entryAmount)),
    poolAmount: Math.max(0, roundCurrency2(params.poolAmount)),
    feePercent: Math.max(0, roundCurrency2(params.feePercent)),
    originalPlatformFee: originalFee,
    referralCommissionPercentage: Math.max(0, roundCurrency2(params.referralCommissionPercentage)),
    referralCommissionDeducted: referralDeducted,
    finalPlatformFee: finalFee,
    winnerPrize: Math.max(0, roundCurrency2(params.winnerPrize)),
    winnerExtraWinningAmount: Math.max(0, roundCurrency2(params.winnerExtraWinningAmount)),
    winnerId: params.winnerId,
    winnerName: params.winnerName || 'Player',
    settledAt,
    settledAtIso: new Date(settledAt).toISOString(),
    settledDateIst: getIstDateKey(settledAt),
    settledMonthIst: getIstMonthKey(settledAt),
    status: 'SETTLED',
    decisionMethod: params.decisionMethod || 'SETTLED',
    settledBy: params.settledBy || 'SYSTEM',
    immutable: true,
    createdAt: settledAt,
  };
}

export function hydratePlatformFeeRecord(
  raw: Record<string, any>,
  source: 'LEDGER' | 'RECONCILED' = 'LEDGER'
): PlatformFeeEarningRecord {
  const matchId = String(raw.matchId || raw.id || '').replace(/^FEE_/, '');
  const settledAt = toEpochMs(raw.settledAt ?? raw.resolvedAt ?? raw.createdAt, Date.now());
  const originalFee = Math.max(
    0,
    roundCurrency2(Number(raw.originalPlatformFee ?? raw.platformFee ?? 0))
  );
  const referralDeducted = Math.min(
    originalFee,
    Math.max(
      0,
      roundCurrency2(Number(raw.referralCommissionDeducted ?? raw.referralCommissionAmount ?? 0))
    )
  );
  const finalFee = Math.max(
    0,
    roundCurrency2(
      typeof raw.finalPlatformFee === 'number' && Number.isFinite(raw.finalPlatformFee)
        ? raw.finalPlatformFee
        : originalFee - referralDeducted
    )
  );
  const normalizedMode = normalizeGameMode(raw.gameMode);

  return {
    transactionId: String(raw.transactionId || raw.id || getPlatformFeeDocId(matchId)),
    settlementId: String(raw.settlementId || `STL_${matchId}`),
    matchId,
    displayMatchId: String(raw.displayMatchId || matchId),
    gameMode: normalizedMode,
    gameModeLabel: getGameModeDisplayName(normalizedMode),
    entryAmount: Math.max(0, roundCurrency2(Number(raw.entryAmount ?? raw.entryFee ?? 0))),
    poolAmount: Math.max(0, roundCurrency2(Number(raw.poolAmount ?? 0))),
    feePercent: Math.max(0, roundCurrency2(Number(raw.feePercent ?? 0))),
    originalPlatformFee: originalFee,
    referralCommissionPercentage: Math.max(0, roundCurrency2(Number(raw.referralCommissionPercentage ?? 0))),
    referralCommissionDeducted: referralDeducted,
    finalPlatformFee: finalFee,
    winnerPrize: Math.max(0, roundCurrency2(Number(raw.winnerPrize ?? 0))),
    winnerExtraWinningAmount: Math.max(0, roundCurrency2(Number(raw.winnerExtraWinningAmount ?? 0))),
    winnerId: String(raw.winnerId || raw.verifiedWinner || 'Unknown'),
    winnerName: String(raw.winnerName || 'Player'),
    settledAt,
    settledAtIso: String(raw.settledAtIso || new Date(settledAt).toISOString()),
    settledDateIst: String(raw.settledDateIst || getIstDateKey(settledAt)),
    settledMonthIst: String(raw.settledMonthIst || getIstMonthKey(settledAt)),
    settledDateDisplay: formatIstDateLabel(settledAt),
    settledTimeDisplay: formatIstTimeLabel(settledAt),
    status: 'SETTLED',
    decisionMethod: String(raw.decisionMethod || raw.resolutionMethod || 'SETTLED'),
    settledBy: String(raw.settledBy || raw.resolvedBy || raw.decidedBy || 'SYSTEM'),
    immutable: true,
    source,
    createdAt: toEpochMs(raw.createdAt, settledAt),
  };
}

/**
 * Determines whether a match document represents a verified, settled winning match
 * whose final platform fee is eligible to be counted as platform earnings.
 * Strictly excludes pending, cancelled, rejected, draw, refunded, or unsettled/disputed matches.
 */
export function isEligibleSettledPlatformFeeMatch(match: any): boolean {
  if (!match || !match.playerB || match.temporaryMatchmakingOnly) {
    return false;
  }
  if (match.settled === false) {
    return false;
  }
  const status = String(match.status || '');
  const settlement = String(match.settlement || match.settlementStatus || '');
  const outcome = String(match.outcome || '');

  if (
    status === 'CANCELLED' ||
    status === 'REJECTED' ||
    status === 'DRAW_APPROVED' ||
    status === 'DISPUTED' ||
    status === 'PENDING' ||
    status === 'PLAYING' ||
    status === 'WAITING_FOR_PLAYER' ||
    status === 'MATCH_READY' ||
    status === 'WAITING_FOR_ROOM_CODE' ||
    status === 'ROOM_CODE_SUBMITTED' ||
    status === 'EVIDENCE_SUBMISSION_OPEN' ||
    status === 'AWAITING_DEADLINE' ||
    status === 'ADMIN_REVIEW' ||
    status === 'NO_EVIDENCE' ||
    settlement === 'REFUNDED' ||
    settlement === 'REJECTED' ||
    outcome === 'DRAW'
  ) {
    return false;
  }

  const isSettledWinning =
    status === 'COMPLETED' ||
    status === 'SETTLED' ||
    status === 'WINNER_APPROVED' ||
    (status === 'ADMIN_RESOLVED' &&
      Boolean(match.verifiedWinner) &&
      match.verifiedWinner !== 'DRAW');

  if (!isSettledWinning) {
    return false;
  }

  // Must have a verified non-draw winner or finalized winning settlement
  if (match.verifiedWinner === 'DRAW') {
    return false;
  }

  return true;
}

/**
 * Merges immutable `platformFeeEarnings` ledger docs with any legacy eligible settled winning
 * `settlements` / `matches` docs (deduplicated strictly by matchId so no match is ever counted twice).
 */
export function reconcilePlatformFeeRecords(params: {
  ledgerDocs: Record<string, any>[];
  settlementDocs?: Record<string, any>[];
  matchDocs?: Record<string, any>[];
}): PlatformFeeEarningRecord[] {
  const byMatchId = new Map<string, PlatformFeeEarningRecord>();

  // 1. Primary authoritative ledger (`platformFeeEarnings`)
  for (const doc of params.ledgerDocs) {
    const rawMatchId = String(doc.matchId || doc.id || '').replace(/^FEE_/, '');
    if (!rawMatchId || byMatchId.has(rawMatchId)) continue;
    byMatchId.set(rawMatchId, hydratePlatformFeeRecord(doc, 'LEDGER'));
  }

  // Index matches by id for name/fallback lookup
  const matchById = new Map<string, Record<string, any>>();
  for (const m of params.matchDocs || []) {
    const id = String(m.id || m.matchId || '');
    if (id) matchById.set(id, m);
  }

  // 2. Legacy `settlements` (`mode === 'WINNER'`) not yet in `platformFeeEarnings`
  for (const stl of params.settlementDocs || []) {
    const matchId = String(stl.matchId || '').trim();
    if (!matchId || byMatchId.has(matchId)) continue;
    if (stl.mode !== 'WINNER' || !stl.winnerId) continue;

    const linkedMatch = matchById.get(matchId);
    if (linkedMatch && !isEligibleSettledPlatformFeeMatch(linkedMatch)) continue;

    const settledAt = toEpochMs(linkedMatch?.settledAt ?? stl.createdAt, Date.now());
    const entryAmount = Number(stl.entryAmount ?? linkedMatch?.entryAmount ?? 0);
    const poolAmount = Number(stl.poolAmount ?? linkedMatch?.poolAmount ?? entryAmount * 2);
    const winnerPrize = Number(stl.winnerPrize ?? linkedMatch?.winnerPrize ?? 0);
    const originalPlatformFee = Number(
      stl.originalPlatformFee ?? stl.platformFee ?? Math.max(0, poolAmount - winnerPrize)
    );
    const referralCommissionAmount = Number(stl.referralCommissionAmount ?? 0);
    const finalPlatformFee =
      typeof stl.finalPlatformFee === 'number'
        ? stl.finalPlatformFee
        : Math.max(0, originalPlatformFee - Math.min(referralCommissionAmount, originalPlatformFee));

    const winnerName =
      linkedMatch?.winnerName ||
      (stl.winnerId === linkedMatch?.playerA
        ? linkedMatch?.playerAName
        : stl.winnerId === linkedMatch?.playerB
          ? linkedMatch?.playerBName
          : null) ||
      'Player';

    const built = buildPlatformFeeEarningRecord({
      matchId,
      displayMatchId: String(linkedMatch?.matchId || matchId),
      settlementId: String(stl.settlementId || `STL_${matchId}`),
      gameMode: stl.gameMode ?? linkedMatch?.gameMode,
      entryAmount,
      poolAmount,
      feePercent: Number(stl.feePercent ?? linkedMatch?.feePercent ?? 0),
      originalPlatformFee,
      referralCommissionPercentage: Number(stl.referralCommissionPercentage ?? 0),
      referralCommissionAmount,
      finalPlatformFee,
      winnerPrize,
      winnerExtraWinningAmount: Number(
        stl.winnerExtraWinningAmount ?? Math.max(0, winnerPrize - entryAmount)
      ),
      winnerId: String(stl.winnerId),
      winnerName,
      settledAt,
      decisionMethod: String(stl.decisionMethod || linkedMatch?.resolutionMethod || 'SETTLED'),
      settledBy: String(stl.decidedBy || linkedMatch?.resolvedBy || 'SYSTEM'),
    });

    byMatchId.set(matchId, hydratePlatformFeeRecord(built, 'RECONCILED'));
  }

  // 3. Any remaining eligible settled winning matches without `FEE_` or `STL_` record
  for (const m of params.matchDocs || []) {
    const matchId = String(m.id || m.matchId || '').trim();
    if (!matchId || byMatchId.has(matchId)) continue;
    if (!isEligibleSettledPlatformFeeMatch(m)) continue;

    const finalFee = getRealizedMatchPlatformFee(m);
    const entryAmount = Number(m.entryAmount ?? m.entryFee ?? 0);
    const poolAmount = Number(m.poolAmount ?? entryAmount * 2);
    const referralAmount = Math.max(0, Number(m.referralCommissionAmount ?? 0));
    const originalFee = Math.max(
      0,
      Number(m.originalPlatformFee ?? m.platformFee ?? finalFee + referralAmount)
    );
    const winnerId = String(m.verifiedWinner || m.resolvedWinner || '');
    const winnerName =
      m.winnerName ||
      (winnerId && winnerId === m.playerA
        ? m.playerAName
        : winnerId && winnerId === m.playerB
          ? m.playerBName
          : null) ||
      'Player';

    const settledAt = toEpochMs(m.settledAt ?? m.resolvedAt ?? m.updatedAt ?? m.createdAt, Date.now());
    const built = buildPlatformFeeEarningRecord({
      matchId,
      displayMatchId: String(m.matchId || matchId),
      settlementId: String(m.settlementId || `STL_${matchId}`),
      gameMode: m.gameMode,
      entryAmount,
      poolAmount,
      feePercent: Number(m.feePercent ?? 0),
      originalPlatformFee: originalFee,
      referralCommissionPercentage: Number(m.referralCommissionPercentage ?? 0),
      referralCommissionAmount: referralAmount,
      finalPlatformFee: finalFee,
      winnerPrize: Number(m.winnerPrize ?? Math.max(0, poolAmount - originalFee)),
      winnerExtraWinningAmount: Number(m.winnerExtraWinningAmount ?? 0),
      winnerId: winnerId || 'Unknown',
      winnerName,
      settledAt,
      decisionMethod: String(m.resolutionMethod || 'SETTLED'),
      settledBy: String(m.resolvedBy || 'SYSTEM'),
    });

    byMatchId.set(matchId, hydratePlatformFeeRecord(built, 'RECONCILED'));
  }

  return Array.from(byMatchId.values()).sort((a, b) => b.settledAt - a.settledAt);
}

export function computePlatformFeeSummary(
  records: PlatformFeeEarningRecord[],
  nowMs: number = Date.now()
): PlatformFeeSummary {
  const todayKey = getIstDateKey(nowMs);
  const yesterdayKey = shiftIstDateKey(todayKey, -1);
  const thisMonthKey = todayKey.slice(0, 7);

  let todayEarnings = 0;
  let todayMatchesCount = 0;
  let yesterdayEarnings = 0;
  let yesterdayMatchesCount = 0;
  let thisMonthEarnings = 0;
  let thisMonthMatchesCount = 0;
  let lifetimeEarnings = 0;
  let totalOriginalFees = 0;
  let totalReferralDeducted = 0;

  for (const r of records) {
    if (r.status !== 'SETTLED') continue;
    lifetimeEarnings += r.finalPlatformFee;
    totalOriginalFees += r.originalPlatformFee;
    totalReferralDeducted += r.referralCommissionDeducted;

    if (r.settledDateIst === todayKey) {
      todayEarnings += r.finalPlatformFee;
      todayMatchesCount += 1;
    } else if (r.settledDateIst === yesterdayKey) {
      yesterdayEarnings += r.finalPlatformFee;
      yesterdayMatchesCount += 1;
    }

    if (r.settledMonthIst === thisMonthKey) {
      thisMonthEarnings += r.finalPlatformFee;
      thisMonthMatchesCount += 1;
    }
  }

  return {
    todayEarnings: roundCurrency2(todayEarnings),
    todayMatchesCount,
    todayDateKey: todayKey,
    todayDateLabel: formatIstDateKeyLabel(todayKey),
    yesterdayEarnings: roundCurrency2(yesterdayEarnings),
    yesterdayMatchesCount,
    yesterdayDateKey: yesterdayKey,
    yesterdayDateLabel: formatIstDateKeyLabel(yesterdayKey),
    thisMonthEarnings: roundCurrency2(thisMonthEarnings),
    thisMonthMatchesCount,
    thisMonthKey,
    thisMonthLabel: formatMonthYearLabel(thisMonthKey),
    lifetimeEarnings: roundCurrency2(lifetimeEarnings),
    lifetimeMatchesCount: records.length,
    totalOriginalFees: roundCurrency2(totalOriginalFees),
    totalReferralDeducted: roundCurrency2(totalReferralDeducted),
  };
}

export function filterAndSortPlatformFeeRecords(
  records: PlatformFeeEarningRecord[],
  options: PlatformFeeFilterOptions = {}
): PlatformFeeEarningRecord[] {
  const nowMs = options.nowMs ?? Date.now();
  const todayKey = getIstDateKey(nowMs);
  const yesterdayKey = shiftIstDateKey(todayKey, -1);
  const last7Start = shiftIstDateKey(todayKey, -6);
  const last30Start = shiftIstDateKey(todayKey, -29);
  const thisMonthKey = todayKey.slice(0, 7);
  const prevMonthKey = getPreviousIstMonthKey(thisMonthKey);

  const preset = options.preset || 'ALL';
  const searchTerm = (options.search || '').trim().toLowerCase();
  const modeFilter = options.gameMode || 'ALL';
  const statusFilter = options.status || 'ALL';
  const selectedDate = (options.selectedDate || '').trim();
  const startDate = (options.startDate || '').trim();
  const endDate = (options.endDate || '').trim();

  const filtered = records.filter((r) => {
    if (selectedDate) {
      if (r.settledDateIst !== selectedDate) return false;
    } else if (preset === 'TODAY') {
      if (r.settledDateIst !== todayKey) return false;
    } else if (preset === 'YESTERDAY') {
      if (r.settledDateIst !== yesterdayKey) return false;
    } else if (preset === 'LAST_7_DAYS') {
      if (r.settledDateIst < last7Start || r.settledDateIst > todayKey) return false;
    } else if (preset === 'LAST_30_DAYS') {
      if (r.settledDateIst < last30Start || r.settledDateIst > todayKey) return false;
    } else if (preset === 'THIS_MONTH') {
      if (r.settledMonthIst !== thisMonthKey) return false;
    } else if (preset === 'PREVIOUS_MONTH') {
      if (r.settledMonthIst !== prevMonthKey) return false;
    } else if (preset === 'CUSTOM') {
      if (startDate && r.settledDateIst < startDate) return false;
      if (endDate && r.settledDateIst > endDate) return false;
    }

    if (modeFilter !== 'ALL' && r.gameMode !== modeFilter) {
      return false;
    }
    if (statusFilter !== 'ALL' && r.status !== statusFilter) {
      return false;
    }

    if (searchTerm) {
      const hay = [r.transactionId, r.matchId, r.displayMatchId, r.winnerId, r.winnerName]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(searchTerm)) return false;
    }

    return true;
  });

  const sortOrder: FeeSortOrder = options.sort === 'oldest' ? 'oldest' : 'newest';
  return filtered.sort((a, b) =>
    sortOrder === 'oldest' ? a.settledAt - b.settledAt : b.settledAt - a.settledAt
  );
}

export function buildMonthlyPlatformFeeReport(
  records: PlatformFeeEarningRecord[]
): MonthlyPlatformFeeRow[] {
  const byMonth = new Map<string, MonthlyPlatformFeeRow>();

  for (const r of records) {
    if (r.status !== 'SETTLED') continue;
    const key = r.settledMonthIst;
    const existing = byMonth.get(key) || {
      monthKey: key,
      monthLabel: formatMonthYearLabel(key),
      settledMatchesCount: 0,
      totalOriginalPlatformFee: 0,
      totalReferralDeducted: 0,
      finalPlatformFeeEarned: 0,
    };
    existing.settledMatchesCount += 1;
    existing.totalOriginalPlatformFee = roundCurrency2(
      existing.totalOriginalPlatformFee + r.originalPlatformFee
    );
    existing.totalReferralDeducted = roundCurrency2(
      existing.totalReferralDeducted + r.referralCommissionDeducted
    );
    existing.finalPlatformFeeEarned = roundCurrency2(
      existing.finalPlatformFeeEarned + r.finalPlatformFee
    );
    byMonth.set(key, existing);
  }

  return Array.from(byMonth.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function generatePlatformFeeHistoryCsv(records: PlatformFeeEarningRecord[]): string {
  const headers = [
    'Transaction ID',
    'Match ID',
    'Game Mode',
    'Match Entry Amount (INR)',
    'Total Pool (INR)',
    'Fee Percent (%)',
    'Original Platform Fee (INR)',
    'Referral Commission Deducted (INR)',
    'Final Platform Fee Earned (INR)',
    'Winner User ID',
    'Winner Name',
    'Match Settlement Date (IST)',
    'Match Settlement Time (IST)',
    'Settled Timestamp (UTC)',
    'Status',
  ];

  const rows = records.map((r) => [
    r.transactionId,
    r.displayMatchId,
    r.gameModeLabel,
    r.entryAmount,
    r.poolAmount,
    r.feePercent,
    r.originalPlatformFee,
    r.referralCommissionDeducted,
    r.finalPlatformFee,
    r.winnerId,
    r.winnerName,
    r.settledDateDisplay,
    r.settledTimeDisplay,
    r.settledAtIso,
    r.status,
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

export function generateMonthlyReportCsv(rows: MonthlyPlatformFeeRow[]): string {
  const headers = [
    'Month Key',
    'Month & Year',
    'Settled Matches',
    'Total Original Platform Fee (INR)',
    'Total Referral Commissions Deducted (INR)',
    'Final Platform Fee Earned (INR)',
  ];

  const data = rows.map((m) => [
    m.monthKey,
    m.monthLabel,
    m.settledMatchesCount,
    m.totalOriginalPlatformFee,
    m.totalReferralDeducted,
    m.finalPlatformFeeEarned,
  ]);

  return [headers, ...data].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}
