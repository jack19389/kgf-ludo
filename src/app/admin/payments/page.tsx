"use client";

import { useState, useEffect } from "react";
import { CreditCard, CheckCircle, XCircle, Search, Clock, Image as ImageIcon, Undo2, Settings, Copy } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";

export default function AdminPaymentsPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"ALL" | "PENDING" | "VERIFIED" | "REJECTED">("PENDING");
  const [payments, setPayments] = useState<any[]>([]);
  const [usersMap, setUsersMap] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  useEffect(() => {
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
  }, []);

  useEffect(() => {
    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot, query, orderBy }) => {
        if (!db) return;
        const q = query(collection(db, "paymentRequests"), orderBy("createdAt", "desc"));
        const unsubscribe = onSnapshot(q, (snapshot) => {
          const reqs: any[] = [];
          snapshot.forEach((doc) => {
            reqs.push({ id: doc.id, ...doc.data() });
          });
          setPayments(reqs);
          setLoading(false);
        }, (error) => {
          console.error("Firestore Error:", error);
          toast.error(`Database Error: ${error.message}`);
          setLoading(false);
        });
        return () => unsubscribe();
      });
    });
  }, []);

  const handleAction = async (action: 'VERIFY' | 'REJECT' | 'UNDO', orderId: string) => {
    if (action !== 'UNDO' && !window.confirm(`Are you sure you want to ${action} this payment?`)) return;
    if (action === 'UNDO' && !window.confirm(`Are you sure you want to UNDO the last action on this payment?`)) return;

    setActionLoading(orderId);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ orderId, action })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to process ${action}`);
      
      toast.success(`Successfully processed ${action}`);
    } catch (error: any) {
      toast.error(error.message || `Failed to process ${action}`);
    } finally {
      setActionLoading(null);
    }
  };

  const filteredPayments = payments.filter((p) => {
    const currentName = usersMap[p.userId]?.displayName || p.userName;
    const currentPhone = usersMap[p.userId]?.phoneNumber || usersMap[p.userId]?.phone || p.userPhone;

    const matchesSearch = 
      p.orderId.toLowerCase().includes(search.toLowerCase()) ||
      currentName?.toLowerCase().includes(search.toLowerCase()) ||
      currentPhone?.toLowerCase().includes(search.toLowerCase()) ||
      (p.utr && p.utr.toLowerCase().includes(search.toLowerCase()));
      
    if (!matchesSearch) return false;
    if (filter !== "ALL" && p.status !== filter) return false;
    return true;
  });

  const stats = {
    pending: payments.filter(p => p.status === 'PENDING').length,
    awaiting: payments.filter(p => p.status === 'AWAITING_ADMIN').length,
    verified: payments.filter(p => p.status === 'VERIFIED').length,
    rejected: payments.filter(p => p.status === 'REJECTED').length,
    totalCoins: payments.filter(p => p.status === 'VERIFIED').reduce((acc, p) => acc + (p.creditedCoins || 0), 0)
  };

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <CreditCard className="text-neon-purple" size={32} /> 
            PAYMENT VERIFICATION
          </h2>
          <p className="text-gray-400 mt-1">Review UTRs/screenshots, verify deposits, and undo mistakes.</p>
          <a href="/admin/payments/settings" className="inline-flex items-center gap-2 mt-4 px-4 py-2 bg-gray-800 hover:bg-gray-700 text-white text-sm font-bold rounded-lg transition-colors border border-gray-700">
            <Settings size={16} /> QR Settings
          </a>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input 
            type="text" 
            placeholder="Search Name, UTR, Order..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-72"
          />
        </div>
      </header>

      {/* Stats row */}
      <div className="grid grid-cols-5 gap-4 mb-6">
        <div className="bg-[#14141e] p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Pending (No action)</p>
          <p className="text-xl font-bold text-gray-400">{stats.pending}</p>
        </div>
        <div className="bg-[#14141e] p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Awaiting Verification</p>
          <p className="text-xl font-bold text-yellow-500">{stats.awaiting}</p>
        </div>
        <div className="bg-[#14141e] p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Verified Payments</p>
          <p className="text-xl font-bold text-green-400">{stats.verified}</p>
        </div>
        <div className="bg-[#14141e] p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Rejected Payments</p>
          <p className="text-xl font-bold text-red-500">{stats.rejected}</p>
        </div>
        <div className="bg-[#14141e] p-4 rounded-xl border border-gray-800">
          <p className="text-gray-400 text-xs">Total Coins Credited</p>
          <p className="text-xl font-bold text-neon-purple">🪙 {stats.totalCoins}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex space-x-1 border-b border-gray-800 mb-6">
        {["AWAITING_ADMIN", "VERIFIED", "REJECTED", "ALL"].map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f as any)}
            className={`px-4 py-2 font-medium text-sm transition-colors relative flex items-center gap-2 ${filter === f ? "text-neon-purple" : "text-gray-400 hover:text-white"}`}
          >
            {f.replace('_', ' ')}
            {filter === f && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-neon-purple shadow-[0_0_10px_#8b5cf6]" />}
          </button>
        ))}
      </div>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">User Details</th>
                <th className="px-6 py-4 font-medium">Payment Info</th>
                <th className="px-6 py-4 font-medium">Proof</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {loading ? (
                <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">Loading payments...</td></tr>
              ) : filteredPayments.length === 0 ? (
                <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">No payment requests found.</td></tr>
              ) : filteredPayments.map((p) => (
                <tr key={p.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4">
                    <div className="font-bold text-white">{usersMap[p.userId]?.displayName || p.userName || "Unknown"}</div>
                    <div className="text-xs text-gray-500 mt-0.5">{usersMap[p.userId]?.phoneNumber || usersMap[p.userId]?.phone || p.userPhone}</div>
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="text-[11px] text-gray-400 font-mono bg-black/40 px-1.5 py-0.5 rounded border border-gray-800 select-all" title="User UID">
                        UID: {p.userId}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(p.userId);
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
                    <div className="text-sm">Req Coins: <span className="font-bold text-white">🪙 {p.requestedCoins}</span></div>
                    <div className="text-sm mt-1">Paid: <span className="font-bold font-mono text-neon-purple">₹{p.paymentAmount}</span></div>
                    <div className="text-xs text-gray-500 mt-1 font-mono">{p.orderId}</div>
                    <div className="text-xs text-gray-400 mt-1">QR Version: <span className="text-white font-mono">{p.qrConfigVersion || 1}</span></div>
                    <div className="text-xs text-gray-600 mt-1 text-nowrap">Created: {new Date(p.createdAt).toLocaleString()}</div>
                    {p.userSubmittedAt && <div className="text-xs text-yellow-500 mt-1 text-nowrap">Paid: {new Date(p.userSubmittedAt).toLocaleString()}</div>}
                  </td>
                  <td className="px-6 py-4">
                    {p.utr ? (
                      <div className="text-sm font-mono bg-gray-900 px-2 py-1 rounded w-max border border-gray-700 text-green-400">
                        UTR: {p.utr}
                      </div>
                    ) : (
                      <div className="text-xs text-gray-500">No UTR</div>
                    )}
                    {p.screenshotUrl && (
                      <a href={p.screenshotUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 mt-2 text-xs text-blue-400 hover:underline w-max">
                        <ImageIcon size={14}/> View Screenshot
                      </a>
                    )}
                    {p.expiresAt < Date.now() && p.status === 'PENDING' && !p.utr && !p.screenshotUrl && (
                      <div className="text-xs text-red-500 mt-2 font-bold">Expired</div>
                    )}
                  </td>
                  <td className="px-6 py-4">
                    {p.status === 'PENDING' && <span className="px-2 py-1 bg-gray-800 text-gray-400 rounded text-xs font-bold flex items-center gap-1 w-max"><Clock size={12}/> Pending</span>}
                    {p.status === 'AWAITING_ADMIN' && <span className="px-2 py-1 bg-yellow-500/10 text-yellow-500 rounded text-xs font-bold flex items-center gap-1 w-max"><Clock size={12}/> Awaiting Admin</span>}
                    {p.status === 'VERIFIED' && <span className="px-2 py-1 bg-green-500/10 text-green-400 rounded text-xs font-bold flex items-center gap-1 w-max"><CheckCircle size={12}/> Verified</span>}
                    {p.status === 'REJECTED' && <span className="px-2 py-1 bg-red-500/10 text-red-500 rounded text-xs font-bold flex items-center gap-1 w-max"><XCircle size={12}/> Rejected</span>}
                    {p.status === 'CANCELLED' && <span className="px-2 py-1 bg-gray-500/10 text-gray-500 rounded text-xs font-bold flex items-center gap-1 w-max"><XCircle size={12}/> Cancelled</span>}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2 flex-wrap w-max ml-auto">
                      {(p.status === 'PENDING' || p.status === 'AWAITING_ADMIN') && (
                        <>
                          <button 
                            disabled={actionLoading === p.orderId}
                            onClick={() => handleAction("VERIFY", p.orderId)}
                            className="px-3 py-1.5 bg-green-500 text-white hover:bg-green-600 rounded text-xs font-bold transition-colors disabled:opacity-50 shadow-[0_0_10px_rgba(34,197,94,0.3)]"
                          >
                            ACCEPT
                          </button>
                          <button 
                            disabled={actionLoading === p.orderId}
                            onClick={() => handleAction("REJECT", p.orderId)}
                            className="px-3 py-1.5 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded text-xs font-bold transition-colors disabled:opacity-50"
                          >
                            REJECT
                          </button>
                        </>
                      )}
                      {p.undoAvailable && (
                        <button 
                          disabled={actionLoading === p.orderId}
                          onClick={() => handleAction("UNDO", p.orderId)}
                          className="px-3 py-1.5 bg-gray-800 text-gray-300 hover:bg-gray-700 hover:text-white border border-gray-600 rounded text-xs font-bold transition-colors disabled:opacity-50 flex items-center gap-1"
                        >
                          <Undo2 size={12} /> UNDO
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
