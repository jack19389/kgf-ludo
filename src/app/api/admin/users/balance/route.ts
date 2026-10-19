import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyRequestUser } from '@/lib/auth/server';
import { FieldValue } from 'firebase-admin/firestore';
import crypto from 'crypto';

export async function POST(req: NextRequest) {
  try {
    const adminUserId = await verifyRequestUser(req);
    
    // Verify admin role
    const adminDoc = await adminDb.collection('users').doc(adminUserId).get();
    if (!adminDoc.exists || adminDoc.data()?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
    }

    const { targetUserId, action, amount, reason } = await req.json();

    if (!targetUserId || !amount || !reason || (action !== 'ADD' && action !== 'DEDUCT')) {
      return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
    }

    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return NextResponse.json({ error: 'Amount must be a positive number' }, { status: 400 });
    }

    await adminDb.runTransaction(async (transaction) => {
      const userRef = adminDb.collection('users').doc(targetUserId);
      const userDoc = await transaction.get(userRef);

      if (!userDoc.exists) {
        throw new Error('User not found');
      }

      const userData = userDoc.data()!;
      let newBalance = userData.balance;

      if (action === 'ADD') {
        newBalance += numAmount;
      } else if (action === 'DEDUCT') {
        if (newBalance < numAmount) {
          throw new Error('User has insufficient balance to deduct');
        }
        newBalance -= numAmount;
      }

      // Update user balance
      transaction.update(userRef, { balance: newBalance });

      // Create a ledger log for the coin transaction
      const txRef = adminDb.collection('coinTransactions').doc();
      const refId = `ADJ_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      transaction.set(txRef, {
        id: txRef.id,
        userId: targetUserId,
        amount: action === 'ADD' ? numAmount : -numAmount,
        type: action === 'ADD' ? 'ADMIN_ADD' : 'ADMIN_DEDUCT',
        status: 'SUCCESS',
        referenceId: refId,
        performedBy: adminUserId, // Internal audit field only
        description: reason || (action === 'ADD' ? 'Coins Added to Wallet' : 'Coins Deducted from Wallet'),
        createdAt: FieldValue.serverTimestamp()
      });
    });

    return NextResponse.json({ success: true, message: `Successfully ${action === 'ADD' ? 'added' : 'deducted'} ${amount} coins.` });
  } catch (error: any) {
    console.error('Admin Balance Adjustment Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to adjust balance' },
      { status: 500 }
    );
  }
}
