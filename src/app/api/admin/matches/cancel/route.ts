import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyAdminSession, UnauthorizedError } from '@/lib/auth/server';
import { getUserMatchmakingLockRef, releaseUserMatchmakingLockInTx } from '@/lib/matches/matchmaking';
import { syncLiveMatchInTransaction } from '@/lib/matches/runningBattles';
import { getVerifiedGameMode, MATCH_REPORTS_COLLECTION, REPORT_STATUSES } from '@/lib/matches/constants';
import { applyWalletCredit } from '@/lib/wallet/balance';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'REVIEWER'];

export async function POST(req: NextRequest) {
  try {
    const { uid: callerId } = await verifyAdminSession(req, { allowedRoles: ADMIN_ROLES });

    const { matchId } = await req.json();

    if (!matchId) {
      return NextResponse.json({ error: 'Missing matchId' }, { status: 400 });
    }

    await adminDb.runTransaction(async (transaction) => {
      // 1. ALL READS FIRST
      const matchRef = adminDb.collection('matches').doc(matchId);
      const matchDoc = await transaction.get(matchRef);

      if (!matchDoc.exists) {
        throw new Error('Match not found');
      }

      const matchData = matchDoc.data()!;

      if (matchData.status === 'CANCELLED' || matchData.status === 'COMPLETED' || matchData.status === 'SETTLED' || matchData.settled) {
        throw new Error(`Cannot cancel match in status: ${matchData.status}`);
      }

      const entryAmount = Number(matchData.entryAmount || 0);
      const isMockOpponent = (id?: string) => !id || id.startsWith('MOCK_');

      // Prepare player refs
      const playerARef = matchData.playerA && !isMockOpponent(matchData.playerA)
        ? adminDb.collection('users').doc(matchData.playerA)
        : null;

      const playerBRef = matchData.playerB && !isMockOpponent(matchData.playerB)
        ? adminDb.collection('users').doc(matchData.playerB)
        : null;

      const publicGameRef = matchData.publicGameId
        ? adminDb.collection('publicGames').doc(matchData.publicGameId)
        : null;
      const playerALockRef =
        matchData.playerA && !isMockOpponent(matchData.playerA)
          ? getUserMatchmakingLockRef(adminDb, matchData.playerA)
          : null;
      const playerBLockRef =
        matchData.playerB && !isMockOpponent(matchData.playerB)
          ? getUserMatchmakingLockRef(adminDb, matchData.playerB)
          : null;
      const linkedReportIds = Array.from(
        new Set(
          [
            ...(Array.isArray(matchData.wrongModeReportIds) ? matchData.wrongModeReportIds : []),
            ...(matchData.wrongModeReportId ? [matchData.wrongModeReportId] : []),
          ].filter((id): id is string => typeof id === 'string' && id.trim() !== '')
        )
      );
      const linkedReportRefs = linkedReportIds.map((rid) =>
        adminDb.collection(MATCH_REPORTS_COLLECTION).doc(rid)
      );

      // Execute ALL reads before any writes
      const [playerADoc, playerBDoc, publicGameDoc, playerALockDoc, playerBLockDoc, ...linkedReportDocs] =
        await Promise.all([
          playerARef ? transaction.get(playerARef) : Promise.resolve(null),
          playerBRef ? transaction.get(playerBRef) : Promise.resolve(null),
          publicGameRef ? transaction.get(publicGameRef) : Promise.resolve(null),
          playerALockRef ? transaction.get(playerALockRef) : Promise.resolve(null),
          playerBLockRef ? transaction.get(playerBLockRef) : Promise.resolve(null),
          ...linkedReportRefs.map((ref) => transaction.get(ref)),
        ]);

      // 2. ALL WRITES AFTER ALL READS ARE COMPLETE
      const now = Date.now();

      // Refund Player A
      if (playerARef && playerADoc && playerADoc.exists) {
        const pAData = playerADoc.data()!;
        const creditA = applyWalletCredit(pAData.balance, entryAmount);
        const newLockedA = Math.max(0, (pAData.lockedBalance || 0) - entryAmount);

        transaction.update(playerARef, {
          balance: creditA.balanceAfter,
          lockedBalance: newLockedA
        });

        // Record refund ledger
        const txRefA = adminDb.collection('coinTransactions').doc();
        const descA = `Admin Refund: Match ${matchData.matchId || matchId} cancelled`;
        transaction.set(txRefA, {
          id: txRefA.id,
          userId: matchData.playerA,
          type: 'MATCH_REFUND',
          amount: entryAmount,
          balanceBefore: creditA.balanceBefore,
          balanceAfter: creditA.balanceAfter,
          debtBefore: creditA.debtBefore,
          debtAfter: creditA.debtAfter,
          debtRecovered: creditA.debtRecovered,
          netCreditedToAvailable: creditA.netCreditedToAvailable,
          referenceId: matchId,
          gameMode: getVerifiedGameMode(matchData.gameMode),
          description:
            creditA.debtRecovered > 0
              ? `${descA} (Debt recovered: 🪙${creditA.debtRecovered})`
              : descA,
          createdAt: now
        });
      }

      // Refund Player B
      if (playerBRef && playerBDoc && playerBDoc.exists) {
        const pBData = playerBDoc.data()!;
        const creditB = applyWalletCredit(pBData.balance, entryAmount);
        const newLockedB = Math.max(0, (pBData.lockedBalance || 0) - entryAmount);

        transaction.update(playerBRef, {
          balance: creditB.balanceAfter,
          lockedBalance: newLockedB
        });

        // Record refund ledger
        const txRefB = adminDb.collection('coinTransactions').doc();
        const descB = `Admin Refund: Match ${matchData.matchId || matchId} cancelled`;
        transaction.set(txRefB, {
          id: txRefB.id,
          userId: matchData.playerB,
          type: 'MATCH_REFUND',
          amount: entryAmount,
          balanceBefore: creditB.balanceBefore,
          balanceAfter: creditB.balanceAfter,
          debtBefore: creditB.debtBefore,
          debtAfter: creditB.debtAfter,
          debtRecovered: creditB.debtRecovered,
          netCreditedToAvailable: creditB.netCreditedToAvailable,
          referenceId: matchId,
          gameMode: getVerifiedGameMode(matchData.gameMode),
          description:
            creditB.debtRecovered > 0
              ? `${descB} (Debt recovered: 🪙${creditB.debtRecovered})`
              : descB,
          createdAt: now
        });
      }

      // Update Match Status to CANCELLED
      const adminCancelUpdates = {
        status: 'CANCELLED',
        settlement: 'REFUNDED',
        settled: true,
        settledAt: now,
        cancelledAt: now,
        cancelledBy: callerId,
        cancelledReason: 'ADMIN_FORCE_CANCEL',
        updatedAt: now,
      };
      transaction.update(matchRef, adminCancelUpdates);
      syncLiveMatchInTransaction(
        adminDb,
        transaction,
        matchId,
        { ...matchData, ...adminCancelUpdates },
        { now }
      );

      if (publicGameRef && publicGameDoc && publicGameDoc.exists) {
        transaction.update(publicGameRef, {
          status: 'CANCELLED',
          settled: true,
          coinsLocked: false,
          cancelledAt: now,
          updatedAt: now,
        });
      }

      if (matchData.playerA) {
        releaseUserMatchmakingLockInTx(transaction, adminDb, {
          userId: matchData.playerA,
          lockDoc: playerALockDoc,
          matchId,
          now,
        });
      }
      if (matchData.playerB) {
        releaseUserMatchmakingLockInTx(transaction, adminDb, {
          userId: matchData.playerB,
          lockDoc: playerBLockDoc,
          matchId,
          now,
        });
      }

      for (const reportDoc of linkedReportDocs) {
        if (!reportDoc || !reportDoc.exists) continue;
        const rData = reportDoc.data()!;
        if (
          rData.status === REPORT_STATUSES.PENDING_ADMIN_REVIEW ||
          rData.status === REPORT_STATUSES.INSUFFICIENT_EVIDENCE
        ) {
          transaction.update(reportDoc.ref, {
            status: REPORT_STATUSES.REJECTED,
            penaltyApplied: false,
            penaltyAmount: 0,
            additionalEvidenceRequested: false,
            dismissedDueToFinalizedMatch: true,
            reviewedBy: callerId,
            reviewedAt: now,
            adminNotes: 'Closed automatically because Admin force-cancelled the match.',
            updatedAt: now,
          });
        }
      }
    });

    return NextResponse.json({ success: true, message: 'Match cancelled and refunded successfully' });
  } catch (error: any) {
    console.error('Match cancel error:', error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
