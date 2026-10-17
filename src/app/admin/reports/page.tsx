"use client";

import { DownloadCloud, FileText, Calendar, Filter, FileJson } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminReportsPage() {
  const handleExport = (type: string, format: string) => {
    toast.success(`Generating ${type} report in ${format} format... (Mocked)`);
  };

  const reports = [
    { id: 'financial', title: 'Financial & Revenue Report', desc: 'Total deposits, platform fees, withdrawals, and net revenue.', icon: <FileText className="text-green-400" size={24} /> },
    { id: 'users', title: 'User Activity Report', desc: 'Registrations, active users, suspensions, and top players.', icon: <FileText className="text-blue-400" size={24} /> },
    { id: 'matches', title: 'Match & Dispute Report', desc: 'Total matches played, disputed matches, and settlement stats.', icon: <FileText className="text-neon-purple" size={24} /> },
    { id: 'payments', title: 'Payment Gateway Logs', desc: 'Raw PhonePe webhook logs, failed transactions, and refunds.', icon: <FileText className="text-neon-pink" size={24} /> },
  ];

  return (
    <div className="p-8 animate-in fade-in duration-500 max-w-5xl mx-auto">
      <header className="mb-8 flex justify-between items-end">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <DownloadCloud className="text-blue-400" size={32} /> 
            Data Exports & Reports
          </h2>
          <p className="text-gray-400 mt-1">Generate comprehensive CSV or JSON reports for offline analysis.</p>
        </div>
        <div className="flex gap-4">
          <div className="bg-[#14141e] border border-gray-800 rounded-lg px-4 py-2 flex items-center gap-2">
            <Calendar size={16} className="text-gray-500" />
            <select className="bg-transparent text-white text-sm focus:outline-none">
              <option>Last 7 Days</option>
              <option>Last 30 Days</option>
              <option>This Month</option>
              <option>Custom Range...</option>
            </select>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {reports.map((report) => (
          <div key={report.id} className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl hover:border-gray-700 transition-colors group">
            <div className="flex items-start gap-4 mb-6">
              <div className="p-3 bg-[#0a0a0f] rounded-lg border border-gray-800 group-hover:scale-110 transition-transform">
                {report.icon}
              </div>
              <div>
                <h3 className="text-xl font-bold text-white">{report.title}</h3>
                <p className="text-sm text-gray-400 mt-1">{report.desc}</p>
              </div>
            </div>
            
            <div className="flex gap-4 border-t border-gray-800 pt-6">
              <button 
                onClick={() => handleExport(report.title, 'CSV')}
                className="flex-1 py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-lg font-bold transition-colors flex items-center justify-center gap-2 text-sm"
              >
                <DownloadCloud size={16} /> Export CSV
              </button>
              <button 
                onClick={() => handleExport(report.title, 'JSON')}
                className="flex-1 py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-lg font-bold transition-colors flex items-center justify-center gap-2 text-sm"
              >
                <FileJson size={16} /> Export JSON
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
