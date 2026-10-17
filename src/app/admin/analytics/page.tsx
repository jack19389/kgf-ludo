"use client";

import { LineChart, IndianRupee, Users, Swords, TrendingUp } from "lucide-react";

export default function AdminAnalyticsPage() {
  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <LineChart className="text-neon-purple" size={32} /> 
          Platform Analytics
        </h2>
        <p className="text-gray-400 mt-1">Financial overview and gaming trends.</p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <div className="bg-[#14141e] border border-gray-800 p-6 rounded-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-neon-purple/5 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500" />
          <p className="text-gray-400 font-medium mb-1 relative">Monthly Revenue (Fees)</p>
          <p className="text-3xl font-black text-white relative">₹1,42,500</p>
          <div className="flex items-center gap-2 mt-4 text-sm text-green-400 relative">
            <TrendingUp size={16} /> +12% from last month
          </div>
        </div>

        <div className="bg-[#14141e] border border-gray-800 p-6 rounded-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-neon-pink/5 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500" />
          <p className="text-gray-400 font-medium mb-1 relative">Net Deposits</p>
          <p className="text-3xl font-black text-white relative">₹5,50,000</p>
          <div className="flex items-center gap-2 mt-4 text-sm text-green-400 relative">
            <TrendingUp size={16} /> +5% from last month
          </div>
        </div>

        <div className="bg-[#14141e] border border-gray-800 p-6 rounded-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/5 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500" />
          <p className="text-gray-400 font-medium mb-1 relative">Total Matches Played</p>
          <p className="text-3xl font-black text-white relative">15,420</p>
          <div className="flex items-center gap-2 mt-4 text-sm text-green-400 relative">
            <TrendingUp size={16} /> +22% from last month
          </div>
        </div>

        <div className="bg-[#14141e] border border-gray-800 p-6 rounded-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-yellow-500/5 rounded-full -mr-10 -mt-10 group-hover:scale-150 transition-transform duration-500" />
          <p className="text-gray-400 font-medium mb-1 relative">New Users</p>
          <p className="text-3xl font-black text-white relative">850</p>
          <div className="flex items-center gap-2 mt-4 text-sm text-red-400 relative">
            <TrendingUp size={16} className="rotate-180" /> -2% from last month
          </div>
        </div>
      </div>

      {/* Mock Chart Area */}
      <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl h-96 flex flex-col items-center justify-center relative overflow-hidden">
        <div className="absolute inset-0 opacity-10 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-neon-purple via-[#14141e] to-[#14141e]"></div>
        <LineChart size={64} className="text-gray-700 mb-4" />
        <h3 className="text-gray-500 font-bold text-xl text-center max-w-md">
          Interactive Charts will be rendered here upon backend integration (e.g., using Recharts or Chart.js).
        </h3>
      </div>
    </div>
  );
}
