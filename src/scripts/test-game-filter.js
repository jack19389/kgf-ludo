// Test script for Smart Game Amount Search and Filtering
// Tests all acceptance test cases and edge cases

function filterAndSortGames(games, searchQuery, currentTime = Date.now()) {
  // 1. Exclude expired, cancelled, full, or already joined games
  const validOpen = games.filter((game) => {
    if (game.status !== 'WAITING') return false;
    if (game.joinedBy) return false;
    if (game.expiresAt && game.expiresAt <= currentTime) return false;
    return true;
  });

  // 2. Parse search query: accept numeric values, ignore leading/trailing spaces
  const trimmed = (searchQuery || '').trim();
  const sanitized = trimmed.replace(/,/g, '');
  let targetAmount = null;
  let errorMsg = null;

  if (trimmed === '') {
    targetAmount = null;
  } else if (/^\d+$/.test(sanitized)) {
    const parsed = parseInt(sanitized, 10);
    if (parsed > 0) {
      targetAmount = parsed;
    } else {
      targetAmount = null;
      errorMsg = 'Enter an amount greater than 0';
    }
  } else {
    targetAmount = null;
    errorMsg = 'Please enter a valid numeric amount';
  }

  // 3. Smart Amount Filtering: entry amount >= searched amount
  const filtered = validOpen.filter((game) => {
    if (targetAmount === null) return true;
    const fee = Number(game.entryFee ?? game.entryAmount ?? 0);
    return fee >= targetAmount;
  });

  // 4. Sorting: Ascending by entry amount by default (lowest qualifying first)
  // If two games have the same amount, show newest first
  filtered.sort((a, b) => {
    const feeA = Number(a.entryFee ?? a.entryAmount ?? 0);
    const feeB = Number(b.entryFee ?? b.entryAmount ?? 0);
    if (feeA !== feeB) {
      return feeA - feeB; // Ascending by entry amount
    }
    const timeA = Number(a.createdAt || 0);
    const timeB = Number(b.createdAt || 0);
    return timeB - timeA; // Newest first
  });

  return {
    openGames: validOpen,
    displayedGames: filtered,
    searchAmount: targetAmount,
    searchError: errorMsg,
  };
}

// Sample dataset matching user example: 500, 520, 530, 550, 600, 750, 1000, plus lower amounts 100, 250
const sampleGames = [
  { id: 'g1', creatorName: 'Player 1', entryFee: 100, status: 'WAITING', createdAt: 1000 },
  { id: 'g2', creatorName: 'Player 2', entryFee: 500, status: 'WAITING', createdAt: 2000 },
  { id: 'g3', creatorName: 'Player 3', entryFee: 520, status: 'WAITING', createdAt: 3000 },
  { id: 'g4', creatorName: 'Player 4', entryFee: 530, status: 'WAITING', createdAt: 4000 },
  { id: 'g5', creatorName: 'Player 5', entryFee: 550, status: 'WAITING', createdAt: 5000 },
  { id: 'g6', creatorName: 'Player 6', entryFee: 600, status: 'WAITING', createdAt: 6000 },
  { id: 'g7', creatorName: 'Player 7', entryFee: 750, status: 'WAITING', createdAt: 7000 },
  { id: 'g8', creatorName: 'Player 8', entryFee: 1000, status: 'WAITING', createdAt: 8000 },
  { id: 'g9_tied_old', creatorName: 'Player 9 Old', entryFee: 500, status: 'WAITING', createdAt: 1500 },
  { id: 'g9_tied_new', creatorName: 'Player 9 New', entryFee: 500, status: 'WAITING', createdAt: 2500 },
  // Games that should be excluded
  { id: 'g_cancelled', creatorName: 'Cancelled', entryFee: 500, status: 'CANCELLED', createdAt: 9000 },
  { id: 'g_matched', creatorName: 'Matched', entryFee: 600, status: 'MATCHED', joinedBy: 'userX', createdAt: 9000 },
  { id: 'g_expired', creatorName: 'Expired', entryFee: 750, status: 'WAITING', expiresAt: 500, createdAt: 100 },
];

let testsPassed = 0;
let totalTests = 0;

function assert(condition, testName) {
  totalTests++;
  if (condition) {
    console.log(`[PASS] ${testName}`);
    testsPassed++;
  } else {
    console.error(`[FAIL] ${testName}`);
    process.exitCode = 1;
  }
}

console.log('--- RUNNING ACCEPTANCE TESTS ---');

// Case 1: Search 500 -> shows 500, 520, 530, 600, and higher available amounts
{
  const res = filterAndSortGames(sampleGames, '500', 50000);
  const amounts = res.displayedGames.map(g => g.entryFee);
  assert(
    amounts.every(a => a >= 500) && amounts.includes(500) && amounts.includes(520) && amounts.includes(530) && amounts.includes(600) && amounts.includes(1000),
    'Test 1: Search 500 shows 500, 520, 530, 600, and higher available amounts'
  );
  assert(!amounts.includes(100), 'Test 1b: Search 500 excludes 100');
}

