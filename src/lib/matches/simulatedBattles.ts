import { GAME_MODES, GameMode, normalizeGameMode } from './constants';
import { calculateMatchFee, FeeConfig } from '../utils/fee';
import { RunningBattleSummary } from './runningBattles';

export const SIMULATED_ENTRY_AMOUNTS = [50, 100, 200, 500, 1000] as const;

const CLASSIC_SIMULATED_NAMES = [
  'Aarav',
  'Meera',
  'Rohan',
  'Ananya',
  'Vikram',
  'Kavya',
  'Arjun',
  'Diya',
  'Kabir',
  'Nisha',
  'Siddharth',
  'Pooja',
  'Aditya',
  'Riya',
  'Karan',
  'Sneha',
  'Dev',
  'Tanvi',
  'Nikhil',
  'Priya',
  'Varun',
  'Shruti',
  'Harsh',
  'Isha',
] as const;

const ONE_KILL_SIMULATED_NAMES = [
  'Aryan',
  'Tara',
  'Pranav',
  'Aditi',
  'Yash',
  'Neha',
  'Gaurav',
  'Swati',
  'Raj',
  'Komal',
  'Vivek',
  'Sana',
  'Deepak',
  'Simran',
  'Aman',
  'Bhavna',
  'Manish',
  'Tanya',
  'Rahul',
  'Zoya',
  'Sagar',
  'Nandini',
  'Kunal',
  'Payal',
] as const;

const CLASSIC_AVATAR_PALETTES = [
  ['#0f172a', '#00f5d4'],
  ['#1e1b4b', '#9d4edd'],
  ['#2e1065', '#ff007f'],
  ['#042f2e', '#2dd4bf'],
  ['#172554', '#38bdf8'],
  ['#3b0764', '#e879f9'],
] as const;

const ONE_KILL_AVATAR_PALETTES = [
  ['#140E1D', '#B76CFF'],
  ['#1e0b36', '#E0B3FF'],
  ['#2a0a3d', '#D946EF'],
  ['#191124', '#C084FC'],
  ['#240046', '#9D4EDD'],
  ['#1f0937', '#F472B6'],
] as const;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSimulatedAvatarDataUri(
  name: string,
  gameMode: GameMode,
  paletteIdx: number
): string {
  const initial = (name.trim().charAt(0) || 'P').toUpperCase();
  const palettes =
    gameMode === GAME_MODES.ONE_KILL
      ? ONE_KILL_AVATAR_PALETTES
      : CLASSIC_AVATAR_PALETTES;
  const [bg, accent] = palettes[Math.abs(paletteIdx) % palettes.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg}"/><stop offset="100%" stop-color="${accent}" stop-opacity="0.35"/></linearGradient></defs><rect width="64" height="64" rx="32" fill="url(#g)"/><circle cx="32" cy="32" r="30" fill="none" stroke="${accent}" stroke-width="2.5" stroke-opacity="0.85"/><text x="32" y="40" text-anchor="middle" font-family="system-ui,sans-serif" font-size="26" font-weight="800" fill="#ffffff">${initial}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Generates purely local simulated running battles for visual preview when zero
 * genuine running matches exist for `gameMode`.
 * Never writes to Firestore, wallet ledgers, analytics, or matchmaking pools.
 */
export function generateSimulatedRunningBattles(options: {
  gameMode: GameMode;
  count?: number;
  seed?: number;
  feeConfig?: Partial<FeeConfig>;
}): RunningBattleSummary[] {
  const activeMode = normalizeGameMode(options.gameMode);
  const count = Math.max(1, Math.min(Math.floor(options.count ?? 30), 60));
  const modeSalt = activeMode === GAME_MODES.ONE_KILL ? 918273 : 135791;
  const rng = mulberry32(((options.seed ?? 1) * 2654435761) ^ modeSalt);

  const namesPool =
    activeMode === GAME_MODES.ONE_KILL
      ? [...ONE_KILL_SIMULATED_NAMES]
      : [...CLASSIC_SIMULATED_NAMES];

  const baseNames = [...namesPool];
  // Shuffle names deterministically for seed variety while keeping Classic/OneKill distinct
  for (let i = baseNames.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = baseNames[i];
    baseNames[i] = baseNames[j];
    baseNames[j] = tmp;
  }

  const results: RunningBattleSummary[] = [];
  const usedPairs = new Set<string>();

  for (let idx = 0; idx < count; idx += 1) {
    const aIdx = idx % baseNames.length;
    let bIdx = (aIdx + 1 + Math.floor(rng() * (baseNames.length - 1))) % baseNames.length;
    if (bIdx === aIdx) bIdx = (aIdx + 1) % baseNames.length;

    let playerAName = baseNames[aIdx];
    let playerBName = baseNames[bIdx];

    // Ensure no duplicate pair key in consecutive slots and no self-match
    const pairKey = `${playerAName}::${playerBName}`;
    if (usedPairs.has(pairKey)) {
      bIdx = (bIdx + 1) % baseNames.length;
      if (bIdx === aIdx) bIdx = (bIdx + 1) % baseNames.length;
      playerBName = baseNames[bIdx];
    }
    usedPairs.add(`${playerAName}::${playerBName}`);

    // Make index 0 of Classic include a recognizable natural pairing cleanly when needed
    const entryAmount =
      SIMULATED_ENTRY_AMOUNTS[
        (idx + Math.floor(rng() * SIMULATED_ENTRY_AMOUNTS.length)) %
          SIMULATED_ENTRY_AMOUNTS.length
      ];
    const fee = calculateMatchFee(entryAmount, 2, options.feeConfig);

    results.push({
      id: `SIM_${activeMode}_${options.seed ?? 1}_${idx + 1}`,
      gameMode: activeMode,
      entryAmount,
      winnerPrize: fee.winnerPrize,
      playerAName,
      playerBName,
      playerAAvatar: buildSimulatedAvatarDataUri(playerAName, activeMode, idx),
      playerBAvatar: buildSimulatedAvatarDataUri(playerBName, activeMode, idx + 3),
      badgeStatus: 'LIVE',
      rawStatus: 'SIMULATED',
      createdAt: 0,
      updatedAt: 0,
      isSimulated: true,
    });
  }

  return results;
}
