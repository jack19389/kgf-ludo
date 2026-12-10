import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import crypto from 'crypto';
import { calculateSettlementWithReferralBreakdown } from '@/lib/utils/fee';
import {
  ReferralSettings,
  DEFAULT_REFERRAL_SETTINGS,
  ReferralWallet,
  ReferralRelation,
  ReferredUserSummary,
  ReferralTransaction,
  UserReferralTransaction,
  ReferralWithdrawal,
  ReferralDashboardData
} from './types';

function omitMatchId(tx: ReferralTransaction): UserReferralTransaction {
  const safeTx: Partial<ReferralTransaction> = { ...tx };
  delete safeTx.matchId;
  return safeTx as UserReferralTransaction;
}

function maskPhoneNumber(phone?: string): string | undefined {
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return undefined;
  return `••••${digits.slice(-4)}`;
}

/**
 * Resolve an active (non-banned) referrer by referral code.
 * Checks O(1) `referralCodes` mapping first, then falls back to querying `users`.
 */
export async function resolveActiveReferrerByCode(
  code?: string
): Promise<{ uid: string; code: string; displayName: string } | null> {
  const cleanCode = code?.trim()?.toUpperCase();
  if (!cleanCode || cleanCode.length < 3) return null;

  const codeDoc = await adminDb.collection('referralCodes').doc(cleanCode).get();
  let referrerId: string | null = codeDoc.exists ? (codeDoc.data()?.uid || null) : null;

  if (!referrerId) {
    const userMatch = await adminDb
      .collection('users')
      .where('referralCode', '==', cleanCode)
      .limit(1)
      .get();
    if (!userMatch.empty) {
      referrerId = userMatch.docs[0].id;
    }
  }

  if (!referrerId) return null;

  const userDoc = await adminDb.collection('users').doc(referrerId).get();
  if (!userDoc.exists || userDoc.data()?.status === 'BANNED') {
    return null;
  }

  return {
    uid: referrerId,
    code: cleanCode,
    displayName: userDoc.data()?.displayName || 'Player',
  };
}

/**
 * Generate a unique, readable referral code e.g. KGF8X92M
 */
export function generateRandomReferralCode(prefix: string = 'KGF'): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // base32 without confusing 0/O, 1/I
  let result = '';
  const randomBytes = crypto.randomBytes(5);
  for (let i = 0; i < 5; i++) {
    result += chars[randomBytes[i] % chars.length];
  }
  return `${prefix}${result}`;
}

/**
 * Fetch global referral settings from Firestore
 */
export async function getReferralSettings(): Promise<ReferralSettings> {
  try {
    const docSnap = await adminDb.collection('settings').doc('referrals').get();
    if (docSnap.exists) {
      const data = docSnap.data() as Partial<ReferralSettings>;
      return {
        enabled: data.enabled ?? DEFAULT_REFERRAL_SETTINGS.enabled,
        commissionPercentage: typeof data.commissionPercentage === 'number' ? data.commissionPercentage : DEFAULT_REFERRAL_SETTINGS.commissionPercentage,
        minWithdrawal: typeof data.minWithdrawal === 'number' ? data.minWithdrawal : DEFAULT_REFERRAL_SETTINGS.minWithdrawal,
        maxBudget: data.maxBudget,
        updatedAt: data.updatedAt || Date.now(),
        updatedBy: data.updatedBy
      };
    }
  } catch (err) {
    console.warn('[Referral] Failed to read settings, using defaults:', err);
  }
  return DEFAULT_REFERRAL_SETTINGS;
}

/**
 * Ensure a user has a referral code and referral wallet.
 * Lazily provisions existing users when they open their referral screen.
 */
