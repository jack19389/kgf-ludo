"use client";

import { useState } from "react";
import { DownloadCloud, FileText, Calendar, FileJson, RefreshCw, CheckCircle2 } from "lucide-react";
import toast from "react-hot-toast";
import { getMatchSettlementDisplayDetails } from "@/lib/utils/fee";

type DateRange = "7d" | "30d" | "this_month" | "all";

export default function AdminReportsPage() {
  const [dateRange, setDateRange] = useState<DateRange>("30d");
  const [exporting, setExporting] = useState<string | null>(null);

  const getStartDate = (range: DateRange): number => {
    const now = new Date();
    if (range === "7d") {
      return Date.now() - 7 * 24 * 60 * 60 * 1000;
    }
    if (range === "30d") {
      return Date.now() - 30 * 24 * 60 * 60 * 1000;
    }
    if (range === "this_month") {
      return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    }
    return 0; // all time
  };

  const escapeCSV = (val: any) => {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  };

  const convertToCSV = (data: Record<string, any>[]): string => {
    if (data.length === 0) return "No data available";
    const headers = Object.keys(data[0]);
    const headerRow = headers.map(escapeCSV).join(",");
    const rows = data.map((row) => headers.map((h) => escapeCSV(row[h])).join(","));
    return [headerRow, ...rows].join("\r\n");
  };

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExport = async (reportId: string, format: "CSV" | "JSON") => {
    const toastId = toast.loading(`Fetching real-time data for ${reportId} report...`);
    setExporting(`${reportId}_${format}`);

    try {
      const { db } = await import("@/lib/firebase/config");
      const { collection, getDocs, query, orderBy } = await import("firebase/firestore");

      if (!db) throw new Error("Firestore instance unavailable");

      const startTime = getStartDate(dateRange);
      let records: Record<string, any>[] = [];
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");

      if (reportId === "financial") {
        // Query ledger transactions
        const q = query(collection(db, "coinTransactions"), orderBy("createdAt", "desc"));
        const snap = await getDocs(q);

        snap.forEach((doc) => {
          const d = doc.data();
          const createdAt = d.createdAt || 0;
          if (createdAt >= startTime) {
            records.push({
              transactionId: d.id || doc.id,
              date: createdAt ? new Date(createdAt).toLocaleString() : "N/A",
              userId: d.userId || "N/A",
              type: d.type || "N/A",
              amount: d.amount || 0,
              balanceBefore: d.balanceBefore ?? "N/A",
              balanceAfter: d.balanceAfter ?? "N/A",
              referenceId: d.referenceId || "N/A",
              description: d.description || ""
            });
          }
        });
      } else if (reportId === "users") {
        // Query users collection
        const q = query(collection(db, "users"));
        const snap = await getDocs(q);

        snap.forEach((doc) => {
          const d = doc.data();
          const createdAt = d.createdAt?.seconds
            ? d.createdAt.seconds * 1000
            : d.createdAt || 0;
          if (startTime === 0 || createdAt >= startTime) {
            records.push({
              userId: doc.id,
              displayName: d.displayName || "Anonymous",
              phone: d.phone || d.phoneNumber || "N/A",
              email: d.email || "N/A",
              role: d.role || "USER",
              balance: d.balance || 0,
              lockedBalance: d.lockedBalance || 0,
              isBanned: d.isBanned ? "YES" : "NO",
              isSuspended: d.isSuspended ? "YES" : "NO",
              createdAt: createdAt ? new Date(createdAt).toLocaleString() : "N/A"
            });
          }
        });
      } else if (reportId === "matches") {
        // Query matches
        const q = query(collection(db, "matches"), orderBy("createdAt", "desc"));
        const snap = await getDocs(q);

        snap.forEach((doc) => {
          const d = doc.data();
          const createdAt = d.createdAt?.seconds
            ? d.createdAt.seconds * 1000
            : d.createdAt || 0;
          if (startTime === 0 || createdAt >= startTime) {
            const settlementDetails = getMatchSettlementDisplayDetails(d);
            records.push({
              matchId: d.matchId || doc.id,
              gameMode: d.gameMode || "CLASSIC",
              status: d.status || "N/A",
              settlementStatus: settlementDetails.settlementStatus,
              playerA: d.playerA || "N/A",
              playerB: d.playerB || "N/A",
              entryAmount: settlementDetails.entryAmount,
              totalMatchPool: settlementDetails.poolAmount,
              platformFeePercent: `${settlementDetails.feePercent}%`,
              originalPlatformFee: settlementDetails.originalPlatformFee,
              winnerPrize: settlementDetails.winnerPrize,
              winnerExtraWinningAmount: settlementDetails.winnerExtraWinningAmount,
              referralCommissionPercent: `${settlementDetails.referralCommissionPercent}%`,
              referralCommissionPaid: settlementDetails.referralCommissionAmount,
              finalPlatformFeeAfterReferral: settlementDetails.finalPlatformFee,
              verifiedWinner: d.verifiedWinner || "N/A",
              roomCode: d.roomCode || "N/A",
              disputed: d.status === "DISPUTED" || d.wasDisputed ? "YES" : "NO",
              resolution: d.resolutionMethod || d.disputeNotes || "NORMAL",
              createdAt: createdAt ? new Date(createdAt).toLocaleString() : "N/A"
            });
          }
        });
      } else if (reportId === "payments") {
        // Query paymentRequests & withdrawRequests
        const [depSnap, withSnap] = await Promise.all([
          getDocs(query(collection(db, "paymentRequests"), orderBy("createdAt", "desc"))),
          getDocs(query(collection(db, "withdrawRequests"), orderBy("createdAt", "desc")))
        ]);

        depSnap.forEach((doc) => {
          const d = doc.data();
          const createdAt = d.createdAt?.seconds ? d.createdAt.seconds * 1000 : d.createdAt || 0;
          if (startTime === 0 || createdAt >= startTime) {
            records.push({
              requestId: doc.id,
              type: "DEPOSIT",
              userId: d.userId || "N/A",
              amount: d.amount || 0,
              status: d.status || "N/A",
              method: d.method || "UPI_QR",
              utrNumber: d.utr || d.transactionId || "N/A",
              receiverUpi: d.receiverUpi || "N/A",
              createdAt: createdAt ? new Date(createdAt).toLocaleString() : "N/A",
              verifiedAt: d.verifiedAt ? new Date(d.verifiedAt).toLocaleString() : "N/A"
            });
          }
        });

        withSnap.forEach((doc) => {
          const d = doc.data();
          const createdAt = d.createdAt?.seconds ? d.createdAt.seconds * 1000 : d.createdAt || 0;
          if (startTime === 0 || createdAt >= startTime) {
            records.push({
              requestId: doc.id,
              type: "WITHDRAWAL",
              userId: d.userId || "N/A",
              amount: d.amount || 0,
              status: d.status || "N/A",
              method: d.method || "UPI",
              utrNumber: d.payoutUtr || "N/A",
              receiverUpi: d.upiId || "N/A",
              createdAt: createdAt ? new Date(createdAt).toLocaleString() : "N/A",
              verifiedAt: d.processedAt ? new Date(d.processedAt).toLocaleString() : "N/A"
            });
          }
        });
      }

      if (records.length === 0) {
        toast.error(`No records found for the selected timeframe.`, { id: toastId });
        return;
      }

      const filename = `${reportId}_report_${dateRange}_${timestamp}.${format.toLowerCase()}`;

      if (format === "CSV") {
        const csv = convertToCSV(records);
        triggerDownload(csv, filename, "text/csv;charset=utf-8;");
      } else {
        const json = JSON.stringify(records, null, 2);
        triggerDownload(json, filename, "application/json");
      }

      toast.success(`Exported ${records.length} records successfully!`, { id: toastId });
    } catch (err: any) {
      console.error("Export error:", err);
      toast.error(`Export failed: ${err.message}`, { id: toastId });
    } finally {
      setExporting(null);
    }
  };

  const reports = [
    {
      id: "financial",
      title: "Financial & Revenue Report",
      desc: "Live coin transactions, deposits, platform fees, withdrawals, and net revenue.",
      icon: <FileText className="text-green-400" size={24} />
    },
    {
      id: "users",
      title: "User Activity Report",
      desc: "Live users registry with wallet balances, locked stakes, roles, and ban statuses.",
      icon: <FileText className="text-blue-400" size={24} />
    },
    {
      id: "matches",
      title: "Match & Dispute Report",
      desc: "Match results, entry fees, prize distributions, room codes, and dispute settlements.",
      icon: <FileText className="text-neon-purple" size={24} />
    },
    {
      id: "payments",
      title: "Payment Gateway & UPI Logs",
      desc: "Deposit verifications, UTR codes, withdrawal requests, and payout timestamps.",
      icon: <FileText className="text-neon-pink" size={24} />
    }
  ];

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-6xl mx-auto">
      <header className="mb-6 sm:mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
            <DownloadCloud className="text-blue-400 shrink-0" size={28} />
            <span>Data Exports &amp; Reports</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Generate live CSV or JSON reports straight from the Firestore database.</p>
        </div>
        <div className="flex items-center gap-3 self-start sm:self-auto">
          <div className="bg-[#14141e] border border-gray-800 rounded-lg px-4 py-2.5 flex items-center gap-2">
            <Calendar size={18} className="text-gray-400" />
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as DateRange)}
              className="bg-transparent text-white text-sm focus:outline-none cursor-pointer"
            >
              <option value="7d" className="bg-[#14141e] text-white">Last 7 Days</option>
              <option value="30d" className="bg-[#14141e] text-white">Last 30 Days</option>
              <option value="this_month" className="bg-[#14141e] text-white">This Month</option>
              <option value="all" className="bg-[#14141e] text-white">All Time</option>
            </select>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
        {reports.map((report) => (
          <div
            key={report.id}
            className="bg-[#14141e] border border-gray-800 rounded-xl p-4 sm:p-6 shadow-2xl hover:border-gray-700 transition-all group flex flex-col justify-between"
          >
            <div>
              <div className="flex items-start gap-4 mb-4">
                <div className="p-3 bg-[#0a0a0f] rounded-lg border border-gray-800 group-hover:scale-105 transition-transform">
                  {report.icon}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">{report.title}</h3>
                  <p className="text-xs text-gray-400 mt-1 leading-relaxed">{report.desc}</p>
                </div>
              </div>
            </div>

            <div className="flex gap-3 border-t border-gray-800 pt-5 mt-4">
              <button
                onClick={() => handleExport(report.id, "CSV")}
                disabled={exporting !== null}
                className="flex-1 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-lg font-bold transition-colors flex items-center justify-center gap-2 text-xs disabled:opacity-50"
              >
                {exporting === `${report.id}_CSV` ? (
                  <RefreshCw size={14} className="animate-spin" />
                ) : (
                  <DownloadCloud size={14} className="text-green-400" />
                )}
                Export CSV
              </button>
              <button
                onClick={() => handleExport(report.id, "JSON")}
                disabled={exporting !== null}
                className="flex-1 py-2.5 bg-gray-800 hover:bg-gray-700 text-white rounded-lg font-bold transition-colors flex items-center justify-center gap-2 text-xs disabled:opacity-50"
              >
                {exporting === `${report.id}_JSON` ? (
                  <RefreshCw size={14} className="animate-spin" />
                ) : (
                  <FileJson size={14} className="text-neon-purple" />
                )}
                Export JSON
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
