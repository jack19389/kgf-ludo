"use client";

import { useState, useEffect } from "react";
import { UserCog, Plus, Shield, UserX, CheckCircle, Search } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";

export default function AdminRolesPage() {
  const { user } = useAuth();
  const [admins, setAdmins] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: () => void = () => {};

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot, query, where }) => {
        if (cancelled || !db) return;
        const q = query(collection(db, "users"), where("role", "in", ["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "MODERATOR"]));
        unsubscribe = onSnapshot(q, (snapshot) => {
          const fetched: any[] = [];
          snapshot.forEach((doc) => {
            fetched.push({ id: doc.id, ...doc.data() });
          });
          setAdmins(fetched);
          setLoading(false);
        });
      });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const [showModal, setShowModal] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState("MODERATOR");

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail) return;
    toast.error("Adding new admins requires Firebase Cloud Functions to create Auth users securely. For now, add them manually in Firebase Console.");
    setShowModal(false);
  };

  const handleRevoke = async (id: string) => {
    const { doc, updateDoc } = await import("firebase/firestore");
    const { db } = await import("@/lib/firebase/config");
    try {
      await updateDoc(doc(db as any, "users", id), { role: "USER" });
      toast.success("Access Revoked.");
    } catch (error) {
      toast.error("Failed to revoke access.");
    }
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case 'ADMIN':
      case 'SUPER_ADMIN':
        return <span className="px-3 py-1 bg-neon-purple/10 text-neon-purple rounded-full text-xs font-bold border border-neon-purple/20">Admin</span>;
      case 'FINANCE_ADMIN': return <span className="px-3 py-1 bg-green-500/10 text-green-400 rounded-full text-xs font-bold border border-green-500/20">Finance</span>;
      case 'MODERATOR': return <span className="px-3 py-1 bg-blue-500/10 text-blue-400 rounded-full text-xs font-bold border border-blue-500/20">Moderator</span>;
      default: return null;
    }
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500">
      <header className="mb-6 sm:mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
            <UserCog className="text-neon-purple shrink-0" size={28} />
            <span>Role Management</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Manage sub-admins and their permissions.</p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 bg-neon-purple hover:bg-neon-pink text-white rounded-lg font-bold transition-colors text-sm self-start sm:self-auto"
        >
          <Plus size={18} /> Invite Admin
        </button>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#0f0f13] text-gray-400 text-sm">
              <tr>
                <th className="px-6 py-4 font-medium">Admin ID</th>
                <th className="px-6 py-4 font-medium">Email</th>
                <th className="px-6 py-4 font-medium">Role</th>
                <th className="px-6 py-4 font-medium">Status</th>
                <th className="px-6 py-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800 text-gray-300">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-6 py-4 text-center">Loading Admins...</td>
                </tr>
              ) : admins.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-4 text-center">No Admin Users found.</td>
                </tr>
              ) : admins.map((admin) => (
                <tr key={admin.id} className="hover:bg-gray-800/30 transition-colors">
                  <td className="px-6 py-4 font-mono font-medium text-white text-xs">{admin.id}</td>
                  <td className="px-6 py-4">{admin.email || admin.displayName || admin.phoneNumber || "Unknown"}</td>
                  <td className="px-6 py-4">{getRoleBadge(admin.role)}</td>
                  <td className="px-6 py-4">
                    {admin.role !== 'USER' // anything other than USER is considered active admin
                      ? <span className="flex items-center gap-1 text-green-400 text-xs font-bold"><CheckCircle size={14} /> Active</span>
                      : <span className="flex items-center gap-1 text-red-500 text-xs font-bold"><UserX size={14} /> Revoked</span>
                    }
                  </td>
                  <td className="px-6 py-4 text-right">
                    {admin.id !== user?.uid && admin.role !== 'SUPER_ADMIN' && admin.role !== 'USER' && (
                      <button
                        onClick={() => handleRevoke(admin.id)}
                        className="text-red-500 hover:text-white hover:bg-red-500 px-3 py-1.5 rounded-lg transition-colors text-xs font-bold"
                      >
                        Revoke Access
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-3 sm:p-4">
          <div className="bg-[#14141e] border border-gray-800 rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-2xl">
            <div className="p-6 border-b border-gray-800 flex justify-between items-center bg-[#0f0f13]">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                <Shield className="text-neon-purple" /> Add New Admin
              </h3>
              <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-white"><UserX size={24} /></button>
            </div>

            <form onSubmit={handleAddAdmin} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-400 mb-1">Email Address</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="admin@kgfludo.com"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-purple"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-400 mb-1">Access Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-purple appearance-none"
                >
                  <option value="MODERATOR">Moderator (Disputes & Users only)</option>
                  <option value="FINANCE_ADMIN">Finance Admin (Payments only)</option>
                  <option value="ADMIN">Admin (Full Access)</option>
                </select>
              </div>

              <button
                type="submit"
                className="w-full py-3 bg-neon-purple text-white font-bold rounded-lg transition-opacity hover:opacity-90 mt-4"
              >
                Send Invite
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
