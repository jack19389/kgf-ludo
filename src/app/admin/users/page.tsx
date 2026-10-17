"use client";

import { useState, useEffect } from "react";
import { Search, UserX, ShieldAlert, CheckCircle, MoreVertical, Coins, Filter, UserCheck, PlaySquare, FileText, MailPlus } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";

export default function AdminUsersPage() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [selectedUser, setSelectedUser] = useState<any>(null);
  
  // Modals state
  const [showCoinModal, setShowCoinModal] = useState(false);
  const [coinAction, setCoinAction] = useState<"ADD" | "DEDUCT">("ADD");
  const [coinAmount, setCoinAmount] = useState("");
  const [coinReason, setCoinReason] = useState("");

  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailInput, setEmailInput] = useState("");

  const { user } = useAuth();
  const [mockUsers, setMockUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot }) => {
        if (!db) return;
        const unsubscribe = onSnapshot(collection(db, "users"), (snapshot) => {
          const users: any[] = [];
          snapshot.forEach((doc) => {
            users.push({ id: doc.id, ...doc.data() });
          });
          setMockUsers(users);
          setLoading(false);
        });
        return () => unsubscribe();
      });
    });
  }, []);

  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);

  const filteredUsers = mockUsers.filter(u => {
    if (filter !== "ALL" && u.status !== filter) return false;
    if (search) {
      const lowerSearch = search.toLowerCase();
      const matchId = u.id.toLowerCase().includes(lowerSearch);
      const matchPhone = u.phone?.toLowerCase().includes(lowerSearch) || u.phoneNumber?.toLowerCase().includes(lowerSearch);
      const matchName = u.displayName?.toLowerCase().includes(lowerSearch);
      if (!matchId && !matchPhone && !matchName) return false;
    }
    return true;
  });

  const handleStatusChange = async (id: string, newStatus: string) => {
    // Optimistic UI
    setMockUsers(mockUsers.map(u => u.id === id ? { ...u, status: newStatus } : u));
    toast.success(`User ${id} is now ${newStatus}`);
    
    // In a real app, you would make an API call here to update the user's status in Firestore
    // For now, this just updates the local state so the UI reflects the change
  };

  const submitCoinAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coinReason.trim()) {
      toast.error("A mandatory reason is required for audit logs.");
      return;
    }
    if (!coinAmount || isNaN(Number(coinAmount)) || Number(coinAmount) <= 0) {
      toast.error("Please enter a valid amount.");
      return;
    }

    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/admin/users/balance', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          targetUserId: selectedUser.id,
          action: coinAction,
          amount: Number(coinAmount),
          reason: coinReason
        })
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      toast.success(data.message);
      setShowCoinModal(false);
      setCoinAmount("");
      setCoinReason("");
      setSelectedUser(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to adjust balance");
    }
  };

  const submitAttachEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput || !emailInput.includes('@')) {
      toast.error("Please enter a valid email address.");
      return;
    }

    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/admin/users/attach-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          targetUserId: selectedUser.id,
          email: emailInput
        })
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      toast.success(data.message);
      setMockUsers(mockUsers.map(u => u.id === selectedUser.id ? { ...u, email: emailInput } : u));
      
      setShowEmailModal(false);
      setEmailInput("");
      setSelectedUser(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to attach email");
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'ACTIVE': return <span className="px-2 py-1 bg-green-500/10 text-green-400 rounded text-xs font-bold">Active</span>;
      case 'SUSPENDED': return <span className="px-2 py-1 bg-yellow-500/10 text-yellow-500 rounded text-xs font-bold">Suspended</span>;
      case 'BLOCKED': return <span className="px-2 py-1 bg-red-500/10 text-red-400 rounded text-xs font-bold">Blocked</span>;
      default: return null;
    }
  };

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <UserCheck className="text-neon-purple" size={32} /> 
            User Management
          </h2>
          <p className="text-gray-400 mt-1">Full control over player accounts, balances, and security.</p>
        </div>
        
        <div className="flex gap-4">
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <select 
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-8 py-2 rounded-lg focus:outline-none focus:border-neon-purple appearance-none"
            >
              <option value="ALL">All Users</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="BLOCKED">Blocked</option>
            </select>
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input 
              type="text" 
              placeholder="Search ID, Name or Phone..." 
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-64"
            />
          </div>
        </div>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">User</th>
                <th className="px-6 py-4 font-medium">Phone</th>
                <th className="px-6 py-4 font-medium">Balance</th>
                <th className="px-6 py-4 font-medium">Games Played</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium">Joined</th>
                <th className="px-6 py-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {filteredUsers.map((user) => (
                <tr key={user.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4 font-medium text-white flex items-center gap-3">
                    <img 
                      src={user.photoURL || user.avatar || `https://ui-avatars.com/api/?name=${user.displayName || 'U'}&background=random`} 
                      alt="Avatar" 
                      className="w-10 h-10 rounded-full border border-gray-800 cursor-pointer hover:border-neon-purple transition-colors object-cover" 
                      onClick={() => setFullscreenImage(user.photoURL || user.avatar)}
                    />
                    <div>
                      <p className="font-bold">{user.displayName || "Unknown"}</p>
                      <p className="text-xs text-gray-500 font-mono mt-0.5">{user.id}</p>
                    </div>
                  </td>
                  <td className="px-6 py-4 font-mono">
                    {user.phoneNumber || user.phone}
                    {user.email && <div className="text-xs text-gray-500 mt-1">{user.email}</div>}
                  </td>
                  <td className="px-6 py-4 font-semibold text-green-400">🪙 {user.balance}</td>
                  <td className="px-6 py-4"><span className="flex items-center gap-1"><PlaySquare size={14} className="text-neon-purple"/> {user.games}</span></td>
                  <td className="px-6 py-4">{getStatusBadge(user.status)}</td>
                  <td className="px-6 py-4 text-sm text-gray-500">{user.joined}</td>
                  <td className="px-6 py-4 text-right">
                    
                    <div className="flex justify-end gap-2">
                      <button 
                        onClick={() => { setSelectedUser(user); setShowCoinModal(true); }}
                        className="px-3 py-1.5 bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500 hover:text-white rounded transition-colors text-xs font-bold flex items-center gap-1"
                      >
                        <Coins size={14} /> Adjust Balance
                      </button>

                      {!user.email && (
                        <button 
                          onClick={() => { setSelectedUser(user); setShowEmailModal(true); }}
                          className="px-3 py-1.5 bg-blue-500/10 text-blue-400 hover:bg-blue-500 hover:text-white rounded transition-colors text-xs font-bold flex items-center gap-1"
                        >
                          <MailPlus size={14} /> Attach Email
                        </button>
                      )}

                      {user.status !== 'ACTIVE' ? (
                        <button 
                          onClick={() => handleStatusChange(user.id, "ACTIVE")}
                          className="px-3 py-1.5 bg-green-500/10 text-green-400 hover:bg-green-500 hover:text-white rounded transition-colors text-xs font-bold flex items-center gap-1"
                        >
                          <CheckCircle size={14} /> Unblock
                        </button>
                      ) : (
                        <>
                          <button 
                            onClick={() => handleStatusChange(user.id, "SUSPENDED")}
                            className="px-3 py-1.5 bg-orange-500/10 text-orange-400 hover:bg-orange-500 hover:text-white rounded transition-colors text-xs font-bold flex items-center gap-1"
                            title="Temporarily freeze account"
                          >
                            <ShieldAlert size={14} /> Suspend
                          </button>
                          <button 
                            onClick={() => handleStatusChange(user.id, "BLOCKED")}
                            className="px-3 py-1.5 bg-red-500/10 text-red-400 hover:bg-red-500 hover:text-white rounded transition-colors text-xs font-bold flex items-center gap-1"
                            title="Permanently ban"
                          >
                            <UserX size={14} /> Block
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

      {/* Coin Adjustment Modal */}
      {showCoinModal && selectedUser && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-[#14141e] border border-gray-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-gray-800 flex justify-between items-center bg-[#0f0f13]">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                <Coins className="text-yellow-400" />
                Wallet Adjustment
              </h3>
              <button onClick={() => setShowCoinModal(false)} className="text-gray-400 hover:text-white"><UserX size={24} /></button>
            </div>
            
            <form onSubmit={submitCoinAction} className="p-6 space-y-4">
              <div className="flex justify-between items-center p-3 bg-[#0a0a0f] rounded-lg border border-gray-800">
                <span className="text-gray-400">Target User</span>
                <span className="font-mono text-white font-bold">{selectedUser.id}</span>
              </div>

              <div className="flex gap-2 p-1 bg-[#0a0a0f] rounded-lg border border-gray-800">
                <button 
                  type="button"
                  onClick={() => setCoinAction("ADD")}
                  className={`flex-1 py-2 rounded font-bold text-sm transition-colors ${coinAction === "ADD" ? "bg-green-500/20 text-green-400 border border-green-500/30" : "text-gray-500 hover:text-gray-300"}`}
                >
                  ADD COINS
                </button>
                <button 
                  type="button"
                  onClick={() => setCoinAction("DEDUCT")}
                  className={`flex-1 py-2 rounded font-bold text-sm transition-colors ${coinAction === "DEDUCT" ? "bg-red-500/20 text-red-400 border border-red-500/30" : "text-gray-500 hover:text-gray-300"}`}
                >
                  DEDUCT COINS
                </button>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-400 mb-1">Amount</label>
                <input 
                  type="number"
                  value={coinAmount}
                  onChange={(e) => setCoinAmount(e.target.value)}
                  placeholder="Enter amount..."
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-purple font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-400 mb-1 flex items-center gap-1">
                  <FileText size={14} /> Mandatory Reason (For Audit Log)
                </label>
                <textarea 
                  value={coinReason}
                  onChange={(e) => setCoinReason(e.target.value)}
                  placeholder="E.g., Refund for Match M_1001..."
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-purple resize-none h-24 text-sm"
                  required
                />
              </div>

              <button 
                type="submit"
                className={`w-full py-3 rounded-lg font-bold text-white transition-opacity hover:opacity-90 ${coinAction === "ADD" ? "bg-green-500" : "bg-red-500"}`}
              >
                Confirm {coinAction}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Email Attach Modal */}
      {showEmailModal && selectedUser && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-[#14141e] border border-gray-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-gray-800 flex justify-between items-center bg-[#0f0f13]">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                <MailPlus className="text-blue-400" />
                Attach Email
              </h3>
              <button onClick={() => setShowEmailModal(false)} className="text-gray-400 hover:text-white"><UserX size={24} /></button>
            </div>
            
            <form onSubmit={submitAttachEmail} className="p-6 space-y-4">
              <p className="text-sm text-gray-400">
                Attach an email address to this legacy account. The user can then use "Forgot Password" to set their password and log in.
              </p>
              
              <div className="flex justify-between items-center p-3 bg-[#0a0a0f] rounded-lg border border-gray-800">
                <span className="text-gray-400">Target User</span>
                <span className="font-mono text-white font-bold">{selectedUser.id}</span>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-400 mb-1">Email Address</label>
                <input 
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="Enter email address..."
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-purple font-mono"
                  required
                />
              </div>

              <button 
                type="submit"
                className="w-full py-3 rounded-lg font-bold text-white transition-opacity hover:opacity-90 bg-blue-600"
              >
                Attach Email
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Image Modal */}
      {fullscreenImage && (
        <div 
          className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => setFullscreenImage(null)}
        >
          <img 
            src={fullscreenImage} 
            alt="Fullscreen Profile" 
            className="max-w-md max-h-[90vh] object-contain rounded-2xl border border-gray-800 shadow-2xl" 
          />
        </div>
      )}
    </div>
  );
}
