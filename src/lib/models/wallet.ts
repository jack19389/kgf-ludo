export type TransactionType = 
  | 'DEPOSIT' 
  | 'MATCH_ENTRY' 
  | 'MATCH_REFUND' 
  | 'MATCH_WIN' 
  | 'ADMIN_ADJUSTMENT';

export interface CoinTransaction {
  id: string;
  userId: string;
  type: TransactionType;
  amount: number; // positive for credit, negative for debit
  balanceBefore: number;
  balanceAfter: number;
  referenceId?: string; // matchId, paymentId, etc.
  description: string;
  createdAt: number;
}

export interface Payment {
  id: string;
  userId: string;
  orderId: string;
  amount: number; // in INR
  coins: number;
  provider: 'phonepe' | 'mock';
  providerTransactionId?: string;
  status: 'CREATED' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'EXPIRED';
  createdAt: number;
  verifiedAt?: number;
  failureReason?: string;
}