// Case 2: Search 520 -> excludes 500 and shows 520 and higher amounts
{
  const res = filterAndSortGames(sampleGames, '520', 50000);
  const amounts = res.displayedGames.map(g => g.entryFee);
  assert(
    amounts.every(a => a >= 520) && !amounts.includes(500) && amounts.includes(520) && amounts.includes(530),
    'Test 2: Search 520 excludes 500 and shows 520 and higher amounts'
  );
}

// Case 3: Search 1000 -> shows only games costing 1,000 coins or more
{
  const res = filterAndSortGames(sampleGames, '1000', 50000);
  const amounts = res.displayedGames.map(g => g.entryFee);
  assert(
    amounts.every(a => a >= 1000) && amounts.length === 1 && amounts[0] === 1000,
    'Test 3: Search 1000 shows only games costing 1,000 coins or more'
  );
}

// Case 4: Clear the search -> restores all available games
{
  const resSearch = filterAndSortGames(sampleGames, '1000', 50000);
  const resCleared = filterAndSortGames(sampleGames, '', 50000);
  assert(
    resCleared.displayedGames.length === resCleared.openGames.length &&
    resCleared.displayedGames.length > resSearch.displayedGames.length,
    'Test 4: Clear the search restores all available games'
  );
}

// Case 5: No matching games -> empty state triggerable
{
  const res = filterAndSortGames(sampleGames, '50000', 50000);
  assert(
    res.openGames.length > 0 && res.displayedGames.length === 0 && res.searchAmount === 50000,
    'Test 5: No matching games yields 0 displayed games and identifies empty search amount'
  );
}

// Case 6: A game becomes full or is cancelled or expired -> excluded
{
  const res = filterAndSortGames(sampleGames, '', 50000);
  const ids = res.displayedGames.map(g => g.id);
  assert(
    !ids.includes('g_cancelled') && !ids.includes('g_matched') && !ids.includes('g_expired'),
    'Test 6: Cancelled, matched/full, and expired games are excluded'
  );
}

// Case 7: Sorting order verification: 500 -> 520 -> 530 -> 550 -> 600 -> 750 -> 1000, ties show newest first
{
  const res = filterAndSortGames(sampleGames, '500', 50000);
  const amounts = res.displayedGames.map(g => g.entryFee);
  
  // Verify ascending order
  let isAscending = true;
  for (let i = 1; i < amounts.length; i++) {
    if (amounts[i] < amounts[i - 1]) isAscending = false;
  }
  assert(isAscending, 'Test 7a: Games are sorted ascending by entry amount');

  // Verify ties show newest first (g9_tied_new createdAt: 2500 before g2 createdAt: 2000 before g9_tied_old createdAt: 1500)
  const ties500 = res.displayedGames.filter(g => g.entryFee === 500);
  assert(
    ties500[0].createdAt === 2500 && ties500[1].createdAt === 2000 && ties500[2].createdAt === 1500,
    'Test 7b: Games with identical amount are sorted with newest first'
  );
}

// Case 8: Edge cases: Whitespace handling, 0 and negative amounts
{
  // Whitespace around number
  const resSpaces = filterAndSortGames(sampleGames, '  520  ', 50000);
  assert(resSpaces.searchAmount === 520 && resSpaces.displayedGames.every(g => g.entryFee >= 520), 'Test 8a: Trims accidental leading/trailing spaces');

  // Comma formatted (e.g. 1,000)
  const resComma = filterAndSortGames(sampleGames, '1,000', 50000);
  assert(resComma.searchAmount === 1000, 'Test 8b: Handles comma formatted amounts');

  // 0 amount: must NOT be treated as a valid search
  const resZero = filterAndSortGames(sampleGames, '0', 50000);
  assert(resZero.searchAmount === null && resZero.displayedGames.length === resZero.openGames.length, 'Test 8c: Zero is not treated as a valid search');

  // Negative amount: must NOT be treated as a valid search
  const resNeg = filterAndSortGames(sampleGames, '-50', 50000);
  assert(resNeg.searchAmount === null && resNeg.displayedGames.length === resNeg.openGames.length, 'Test 8d: Negative amount is not treated as a valid search');

  // Letters / non-numeric
  const resLetters = filterAndSortGames(sampleGames, 'abc', 50000);
  assert(resLetters.searchAmount === null && resLetters.displayedGames.length === resLetters.openGames.length, 'Test 8e: Non-numeric is not treated as a valid search');
}

console.log(`\nResults: ${testsPassed} of ${totalTests} tests passed.`);
if (testsPassed === totalTests) {
  console.log('ALL ACCEPTANCE TESTS PASSED SUCCESSFULLY!');
}
