"use client";

import { useState } from "react";
import { LifeBuoy, CheckCircle, MessageSquare, Clock, Search } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminSupportPage() {
  const [search, setSearch] = useState("");

  const mockTickets = [
    { id: "T_001", user: "U_1001", subject: "Deposit not showing up", status: "OPEN", time: "10m ago" },
    { id: "T_002", user: "U_2005", subject: "Opponent used hack", status: "OPEN", time: "1h ago" },
    { id: "T_003", user: "U_1003", subject: "How to withdraw?", status: "CLOSED", time: "1d ago" },
  ];

  const handleAction = (action: string, id: string) => {
    toast.success(`${action} applied to ticket ${id} (Mocked)`);
  };

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <LifeBuoy className="text-neon-purple" size={32} /> 
            Support Tickets
          </h2>
          <p className="text-gray-400 mt-1">Manage user queries and complaints.</p>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input 
            type="text" 
            placeholder="Search Ticket ID..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-64"
          />
        </div>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">Ticket ID</th>
                <th className="px-6 py-4 font-medium">User</th>
                <th className="px-6 py-4 font-medium">Subject</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium">Time</th>
                <th className="px-6 py-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {mockTickets.map((t) => (
                <tr key={t.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4 font-mono font-medium text-gray-400">{t.id}</td>
                  <td className="px-6 py-4 font-mono text-neon-purple">{t.user}</td>
                  <td className="px-6 py-4 font-medium">{t.subject}</td>
                  <td className="px-6 py-4">
                    {t.status === 'OPEN' 
                      ? <span className="flex items-center gap-1 text-yellow-500 text-xs font-bold"><Clock size={14}/> Open</span>
                      : <span className="flex items-center gap-1 text-gray-500 text-xs font-bold"><CheckCircle size={14}/> Closed</span>
                    }
                  </td>
                  <td className="px-6 py-4 text-gray-500 text-sm">{t.time}</td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <button 
                        onClick={() => handleAction("Reply to", t.id)}
                        className="px-3 py-1.5 bg-blue-500/10 text-blue-400 hover:bg-blue-500 hover:text-white rounded transition-colors text-xs font-bold flex items-center gap-1"
                      >
                        <MessageSquare size={14} /> Reply
                      </button>
                      {t.status === 'OPEN' && (
                        <button 
                          onClick={() => handleAction("Close", t.id)}
                          className="px-3 py-1.5 bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700 rounded transition-colors text-xs font-bold flex items-center gap-1"
                        >
                          <CheckCircle size={14} /> Close
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
