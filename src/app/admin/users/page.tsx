"use client";

import { useState, useEffect, useCallback } from "react";
import { 
  Search, UserX, ShieldAlert, CheckCircle, MoreVertical, Coins, 
  Filter, UserCheck, PlaySquare, FileText, MailPlus, Trash2, 
  RefreshCw, AlertTriangle, Loader2, Copy 
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";
import { db } from "@/lib/firebase/config";
import { collection, onSnapshot } from "firebase/firestore";

export default function AdminUsersPage() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [userToDelete, setUserToDelete] = useState<any>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  
  // Modals state
  const [showCoinModal, setShowCoinModal] = useState(false);
  const [coinAction, setCoinAction] = useState<"ADD" | "DEDUCT">("ADD");
  const [coinAmount, setCoinAmount] = useState("");
  const [coinReason, setCoinReason] = useState("");

  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailInput, setEmailInput] = useState("");

  const { user } = useAuth();
  const [usersList, setUsersList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Fallback direct server fetch
  const fetchUsersFromApi = useCallback(async () => {
    try {
      setIsRefreshing(true);
      const token = await user?.getIdToken();
      if (!token) return;

      const res = await fetch('/api/admin/users', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.users)) {
        setUsersList(data.users);
      }
    } catch (err) {
      console.error("Failed to fetch users from server API:", err);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  }, [user]);

  // Real-time Firestore synchronization
  useEffect(() => {
    if (!user || !db) return;

    let isMounted = true;
    
    // Set up real-time listener for the users collection
    const unsubscribe = onSnapshot(
      collection(db, "users"),
      (snapshot) => {
        if (!isMounted) return;
        const users: any[] = [];
        snapshot.forEach((doc) => {
          users.push({ id: doc.id, ...doc.data() });
        });
        setUsersList(users);
        setLoading(false);
        setIsRefreshing(false);
      },
      (error) => {
        console.warn("Firestore client onSnapshot permission or network issue, using server API:", error);
        if (isMounted) {
          fetchUsersFromApi();
        }
      }
    );

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [user, fetchUsersFromApi]);

  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);

  const filteredUsers = usersList.filter(u => {
    if (filter !== "ALL" && u.status !== filter) return false;
    if (search) {
      const lowerSearch = search.toLowerCase();
      const matchId = u.id?.toLowerCase().includes(lowerSearch);
      const matchPhone = u.phone?.toLowerCase().includes(lowerSearch) || u.phoneNumber?.toLowerCase().includes(lowerSearch);
      const matchName = u.displayName?.toLowerCase().includes(lowerSearch) || u.fullName?.toLowerCase().includes(lowerSearch);
      const matchEmail = u.email?.toLowerCase().includes(lowerSearch);
      if (!matchId && !matchPhone && !matchName && !matchEmail) return false;
    }
    return true;
  });

  const handleStatusChange = async (id: string, newStatus: string) => {
    // Optimistic UI update
    setUsersList(prev => prev.map(u => u.id === id ? { ...u, status: newStatus } : u));
    
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ targetUserId: id, status: newStatus })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update status");
      toast.success(`User ${id} is now ${newStatus}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to update status in database");
      fetchUsersFromApi();
    }
  };

  const handleDeleteUser = async () => {
    if (!userToDelete) return;
    setIsDeleting(true);

    try {
      const token = await user?.getIdToken();
      const res = await fetch(`/api/admin/users?userId=${encodeURIComponent(userToDelete.id)}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete user");

      // Optimistically remove from state
      setUsersList(prev => prev.filter(u => u.id !== userToDelete.id));
      toast.success("Member permanently deleted from database & auth!");
      setUserToDelete(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to delete user");
    } finally {
      setIsDeleting(false);
    }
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
      setUsersList(prev => prev.map(u => u.id === selectedUser.id ? { ...u, email: emailInput } : u));
      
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
      default: return <span className="px-2 py-1 bg-gray-500/10 text-gray-400 rounded text-xs font-bold">Active</span>;
    }
  };

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <UserCheck className="text-neon-purple" size={32} /> 
            User & Member Management
          </h2>
          <p className="text-gray-400 mt-1">Full control over player accounts, balances, and security.</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={fetchUsersFromApi}
            disabled={isRefreshing}
            className="px-4 py-2 bg-gray-800/80 hover:bg-gray-700 text-white rounded-lg text-sm font-semibold flex items-center gap-2 border border-gray-700 transition-colors"
            title="Force refresh member list from database"
          >
            <RefreshCw size={15} className={isRefreshing ? "animate-spin text-neon-cyan" : ""} />
            {isRefreshing ? "Syncing..." : "Sync Database"}
          </button>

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
                <th className="px-6 py-4 font-medium">Phone / Email</th>
                <th className="px-6 py-4 font-medium">Balance</th>
                <th className="px-6 py-4 font-medium">Games Played</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium">Joined</th>
                <th className="px-6 py-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-gray-500">
                    <Loader2 className="animate-spin inline-block mr-2" size={20} />
                    Loading members from database...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-gray-500">
                    No members found matching your search.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => (
                  <tr key={user.id} className="hover:bg-gray-800/30 transition-colors">
                    <td className="px-6 py-4 font-medium text-white flex items-center gap-3">
                      <img 
                        src={user.photoURL || user.avatar || `https://ui-avatars.com/api/?name=${user.displayName || user.fullName || 'U'}&background=random`} 
                        alt="Avatar" 
                        className="w-10 h-10 rounded-full border border-gray-800 cursor-pointer hover:border-neon-purple transition-colors object-cover" 
                        onClick={() => setFullscreenImage(user.photoURL || user.avatar)}
                      />
                      <div>
                        <p className="font-bold">{user.displayName || user.fullName || "Player"}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[11px] text-gray-400 font-mono bg-black/40 px-1.5 py-0.5 rounded border border-gray-800 select-all" title="User UID">
                            UID: {user.id}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigator.clipboard.writeText(user.id);
                              toast.success("User UID copied!");
                            }}
                            className="text-gray-500 hover:text-neon-cyan p-0.5 transition-colors"
                            title="Copy UID"
                          >
                            <Copy size={12} />
                          </button>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 font-mono">
                      {user.phoneNumber || user.phone || <span className="text-gray-600">No Phone</span>}
                      {user.email && <div className="text-xs text-gray-500 mt-1">{user.email}</div>}
                    </td>
                    <td className="px-6 py-4 font-semibold text-green-400">🪙 {user.balance ?? 0}</td>
                    <td className="px-6 py-4">
                      <span className="flex items-center gap-1">
                        <PlaySquare size={14} className="text-neon-purple"/> 
                        {user.gamesPlayed ?? user.games ?? 0}
                      </span>
                    </td>
                    <td className="px-6 py-4">{getStatusBadge(user.status || 'ACTIVE')}</td>
                    <td className="px-6 py-4 text-sm text-gray-500">
                      {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : (user.joined || "N/A")}
                    </td>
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

                        {/* Permanent Delete Button */}
                        <button 
                          onClick={() => setUserToDelete(user)}
                          className="px-3 py-1.5 bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white rounded transition-colors text-xs font-bold flex items-center gap-1"
                          title="Permanently delete user from Firestore & Authentication"
                        >
                          <Trash2 size={14} /> Delete
                        </button>
                      </div>

                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete User Confirmation Modal */}
      {userToDelete && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-[#14141e] border border-rose-500/50 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in zoom-in-95">
            <div className="p-6 border-b border-gray-800 flex items-center gap-3 bg-rose-500/10">
              <div className="p-2 bg-rose-500/20 text-rose-400 rounded-lg">
                <AlertTriangle size={24} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Delete Member Permanently</h3>
                <p className="text-xs text-gray-400">This action cannot be undone.</p>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-gray-300">
                Are you sure you want to delete member{" "}
                <span className="font-bold text-white">{userToDelete.displayName || userToDelete.fullName || userToDelete.id}</span>?
              </p>

              <div className="bg-[#0a0a0f] p-3 rounded-lg border border-gray-800 text-xs font-mono text-gray-400 space-y-1">
                <div>UID: {userToDelete.id}</div>
                {userToDelete.phoneNumber && <div>Phone: {userToDelete.phoneNumber}</div>}
                {userToDelete.email && <div>Email: {userToDelete.email}</div>}
                <div>Coins Balance: 🪙 {userToDelete.balance ?? 0}</div>
              </div>

              <div className="text-xs text-rose-400 bg-rose-500/10 p-3 rounded-lg border border-rose-500/20">
                ⚠️ This will completely erase this member from <strong>Cloud Firestore</strong> and <strong>Firebase Authentication</strong>.
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setUserToDelete(null)}
                  disabled={isDeleting}
                  className="flex-1 py-2.5 bg-gray-800 hover:bg-gray-700 text-white font-bold rounded-lg text-sm transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteUser}
                  disabled={isDeleting}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-sm transition-colors flex items-center justify-center gap-2"
                >
                  {isDeleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                  {isDeleting ? "Deleting..." : "Delete Permanently"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
                  placeholder="e.g. 500"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-purple"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-400 mb-1">Reason for Audit Log</label>
                <textarea 
                  value={coinReason}
                  onChange={(e) => setCoinReason(e.target.value)}
                  placeholder="e.g. Compensation for match cancellation..."
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-purple h-20 text-sm"
                  required
                />
              </div>

              <button 
                type="submit"
                className="w-full py-3 bg-neon-purple hover:bg-neon-pink text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 mt-4"
              >
                Confirm Balance Adjustment
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Attach Email Modal */}
      {showEmailModal && selectedUser && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <div className="bg-[#14141e] border border-gray-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-gray-800 flex justify-between items-center bg-[#0f0f13]">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                <MailPlus className="text-blue-400" />
                Attach Email to Player
              </h3>
              <button onClick={() => setShowEmailModal(false)} className="text-gray-400 hover:text-white"><UserX size={24} /></button>
            </div>
            
            <form onSubmit={submitAttachEmail} className="p-6 space-y-4">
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
                  placeholder="player@example.com"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-purple"
                  required
                />
              </div>

              <button 
                type="submit"
                className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 mt-4"
              >
                Attach Email Now
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Image Preview */}
      {fullscreenImage && (
        <div 
          className="fixed inset-0 bg-black/90 flex items-center justify-center z-50 p-4 cursor-pointer"
          onClick={() => setFullscreenImage(null)}
        >
          <img 
            src={fullscreenImage} 
            alt="Fullscreen" 
            className="max-w-full max-h-[90vh] rounded-lg object-contain border border-gray-800 shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
