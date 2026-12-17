"use client";

import { useEffect, useState } from "react";
import { Users, IndianRupee, Swords, AlertOctagon, Activity, Wallet, Clock, Trophy } from "lucide-react";
import { collection, query, where, getCountFromServer, getAggregateFromServer, sum, getDocs, limit, orderBy } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { getRealizedMatchPlatformFee } from "@/lib/utils/fee";
import { isWrongModeOnlyDisputeMatch } from "@/lib/matches/constants";

export default function AdminDashboard() {
  const [data, setData] = useState({
    totalUsers: "...",
    newUsers24h: "...",
    totalDeposits: "...",
    platformFees: "...",
    activeMatches: "...",
    pendingResults: "...",
    pendingPayments: "...",
    openDisputes: "..."
  });

  const [disputes, setDisputes] = useState<any[]>([]);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const now = Date.now();
        const yesterday = now - 24 * 60 * 60 * 1000;

        // Run all count and dispute queries in parallel
        const [
          usersRes,
          newUsersRes,
          activeMatchesRes,
          openDisputesRes,
          pendingPaymentsRes,
          disputesRes,
          matchesSnap,
          paymentsSnap
        ] = await Promise.allSettled([
          getCountFromServer(collection(db, "users")),
          getCountFromServer(query(collection(db, "users"), where("createdAt", ">=", yesterday))),
          getCountFromServer(query(collection(db, "matches"), where("status", "==", "PLAYING"))),
          getCountFromServer(query(collection(db, "matches"), where("status", "==", "DISPUTED"))),
          getCountFromServer(query(collection(db, "paymentRequests"), where("status", "==", "AWAITING_ADMIN"))),
          getDocs(query(collection(db, "matches"), where("status", "==", "DISPUTED"), limit(25))),
          getDocs(collection(db, "matches")),
          getDocs(collection(db, "paymentRequests"))
        ]);

        // Calculate verified deposits sum and non-expired awaiting payments
        let totalDepositsSum = 0;
        let activePendingPaymentsCount = 0;
        if (paymentsSnap.status === 'fulfilled') {
          paymentsSnap.value.forEach(doc => {
            const p = doc.data();
            if (p.status === 'VERIFIED' || p.status === 'COMPLETED' || p.status === 'PAID') {
              totalDepositsSum += Number(p.paymentAmount || p.requestedCoins || 0);
            } else if (
              p.status === 'AWAITING_ADMIN' &&
              (!p.expiresAt || Number(p.expiresAt) > now)
            ) {
              activePendingPaymentsCount++;
            }
          });
        }

        // Calculate platform fees, active matches, and pending results from matches
        let platformFeesSum = 0;
        let pendingResultsCount = 0;
        let activeMatchesCount = 0;
        let actionDisputesCount = 0;
        if (matchesSnap.status === 'fulfilled') {
          matchesSnap.value.forEach(doc => {
            const m = doc.data();
            if (!m.playerB || m.temporaryMatchmakingOnly) return;
            if (
              m.status === 'COMPLETED' ||
              m.status === 'SETTLED' ||
              m.status === 'WINNER_APPROVED' ||
              m.status === 'DRAW_APPROVED'
            ) {
              platformFeesSum += getRealizedMatchPlatformFee(m);
            } else if (
              m.status === 'RESULT_PENDING' ||
              m.status === 'WAITING_RESULT' ||
              m.status === 'REVIEW' ||
              m.status === 'DISPUTED' ||
              m.status === 'ADMIN_REVIEW' ||
              m.status === 'NO_EVIDENCE' ||
              m.status === 'EVIDENCE_SUBMISSION_OPEN' ||
              m.status === 'AWAITING_DEADLINE'
            ) {
              pendingResultsCount++;
              activeMatchesCount++;
              if (
                !isWrongModeOnlyDisputeMatch(m) &&
                (m.status === 'DISPUTED' ||
                  m.status === 'ADMIN_REVIEW' ||
                  m.status === 'NO_EVIDENCE')
              ) {
                actionDisputesCount++;
              }
            } else if (m.status !== 'CANCELLED' && m.status !== 'REJECTED') {
              activeMatchesCount++;
            }
          });
        }

        setData({
          totalUsers: usersRes.status === 'fulfilled' ? usersRes.value.data().count.toString() : "0",
          newUsers24h: newUsersRes.status === 'fulfilled' ? newUsersRes.value.data().count.toString() : "0",
          totalDeposits: `₹${totalDepositsSum.toLocaleString()}`,
          platformFees: `₹${platformFeesSum.toLocaleString()}`,
          activeMatches: matchesSnap.status === 'fulfilled' ? activeMatchesCount.toString() : (activeMatchesRes.status === 'fulfilled' ? activeMatchesRes.value.data().count.toString() : "0"),
          pendingResults: pendingResultsCount.toString(),
          pendingPayments:
            paymentsSnap.status === 'fulfilled'
              ? activePendingPaymentsCount.toString()
              : (pendingPaymentsRes.status === 'fulfilled' ? pendingPaymentsRes.value.data().count.toString() : "0"),
          openDisputes: matchesSnap.status === 'fulfilled' ? actionDisputesCount.toString() : (openDisputesRes.status === 'fulfilled' ? openDisputesRes.value.data().count.toString() : "0")
        });

        if (disputesRes.status === 'fulfilled') {
          const dData = disputesRes.value.docs
            .map((doc): Record<string, any> => ({ id: doc.id, ...doc.data() }))
            .filter(d => !isWrongModeOnlyDisputeMatch(d))
            .slice(0, 5);
          setDisputes(dData);
        }

      } catch (err) {
        console.error("Failed to fetch dashboard stats", err);
      }
    };
    fetchStats();
  }, []);

  const stats = [
    { name: "Total Users", value: data.totalUsers, icon: Users, color: "text-blue-400" },
    { name: "New Users (24h)", value: data.newUsers24h, icon: Activity, color: "text-green-400" },
    { name: "Total Deposits", value: data.totalDeposits, icon: Wallet, color: "text-yellow-400" },
    { name: "Platform Fees Earned", value: data.platformFees, icon: IndianRupee, color: "text-neon-pink" },
    { name: "Active Matches", value: data.activeMatches, icon: Swords, color: "text-neon-purple" },
    { name: "Pending Results", value: data.pendingResults, icon: Clock, color: "text-orange-400" },
    { name: "Pending Payments", value: data.pendingPayments, icon: Clock, color: "text-purple-400" },
    { name: "Open Disputes", value: data.openDisputes, icon: AlertOctagon, color: "text-red-500" },
  ];

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500">
      <header className="mb-6 sm:mb-8">
        <h2 className="text-2xl sm:text-3xl font-bold text-white">System Overview</h2>
        <p className="text-sm sm:text-base text-gray-400 mt-1">Monitor platform activity and metrics</p>
      </header>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 mb-6 sm:mb-8">
        {stats.map((s) => {
          const Icon = s.icon;
          return (
            <div key={s.name} className="bg-[#14141e] border border-gray-800 rounded-xl p-4 sm:p-6">
              <div className="flex justify-between items-start gap-2 mb-3 sm:mb-4">
                <p className="text-xs sm:text-sm text-gray-400 font-medium leading-snug">{s.name}</p>
                <div className={`p-1.5 sm:p-2 rounded-lg bg-gray-800 shrink-0 ${s.color}`}>
                  <Icon size={18} />
                </div>
              </div>
              <h3 className="text-2xl sm:text-3xl font-bold text-white">{s.value}</h3>
            </div>
          );
        })}
      </div>

      {/* Recent Activity Table */}
      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-gray-800">
          <h3 className="text-lg sm:text-xl font-bold text-white">Recent Disputes (Action Required)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-xs sm:text-sm">
              <tr>
                <th className="px-4 sm:px-6 py-3 sm:py-4 font-medium">Match ID</th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 font-medium">Status</th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 font-medium">Pool</th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300 text-sm">
              {disputes.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 sm:px-6 py-8 text-center text-gray-500">
                    No open disputes currently.
                  </td>
                </tr>
              ) : (
                disputes.map((d) => (
                  <tr key={d.id} className="hover:bg-gray-800/50 transition-colors">
                    <td className="px-4 sm:px-6 py-3 sm:py-4 font-mono text-xs sm:text-sm whitespace-nowrap">{d.id}</td>
                    <td className="px-4 sm:px-6 py-3 sm:py-4 whitespace-nowrap">
                      <span className="px-2 py-1 bg-red-500/10 text-red-400 rounded text-xs font-bold">
                        {d.status}
                      </span>
                    </td>
                    <td className="px-4 sm:px-6 py-3 sm:py-4 font-semibold whitespace-nowrap">🪙 {d.prizePool || d.amount}</td>
                    <td className="px-4 sm:px-6 py-3 sm:py-4 whitespace-nowrap">
                      <button className="text-xs sm:text-sm bg-neon-purple hover:bg-neon-pink text-white px-3 sm:px-4 py-2 rounded-lg font-medium transition-colors">
                        Review
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