export async function ensureUserReferralProfile(userId: string): Promise<{ referralCode: string; wallet: ReferralWallet }> {
  const userRef = adminDb.collection('users').doc(userId);
  const walletRef = adminDb.collection('referralWallets').doc(userId);

  return await adminDb.runTransaction(async (transaction) => {
    // 1. ALL READS FIRST
    const [userDoc, walletDoc] = await Promise.all([
      transaction.get(userRef),
      transaction.get(walletRef)
    ]);

    if (!userDoc.exists) {
      throw new Error('User not found');
    }

    const userData = userDoc.data()!;
    let referralCode = userData.referralCode;

    // Generate unique code if missing (read candidate code before any writes)
    if (!referralCode) {
      let uniqueCode = '';
      let isUnique = false;
      let attempts = 0;

      while (!isUnique && attempts < 5) {
        attempts++;
        uniqueCode = generateRandomReferralCode();
        const codeDoc = await transaction.get(adminDb.collection('referralCodes').doc(uniqueCode));
        if (!codeDoc.exists) {
          isUnique = true;
        }
      }

      if (!isUnique) {
        uniqueCode = `KGF${userId.slice(0, 5).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      }

      referralCode = uniqueCode;

      // 2. WRITES START HERE (AFTER ALL READS COMPLETED)
      transaction.update(userRef, {
        referralCode,
        updatedAt: Date.now()
      });

      // Set O(1) mapping doc
      transaction.set(adminDb.collection('referralCodes').doc(referralCode), {
        uid: userId,
        createdAt: Date.now()
      });
    }

    let wallet: ReferralWallet;

    if (!walletDoc.exists) {
      wallet = {
        userId,
        totalEarned: 0,
        availableBalance: 0,
        pendingBalance: 0,
        withdrawnBalance: 0,
        status: 'ACTIVE',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      transaction.set(walletRef, wallet);
    } else {
      wallet = walletDoc.data() as ReferralWallet;
    }

    return { referralCode, wallet };
  });
}

/**
 * Register a referral link relationship during user registration inside an active transaction.
 */
export async function registerReferralInTransaction(
  transaction: FirebaseFirestore.Transaction,
  params: {
    newUserId: string;
    newUserName: string;
    newUserPhone: string;
    referralCode?: string;
  }
): Promise<{ referrerId: string; referrerCode: string } | null> {
  const rawCode = params.referralCode?.trim()?.toUpperCase();
  if (!rawCode) return null;

  try {
    // 1. Look up code in referralCodes mapping
    const codeRef = adminDb.collection('referralCodes').doc(rawCode);
    const codeDoc = await transaction.get(codeRef);

    let referrerId: string | null = null;
    if (codeDoc.exists) {
      referrerId = codeDoc.data()?.uid;
    } else {
      // Fallback: search users collection
      const userMatch = await adminDb.collection('users')
        .where('referralCode', '==', rawCode)
        .limit(1)
        .get();
      if (!userMatch.empty) {
        referrerId = userMatch.docs[0].id;
      }
    }

    if (!referrerId || referrerId === params.newUserId) {
      return null; // Invalid or self-referral
    }

    // 2. Read referrer user, relation, and referrer wallet BEFORE any write
    const referrerRef = adminDb.collection('users').doc(referrerId);
    const relationRef = adminDb.collection('referrals').doc(params.newUserId);
    const referrerWalletRef = adminDb.collection('referralWallets').doc(referrerId);

    const [referrerDoc, relationDoc, referrerWalletDoc] = await Promise.all([
      transaction.get(referrerRef),
      transaction.get(relationRef),
      transaction.get(referrerWalletRef)
    ]);

    if (!referrerDoc.exists || referrerDoc.data()?.status === 'BANNED') {
      return null;
    }

    if (relationDoc.exists) {
      return null; // Permanent binding: cannot change
    }

    // --- ALL WRITES MUST OCCUR AFTER ALL READS ---

    // 3. Create the referral relation record
    const relationData: ReferralRelation = {
      id: params.newUserId,
      referrerId,
      referrerCode: rawCode,
      referredUserId: params.newUserId,
      referredName: params.newUserName || 'Player',
      referredPhone: params.newUserPhone || '',
      status: 'ACTIVE',
      createdAt: Date.now(),
      matchesPlayed: 0,
      totalWinningsProfit: 0,
      totalCommissionGenerated: 0
    };
    transaction.set(relationRef, relationData);

    // 4. Increment referrer's referral count
    transaction.update(referrerRef, {
      referralCount: FieldValue.increment(1)
    });

    // 5. Ensure referrer's referral wallet exists
    if (!referrerWalletDoc.exists) {
      transaction.set(referrerWalletRef, {
        userId: referrerId,
        totalEarned: 0,
        availableBalance: 0,
        pendingBalance: 0,
        withdrawnBalance: 0,
        status: 'ACTIVE',
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
    }

    return { referrerId, referrerCode: rawCode };
  } catch (err) {
    console.error('[Referral] Error registering referral:', err);
    return null;
  }
}

/**
 * Process match referral commission inside a Firestore transaction during match settlement.
 *
 * Rules:
 * - Extra Winning Profit = Winner's Final Prize - Winner's Entry Amount
 * - Referral Commission = Extra Winning Profit * 2%
 * - Paid exclusively FROM the platform fee collected by KGF LUDO
 * - Cannot exceed the available platform fee
 * - Winner receives their full prize intact
 * - Idempotent: REF_{matchId} doc prevents duplicate commission
 */
export async function processMatchReferralCommissionInTransaction(
  transaction: FirebaseFirestore.Transaction,
  params: {
    matchId: string;
    winnerId: string;
    entryAmount: number;
    winnerPrize: number;
    platformFee?: number;
    gameMode?: 'CLASSIC' | 'ONE_KILL';
  },
  dbInstance: FirebaseFirestore.Firestore = adminDb
): Promise<{
  awarded: boolean;
  commissionAmount: number;
  referrerId?: string;
  reason?: string;
  referralEnabled: boolean;
  commissionPercentage: number;
  extraWinningProfit: number;
  originalPlatformFee: number;
  finalPlatformFee: number;
}> {
  const { matchId, winnerId, entryAmount, winnerPrize } = params;

  const txnRef = dbInstance.collection('referralTransactions').doc(`REF_${matchId}`);
  const relationRef = dbInstance.collection('referrals').doc(winnerId);
  const settingsRef = dbInstance.collection('settings').doc('referrals');

  // 1. Read idempotency record, referral relation, and referral settings together before any writes
  const [txnDoc, relationDoc, settingsDoc] = await Promise.all([
    transaction.get(txnRef),
    transaction.get(relationRef),
    transaction.get(settingsRef),
  ]);

  let commissionPercent = DEFAULT_REFERRAL_SETTINGS.commissionPercentage;
  let isEnabled = DEFAULT_REFERRAL_SETTINGS.enabled;
  if (settingsDoc.exists) {
    const sData = settingsDoc.data()!;
    isEnabled = sData.enabled ?? isEnabled;
    commissionPercent =
      typeof sData.commissionPercentage === 'number'
        ? sData.commissionPercentage
        : commissionPercent;
  }

  const totalStack = entryAmount * 2;
  const originalPlatformFee =
    params.platformFee ?? Math.max(0, Number((totalStack - winnerPrize).toFixed(2)));
  const extraWinningProfit = Math.max(0, Number((winnerPrize - entryAmount).toFixed(2)));

  if (txnDoc.exists) {
    const existing = txnDoc.data() || {};
    const existingCommission = Number(existing.commissionAmount || 0);
    return {
      awarded: false,
      commissionAmount: existingCommission,
      referrerId: existing.referrerUserId,
      reason: 'ALREADY_PROCESSED',
      referralEnabled: isEnabled,
      commissionPercentage:
        typeof existing.commissionPercentage === 'number'
          ? existing.commissionPercentage
          : commissionPercent,
      extraWinningProfit:
        typeof existing.extraWinningProfit === 'number'
          ? existing.extraWinningProfit
          : extraWinningProfit,
      originalPlatformFee:
        typeof existing.platformFee === 'number' ? existing.platformFee : originalPlatformFee,
      finalPlatformFee:
        typeof existing.platformRevenueAfterCommission === 'number'
          ? existing.platformRevenueAfterCommission
          : Math.max(0, Number((originalPlatformFee - existingCommission).toFixed(2))),
    };
  }

  const noAwardBase = {
    awarded: false as const,
    commissionAmount: 0,
    referralEnabled: isEnabled,
    commissionPercentage: commissionPercent,
    extraWinningProfit,
    originalPlatformFee,
    finalPlatformFee: originalPlatformFee,
  };

  // 2. Check if winner was referred
  if (!relationDoc.exists) {
    return { ...noAwardBase, reason: 'NO_REFERRER' };
  }

  const relationData = relationDoc.data() as ReferralRelation;
  const referrerId = relationData.referrerId;

  if (!referrerId || referrerId === winnerId || relationData.status === 'SUSPENDED') {
    return { ...noAwardBase, reason: 'INVALID_OR_SUSPENDED_REFERRER' };
  }

  if (!isEnabled) {
    return { ...noAwardBase, referrerId, reason: 'REFERRAL_SYSTEM_DISABLED' };
  }

  if (extraWinningProfit <= 0) {
    return { ...noAwardBase, referrerId, reason: 'NO_EXTRA_WINNING_PROFIT' };
  }

  // 3. Calculate referral commission & remaining platform fee consistently
  const breakdown = calculateSettlementWithReferralBreakdown({
    entryAmount,
    poolAmountOverride: totalStack,
    originalPlatformFeeOverride: originalPlatformFee,
    winnerPrizeOverride: winnerPrize,
    referralEnabled: isEnabled,
    referralCommissionPercent: commissionPercent,
    hasValidReferrer: true,
    isWinningSettlement: true,
  });

  const finalCommission = breakdown.referralCommissionAmount;
  const platformRevenueAfterCommission = breakdown.finalPlatformFee;

  if (finalCommission <= 0) {
    return {
      ...noAwardBase,
      referrerId,
      reason: originalPlatformFee <= 0 ? 'INSUFFICIENT_PLATFORM_FEE' : 'COMMISSION_BELOW_THRESHOLD',
    };
  }

  // 4. Read referrer's referral wallet and winner profile BEFORE any writes
  const referrerWalletRef = dbInstance.collection('referralWallets').doc(referrerId);
  const winnerUserRef = dbInstance.collection('users').doc(winnerId);

  const [referrerWalletDoc, winnerUserDoc] = await Promise.all([
    transaction.get(referrerWalletRef),
    transaction.get(winnerUserRef)
  ]);

  let walletTotalEarned = 0;
  let walletAvailable = 0;
  let walletPending = 0;
  let walletWithdrawn = 0;

  if (referrerWalletDoc.exists) {
    const wData = referrerWalletDoc.data()!;
    if (wData.status === 'SUSPENDED') {
      return { ...noAwardBase, referrerId, reason: 'REFERRER_WALLET_SUSPENDED' };
    }
    walletTotalEarned = Number(wData.totalEarned || 0);
    walletAvailable = Number(wData.availableBalance || 0);
    walletPending = Number(wData.pendingBalance || 0);
    walletWithdrawn = Number(wData.withdrawnBalance || 0);
  }

  const updatedTotalEarned = Number((walletTotalEarned + finalCommission).toFixed(2));
  const updatedAvailable = Number((walletAvailable + finalCommission).toFixed(2));

  // --- ALL WRITES MUST OCCUR AFTER ALL READS ---

  transaction.set(referrerWalletRef, {
    userId: referrerId,
    totalEarned: updatedTotalEarned,
    availableBalance: updatedAvailable,
    pendingBalance: walletPending,
    withdrawnBalance: walletWithdrawn,
    status: 'ACTIVE',
    updatedAt: Date.now()
  }, { merge: true });

  // 5. Update relation metrics using transactional snapshot values
  transaction.update(relationRef, {
    matchesPlayed: Number(relationData.matchesPlayed || 0) + 1,
    totalWinningsProfit: Number(((relationData.totalWinningsProfit || 0) + extraWinningProfit).toFixed(2)),
    totalCommissionGenerated: Number(((relationData.totalCommissionGenerated || 0) + finalCommission).toFixed(2)),
    lastActiveAt: Date.now()
  });

  const winnerName = winnerUserDoc.exists
    ? (winnerUserDoc.data()?.displayName || winnerUserDoc.data()?.phoneNumber || 'Player')
    : 'Player';

  // 6. Record immutable Referral Transaction
  const record: ReferralTransaction = {
    id: `REF_${matchId}`,
    transactionId: `TXN_REF_${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    matchId,
    ...(params.gameMode ? { gameMode: params.gameMode } : {}),
    referrerUserId: referrerId,
    referredUserId: winnerId,
    referredName: winnerName,
    entryAmount,
    totalPrize: winnerPrize,
    extraWinningProfit,
    commissionPercentage: commissionPercent,
    commissionAmount: finalCommission,
    platformFee: originalPlatformFee,
    platformRevenueAfterCommission,
    status: 'CREDITED',
    createdAt: Date.now()
  };

  transaction.set(txnRef, record);

  return {
    awarded: true,
    commissionAmount: finalCommission,
    referrerId,
    referralEnabled: isEnabled,
    commissionPercentage: commissionPercent,
    extraWinningProfit,
    originalPlatformFee,
    finalPlatformFee: platformRevenueAfterCommission,
  };
}

/**
 * Fetch full dashboard data for a user
 */
export async function getReferralDashboard(userId: string, origin: string = ''): Promise<ReferralDashboardData> {
  const { referralCode, wallet } = await ensureUserReferralProfile(userId);
  const settings = await getReferralSettings();

  // Query relations referred by this user
  const relationsSnap = await adminDb.collection('referrals')
    .where('referrerId', '==', userId)
    .get();

  const totalReferredUsers = relationsSnap.size;
  let activeReferredUsers = 0;
  let totalMatchesPlayed = 0;
  let totalWinningProfit = 0;

  const rawRelations: ReferralRelation[] = [];
  const referredUids: string[] = [];

  relationsSnap.forEach((doc) => {
    const data = doc.data() as ReferralRelation;
    const relId = data.referredUserId || doc.id;
    rawRelations.push({ ...data, id: relId, referredUserId: relId });
    referredUids.push(relId);

    if ((data.matchesPlayed || 0) > 0) {
      activeReferredUsers++;
    }
    totalMatchesPlayed += (data.matchesPlayed || 0);
    totalWinningProfit += (data.totalWinningsProfit || 0);
  });

  // Fetch latest display names from users collection so profile renames are reflected
  const userNameMap = new Map<string, string>();
  for (let i = 0; i < referredUids.length; i += 30) {
    const chunk = referredUids.slice(i, i + 30);
    const usersSnap = await adminDb.collection('users')
      .where('__name__', 'in', chunk)
      .get();
    usersSnap.forEach((uDoc) => {
      const name = uDoc.data()?.displayName;
      if (name) userNameMap.set(uDoc.id, name);
    });
  }

  const referredUsers: ReferredUserSummary[] = rawRelations
    .map((rel) => {
      const createdAtMs = typeof rel.createdAt === 'number'
        ? rel.createdAt
        : ((rel.createdAt as any)?.toMillis ? (rel.createdAt as any).toMillis() : new Date(rel.createdAt || 0).getTime());

      return {
        id: rel.id,
        referredName: userNameMap.get(rel.referredUserId) || rel.referredName || 'Player',
        maskedPhone: maskPhoneNumber(rel.referredPhone),
        referrerCode: rel.referrerCode,
        status: rel.status || 'ACTIVE',
        createdAt: createdAtMs || 0,
        matchesPlayed: rel.matchesPlayed || 0,
        totalWinningsProfit: Number((rel.totalWinningsProfit || 0).toFixed(2)),
        totalCommissionGenerated: Number((rel.totalCommissionGenerated || 0).toFixed(2)),
        lastActiveAt: rel.lastActiveAt,
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);

  // Query recent commission transactions (with in-memory fallback if composite index is not yet built)
  const recentHistory: ReferralTransaction[] = [];
  try {
    const txSnap = await adminDb.collection('referralTransactions')
      .where('referrerUserId', '==', userId)
      .orderBy('createdAt', 'desc')
      .limit(50)
      .get();

    txSnap.forEach((doc) => {
      recentHistory.push({ id: doc.id, ...doc.data() } as ReferralTransaction);
    });
  } catch (err: any) {
    console.warn('[Referral Dashboard] Composite index missing/building for referralTransactions, using in-memory sort:', err?.message || err);
    const txSnap = await adminDb.collection('referralTransactions')
      .where('referrerUserId', '==', userId)
      .limit(100)
      .get();

    txSnap.forEach((doc) => {
      recentHistory.push({ id: doc.id, ...doc.data() } as ReferralTransaction);
    });

    recentHistory.sort((a, b) => {
      const timeA = typeof a.createdAt === 'number' ? a.createdAt : ((a.createdAt as any)?.toMillis ? (a.createdAt as any).toMillis() : new Date(a.createdAt || 0).getTime());
      const timeB = typeof b.createdAt === 'number' ? b.createdAt : ((b.createdAt as any)?.toMillis ? (b.createdAt as any).toMillis() : new Date(b.createdAt || 0).getTime());
      return timeB - timeA;
    });
  }

  // Query pending withdrawals (with in-memory fallback if composite index is not yet built)
  const pendingWithdrawals: ReferralWithdrawal[] = [];
  try {
    const withdrawalsSnap = await adminDb.collection('referralWithdrawals')
      .where('userId', '==', userId)
      .where('status', '==', 'PENDING')
      .orderBy('createdAt', 'desc')
      .limit(10)
      .get();

    withdrawalsSnap.forEach((doc) => {
      pendingWithdrawals.push({ id: doc.id, ...doc.data() } as ReferralWithdrawal);
    });
  } catch (err: any) {
    console.warn('[Referral Dashboard] Composite index missing/building for referralWithdrawals, using in-memory filter:', err?.message || err);
    const withdrawalsSnap = await adminDb.collection('referralWithdrawals')
      .where('userId', '==', userId)
      .limit(50)
      .get();

    withdrawalsSnap.forEach((doc) => {
      const data = doc.data() as ReferralWithdrawal;
      if (data.status === 'PENDING') {
        pendingWithdrawals.push({ ...data, id: doc.id });
      }
    });

    pendingWithdrawals.sort((a, b) => {
      const timeA = typeof a.createdAt === 'number' ? a.createdAt : ((a.createdAt as any)?.toMillis ? (a.createdAt as any).toMillis() : new Date(a.createdAt || 0).getTime());
      const timeB = typeof b.createdAt === 'number' ? b.createdAt : ((b.createdAt as any)?.toMillis ? (b.createdAt as any).toMillis() : new Date(b.createdAt || 0).getTime());
      return timeB - timeA;
    });
  }

  const baseUrl = origin ? origin.replace(/\/$/, '') : 'https://kgfludo.com';
  const referralLink = `${baseUrl}/?ref=${referralCode}`;

  return {
    referralCode,
    referralLink,
    wallet: {
      totalEarned: wallet.totalEarned || 0,
      availableBalance: wallet.availableBalance || 0,
      pendingBalance: wallet.pendingBalance || 0,
      withdrawnBalance: wallet.withdrawnBalance || 0,
      status: wallet.status || 'ACTIVE'
    },
    stats: {
      totalReferredUsers,
      activeReferredUsers,
      totalMatchesPlayed,
      totalWinningProfit: Number(totalWinningProfit.toFixed(2)),
      commissionPercentage: settings.commissionPercentage
    },
    referredUsers,
    recentHistory: recentHistory.map(omitMatchId),
    pendingWithdrawals
  };
}

/**
 * Submit a referral withdrawal request
 */
export async function requestReferralWithdrawal(
  userId: string,
  params: {
    amount: number;
    method: 'UPI' | 'BANK' | 'PHONE';
    paymentAddress: string;
  }
): Promise<ReferralWithdrawal> {
  const { amount, method, paymentAddress } = params;
  const settings = await getReferralSettings();

  if (!amount || amount < settings.minWithdrawal) {
    throw new Error(`Minimum referral withdrawal amount is 🪙${settings.minWithdrawal}`);
  }
  if (!paymentAddress || paymentAddress.trim().length === 0) {
    throw new Error('Please provide valid payment address / UPI ID');
  }

  const walletRef = adminDb.collection('referralWallets').doc(userId);
  const userRef = adminDb.collection('users').doc(userId);

  return await adminDb.runTransaction(async (transaction) => {
    const [walletDoc, userDoc] = await Promise.all([
      transaction.get(walletRef),
      transaction.get(userRef)
    ]);

    if (!walletDoc.exists) {
      throw new Error('Referral wallet not found');
    }
    const wallet = walletDoc.data() as ReferralWallet;

    if (wallet.status === 'SUSPENDED') {
      throw new Error('Your referral wallet is currently suspended. Please contact support.');
    }

    if (wallet.availableBalance < amount) {
      throw new Error(`Insufficient referral balance. Available: 🪙${wallet.availableBalance}`);
    }

    const userData = userDoc.data();
    const withdrawalId = `RW_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const withdrawalRef = adminDb.collection('referralWithdrawals').doc(withdrawalId);

    const newAvailable = Number((wallet.availableBalance - amount).toFixed(2));
    const newPending = Number(((wallet.pendingBalance || 0) + amount).toFixed(2));

    transaction.update(walletRef, {
      availableBalance: newAvailable,
      pendingBalance: newPending,
      updatedAt: Date.now()
    });

    const withdrawal: ReferralWithdrawal = {
      id: withdrawalId,
      userId,
      userName: userData?.displayName || 'Player',
      userPhone: userData?.phoneNumber || '',
      amount,
      method,
      paymentAddress,
      upiId: paymentAddress,
      status: 'PENDING',
      createdAt: Date.now()
    };

    transaction.set(withdrawalRef, withdrawal);

    return withdrawal;
  });
}

