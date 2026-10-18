"use client";

import { useState, useEffect } from "react";
import { CreditCard, CheckCircle, XCircle, Search, Clock, ArrowDownToLine, Undo2, Copy } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";

export default function AdminWithdrawalsPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"ALL" | "PENDING" | "APPROVED" | "REJECTED">("PENDING");
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [usersMap, setUsersMap] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot }) => {
        if (!db) return;
        const unsubscribe = onSnapshot(collection(db, "users"), (snapshot) => {
          const map: Record<string, any> = {};
          snapshot.forEach((doc) => {
            map[doc.id] = doc.data();
          });
          setUsersMap(map);
        });
        return () => unsubscribe();
      });
    });
  }, [user]);

  useEffect(() => {
    if (!user) return;
    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot, query, orderBy }) => {
        if (!db) return;
        const q = query(collection(db, "withdrawRequests"), orderBy("createdAt", "desc"));
        const unsubscribe = onSnapshot(q, (snapshot) => {
          const reqs: any[] = [];
          snapshot.forEach((doc) => {
            reqs.push({ id: doc.id, ...doc.data() });
          });
          setWithdrawals(reqs);
          setLoading(false);
        }, (error) => {
          console.error("Firestore Error:", error);
          toast.error(`Database Error: ${error.message}`);
          setLoading(false);
        });
        return () => unsubscribe();
      });
    });
  }, [user]);

  const handleAction = async (action: 'APPROVE' | 'REJECT', requestId: string) => {
    if (!window.confirm(`Are you sure you want to ${action} this withdrawal request?`)) return;

    setActionLoading(requestId);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/withdrawals/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ requestId, action })
      });
      const data = await res.json();
      
      if (!res.ok) throw new Error(data.error || `Failed to process ${action}`);
      
      toast.success(data.message || `Successfully processed ${action}`);
      
    } catch (error: any) {
      toast.error(error.message || `Failed to process ${action}`);
    } finally {
      setActionLoading(null);
    }
  };

  const filteredWithdrawals = withdrawals.filter((w) => {
    const currentName = usersMap[w.userId]?.displayName || w.userName;
    const currentPhone = usersMap[w.userId]?.phoneNumber || usersMap[w.userId]?.phone || w.userPhone;

    const matchesSearch = 
      w.id.toLowerCase().includes(search.toLowerCase()) ||
      currentName?.toLowerCase().includes(search.toLowerCase()) ||
      currentPhone?.toLowerCase().includes(search.toLowerCase()) ||
      (w.upiId && w.upiId.toLowerCase().includes(search.toLowerCase())) ||
      (w.paymentAddress && w.paymentAddress.toLowerCase().includes(search.toLowerCase()));
      
    if (!matchesSearch) return false;
    if (filter !== "ALL" && w.status !== filter) return false;
    return true;
  });

  const stats = {
    pending: withdrawals.filter(w => w.status === 'PENDING').length,
    approved: withdrawals.filter(w => w.status === 'APPROVED').length,
    rejected: withdrawals.filter(w => w.status === 'REJECTED').length,
    totalRupees: withdrawals.filter(w => w.status === 'APPROVED').reduce((acc, w) => acc + (w.amount || 0), 0)
  };

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <ArrowDownToLine className="text-neon-pink" size={32} /> 
            WITHDRAWAL REQUESTS
          </h2>
          <p className="text-gray-400 mt-1">Review payout requests, transfer funds to users, and update statuses.</p>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input 
            type="text" 
            placeholder="Search Name, UPI, ID..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:border-neon-pink focus:ring-1 focus:ring-neon-pink w-72"
          />
        </div>
      </header>

      {/* Stats row */}
      <div className="grid grid-cols-4 gap-4 mb-6">
        <div className="bg-[#14141e] p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Pending Requests</p>
          <p className="text-xl font-bold text-yellow-500">{stats.pending}</p>
        </div>
        <div className="bg-[#14141e] p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Approved Withdrawals</p>
          <p className="text-xl font-bold text-green-400">{stats.approved}</p>
        </div>
        <div className="bg-[#14141e] p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Rejected Withdrawals</p>
          <p className="text-xl font-bold text-red-500">{stats.rejected}</p>
        </div>
        <div className="bg-[#14141e] p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Total Rupees Paid</p>
          <p className="text-xl font-bold text-neon-pink">₹ {stats.totalRupees}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex space-x-1 border-b border-gray-800 mb-6">
        {["PENDING", "APPROVED", "REJECTED", "ALL"].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f as any)}
            className={`px-4 py-2 font-medium text-sm transition-colors relative flex items-center gap-2 ${filter === f ? "text-neon-pink" : "text-gray-400 hover:text-white"}`}
          >
            {f}
            {filter === f && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-neon-pink shadow-[0_0_10px_#ec4899]" />}
          </button>
        ))}
      </div>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">User Details</th>
                <th className="px-6 py-4 font-medium">Withdraw Info</th>
                <th className="px-6 py-4 font-medium">Payout Method</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {loading ? (
                <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">Loading withdrawals...</td></tr>
              ) : filteredWithdrawals.length === 0 ? (
                <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">No withdrawal requests found.</td></tr>
              ) : filteredWithdrawals.map((w) => (
                <tr key={w.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4">
                    <div className="font-bold text-white">{usersMap[w.userId]?.displayName || w.userName || "Unknown"}</div>
                    <div className="text-xs text-gray-500 mt-0.5">{usersMap[w.userId]?.phoneNumber || usersMap[w.userId]?.phone || w.userPhone}</div>
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="text-[11px] text-gray-400 font-mono bg-black/40 px-1.5 py-0.5 rounded border border-gray-800 select-all" title="User UID">
                        UID: {w.userId}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(w.userId);
                          toast.success("User UID copied!");
                        }}
                        className="text-gray-500 hover:text-neon-cyan p-0.5 transition-colors"
                        title="Copy UID"
                      >
                        <Copy size={11} />
                      </button>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-sm">Amount: <span className="font-bold font-mono text-neon-pink">₹{w.amount}</span></div>
                    <div className="text-xs text-gray-500 mt-1 font-mono">ID: {w.id}</div>
                    <div className="text-xs text-gray-600 mt-1 text-nowrap">Requested: {new Date(w.createdAt).toLocaleString()}</div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="text-sm bg-gray-900 px-3 py-2 rounded border border-gray-700 text-white inline-block">
                      <div className="text-xs text-gray-400 mb-1 font-bold">{w.method || 'UPI'} TRANSFER</div>
                      {w.method === 'QR' ? (
                        <a href={w.paymentAddress || w.upiId} target="_blank" rel="noreferrer" className="text-neon-pink hover:underline flex items-center gap-1 font-mono">
                          View QR Screenshot
                        </a>
                      ) : (
                        <span className="font-mono">{w.paymentAddress || w.upiId || "N/A"}</span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    {w.status === 'PENDING' && <span className="px-2 py-1 bg-yellow-500/10 text-yellow-500 rounded text-xs font-bold flex items-center gap-1 w-max"><Clock size={12}/> Pending</span>}
                    {w.status === 'APPROVED' && <span className="px-2 py-1 bg-green-500/10 text-green-400 rounded text-xs font-bold flex items-center gap-1 w-max"><CheckCircle size={12}/> Approved</span>}
                    {w.status === 'REJECTED' && <span className="px-2 py-1 bg-red-500/10 text-red-500 rounded text-xs font-bold flex items-center gap-1 w-max"><XCircle size={12}/> Rejected</span>}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2 flex-wrap w-max ml-auto">
                      {w.status === 'PENDING' && (
                        <>
                          <button 
                            disabled={actionLoading === w.id}
                            onClick={() => handleAction("APPROVE", w.id)}
                            className="px-3 py-1.5 bg-green-500 text-white hover:bg-green-600 rounded text-xs font-bold transition-colors disabled:opacity-50 shadow-[0_0_10px_rgba(34,197,94,0.3)]"
                          >
                            MARK APPROVED
                          </button>
                          <button 
                            disabled={actionLoading === w.id}
                            onClick={() => handleAction("REJECT", w.id)}
                            className="px-3 py-1.5 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded text-xs font-bold transition-colors disabled:opacity-50"
                          >
                            REJECT
                          </button>
                        </>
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
