"use client";

import { useState } from "react";
import { Search, Download, ArrowUpRight, ArrowDownLeft, RefreshCcw } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminLedgerPage() {
  const [search, setSearch] = useState("");

  const mockLedger = [
    { id: "TXN_A1B2C3", user: "U_1001", type: "DEPOSIT", amount: "+500", prev: 1000, new: 1500, ref: "D_801", date: "2024-03-15 14:30" },
    { id: "TXN_D4E5F6", user: "U_1002", type: "MATCH_FEE", amount: "-100", prev: 150, new: 50, ref: "M_1001", date: "2024-03-15 14:25" },
    { id: "TXN_G7H8I9", user: "U_1001", type: "MATCH_WIN", amount: "+180", prev: 1500, new: 1680, ref: "M_1001", date: "2024-03-15 14:45" },
    { id: "TXN_J0K1L2", user: "U_1003", type: "WITHDRAWAL", amount: "-1000", prev: 2500, new: 1500, ref: "W_902", date: "2024-03-15 13:00" },
    { id: "TXN_M3N4O5", user: "U_1004", type: "ADMIN_ADJUST", amount: "+50", prev: 0, new: 50, ref: "ADMIN_U_999", date: "2024-03-15 12:00" },
  ];

  const handleExportCSV = () => {
    toast.success("Ledger exported to CSV! (Mocked)");
  };

  const getTxnIcon = (type: string) => {
    switch(type) {
      case 'DEPOSIT': case 'MATCH_WIN': case 'ADMIN_ADJUST':
        return <ArrowDownLeft className="text-green-400" size={16} />;
      case 'MATCH_FEE': case 'WITHDRAWAL':
        return <ArrowUpRight className="text-red-400" size={16} />;
      default:
        return <RefreshCcw className="text-gray-400" size={16} />;
    }
  };

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white">Transaction Ledger</h2>
          <p className="text-gray-400 mt-1">Immutable record of all coin movements and balances.</p>
        </div>
        <div className="flex gap-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input 
              type="text" 
              placeholder="Search User or Txn ID..." 
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-64"
            />
          </div>
          <button 
            onClick={handleExportCSV}
            className="flex items-center gap-2 px-4 py-2 bg-neon-purple hover:bg-neon-pink text-white rounded-lg font-bold transition-colors"
          >
            <Download size={18} /> Export CSV
          </button>
        </div>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#0f0f13] text-gray-400">
              <tr>
                <th className="px-6 py-4 font-medium">Txn ID</th>
                <th className="px-6 py-4 font-medium">Date (IST)</th>
                <th className="px-6 py-4 font-medium">User ID</th>
                <th className="px-6 py-4 font-medium">Type</th>
                <th className="px-6 py-4 font-medium">Amount</th>
                <th className="px-6 py-4 font-medium">Bal. Before</th>
                <th className="px-6 py-4 font-medium">Bal. After</th>
                <th className="px-6 py-4 font-medium">Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {mockLedger.map((txn) => (
                <tr key={txn.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4 font-mono font-bold text-gray-400">{txn.id}</td>
                  <td className="px-6 py-4 text-gray-500">{txn.date}</td>
                  <td className="px-6 py-4 font-mono text-neon-purple">{txn.user}</td>
                  <td className="px-6 py-4">
                    <span className="flex items-center gap-2 font-medium">
                      {getTxnIcon(txn.type)}
                      {txn.type.replace('_', ' ')}
                    </span>
                  </td>
                  <td className={`px-6 py-4 font-bold ${txn.amount.startsWith('+') ? 'text-green-400' : 'text-red-400'}`}>
                    {txn.amount}
                  </td>
                  <td className="px-6 py-4 text-gray-500">🪙 {txn.prev}</td>
                  <td className="px-6 py-4 font-bold text-white">🪙 {txn.new}</td>
                  <td className="px-6 py-4 font-mono text-xs text-gray-500">{txn.ref}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
