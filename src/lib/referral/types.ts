export interface ReferralSettings {
  enabled: boolean;
  commissionPercentage: number; // default 2 (%)
  minWithdrawal: number; // default 100 coins
  maxBudget?: number; // optional maximum total commission budget
  updatedAt: number;
  updatedBy?: string;
}

export const DEFAULT_REFERRAL_SETTINGS: ReferralSettings = {
  enabled: true,
  commissionPercentage: 2,
  minWithdrawal: 100,
  updatedAt: Date.now()
};

export interface ReferralWallet {
  userId: string;
  totalEarned: number;
  availableBalance: number;
  pendingBalance: number;
  withdrawnBalance: number;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: number;
  updatedAt: number;
}

export interface ReferralRelation {
  id: string; // usually referredUserId
  referrerId: string;
  referrerCode: string;
  referredUserId: string;
  referredName: string;
  referredPhone: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: number;
  matchesPlayed: number;
  totalWinningsProfit: number;
  totalCommissionGenerated: number;
  lastActiveAt?: number;
}

export interface ReferralTransaction {
  id: string;
  transactionId: string;
  matchId: string;
  gameMode?: 'CLASSIC' | 'ONE_KILL';
  referrerUserId: string;
  referredUserId: string;
  referredName?: string;
  entryAmount: number;
  totalPrize: number;
  extraWinningProfit: number;
  commissionPercentage: number;
  commissionAmount: number;
  platformFee: number;
  platformRevenueAfterCommission: number;
  status: 'CREDITED' | 'SKIPPED' | 'CANCELLED';
  reason?: string;
  createdAt: number;
}

export interface ReferralWithdrawal {
  id: string;
  userId: string;
  userName: string;
  userPhone: string;
  amount: number;
  method: 'UPI' | 'BANK' | 'PHONE';
  paymentAddress: string;
  upiId?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: number;
  processedAt?: number;
  processedBy?: string;
  adminNote?: string;
}

export interface ReferredUserSummary {
  id: string;
  referredName: string;
  maskedPhone?: string;
  referrerCode: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: number;
  matchesPlayed: number;
  totalWinningsProfit: number;
  totalCommissionGenerated: number;
  lastActiveAt?: number;
}

export type UserReferralTransaction = Omit<ReferralTransaction, 'matchId'>;

export interface ReferralDashboardData {
  referralCode: string;
  referralLink: string;
  wallet: {
    totalEarned: number;
    availableBalance: number;
    pendingBalance: number;
    withdrawnBalance: number;
    status: 'ACTIVE' | 'SUSPENDED';
  };
  stats: {
    totalReferredUsers: number;
    activeReferredUsers: number;
    totalMatchesPlayed: number;
    totalWinningProfit: number;
    commissionPercentage: number;
  };
  referredUsers: ReferredUserSummary[];
  recentHistory: UserReferralTransaction[];
  pendingWithdrawals: ReferralWithdrawal[];
}

