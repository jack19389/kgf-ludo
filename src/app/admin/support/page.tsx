"use client";

import { useState, useEffect } from "react";
import { LifeBuoy, CheckCircle, MessageSquare, Clock, Search, RefreshCw, Send, X, AlertCircle } from "lucide-react";
import toast from "react-hot-toast";

interface SupportTicket {
  id: string;
  userId: string;
  userName?: string;
  userPhone?: string;
  subject: string;
  message?: string;
  status: "OPEN" | "REPLIED" | "RESOLVED" | "CLOSED";
  adminReply?: string;
  createdAt: number;
  updatedAt?: number;
}

export default function AdminSupportPage() {
  const [search, setSearch] = useState("");
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  useEffect(() => {
    let unsubscribe: () => void = () => { };

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot, query, orderBy }) => {
        if (!db) return;

        const q = query(collection(db, "supportTickets"), orderBy("createdAt", "desc"));
        unsubscribe = onSnapshot(
          q,
          (snapshot) => {
            const list: SupportTicket[] = [];
            snapshot.forEach((doc) => {
              const d = doc.data();
              const ts = typeof d.createdAt === "number" ? d.createdAt : d.createdAt?.seconds ? d.createdAt.seconds * 1000 : Date.now();
              list.push({
                id: doc.id,
                userId: d.userId || "Anonymous",
                userName: d.userName || d.displayName || "User",
                userPhone: d.userPhone || d.phone,
                subject: d.subject || "Support Inquiry",
                message: d.message || d.description || "",
                status: d.status || "OPEN",
                adminReply: d.adminReply || d.reply,
                createdAt: ts,
                updatedAt: d.updatedAt
              });
            });
            setTickets(list);
            setLoading(false);
          },
          (err) => {
            console.warn("Support tickets query warning:", err);
            setLoading(false);
          }
        );
      });
    });

    return () => unsubscribe();
  }, []);

  const handleUpdateStatus = async (ticketId: string, newStatus: "OPEN" | "RESOLVED" | "CLOSED") => {
    try {
      const { db } = await import("@/lib/firebase/config");
      const { doc, updateDoc } = await import("firebase/firestore");
      if (!db) return;

      await updateDoc(doc(db, "supportTickets", ticketId), {
        status: newStatus,
        updatedAt: Date.now()
      });

      toast.success(`Ticket marked as ${newStatus}`);
      if (selectedTicket?.id === ticketId) {
        setSelectedTicket((prev) => (prev ? { ...prev, status: newStatus } : null));
      }
    } catch (err: any) {
      toast.error("Failed to update ticket status: " + err.message);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;

    setSendingReply(true);
    const loadingToast = toast.loading("Saving admin response...");

    try {
      const { db, auth } = await import("@/lib/firebase/config");
      const { doc, updateDoc } = await import("firebase/firestore");
      if (!db) throw new Error("Database not connected");

      await updateDoc(doc(db, "supportTickets", selectedTicket.id), {
        adminReply: replyText.trim(),
        status: "REPLIED",
        repliedAt: Date.now(),
        repliedBy: auth.currentUser?.email || auth.currentUser?.uid || "Admin",
        updatedAt: Date.now()
      });

      toast.success("Reply recorded and saved to ticket!", { id: loadingToast });
      setSelectedTicket((prev) => (prev ? { ...prev, adminReply: replyText.trim(), status: "REPLIED" } : null));
      setReplyText("");
    } catch (err: any) {
      toast.error(err.message || "Failed to send reply", { id: loadingToast });
    } finally {
      setSendingReply(false);
    }
  };

  const filteredTickets = tickets.filter((t) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      t.id.toLowerCase().includes(q) ||
      t.userId.toLowerCase().includes(q) ||
      t.subject.toLowerCase().includes(q) ||
      t.userName?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-7xl mx-auto">
      <header className="mb-6 sm:mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
            <LifeBuoy className="text-neon-purple shrink-0" size={28} />
            <span>Support Desk &amp; Tickets</span>
          </h2>
          <p className="text-sm sm:text-base text-gray-400 mt-1">Real-time user inquiries, disputes complaints, and deposit issues.</p>
        </div>
        <div className="relative w-full lg:w-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Search Ticket ID, User, Subject..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-2.5 sm:py-2 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple w-full sm:w-72 text-sm"
          />
        </div>
      </header>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl overflow-hidden shadow-2xl">
        {loading ? (
          <div className="flex flex-col items-center justify-center p-16 space-y-3">
            <RefreshCw className="animate-spin text-neon-purple" size={32} />
            <p className="text-gray-400 text-sm">Loading support inquiries...</p>
          </div>
        ) : filteredTickets.length === 0 ? (
          <div className="p-16 text-center">
            <CheckCircle className="mx-auto text-green-400 mb-3" size={44} />
            <h3 className="text-xl font-bold text-white">Inbox Clean</h3>
            <p className="text-gray-400 text-sm mt-1 max-w-md mx-auto">
              {search ? "No tickets match your query." : "No pending customer tickets in the database at the moment."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#0f0f13] text-gray-400 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-6 py-4 font-semibold">Ticket ID</th>
                  <th className="px-6 py-4 font-semibold">User Details</th>
                  <th className="px-6 py-4 font-semibold">Subject & Query</th>
                  <th className="px-6 py-4 font-semibold">Status</th>
                  <th className="px-6 py-4 font-semibold">Opened</th>
                  <th className="px-6 py-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800 text-gray-300 text-sm">
                {filteredTickets.map((t) => (
                  <tr key={t.id} className="hover:bg-gray-800/30 transition-colors">
                    <td className="px-6 py-4 font-mono font-medium text-gray-400 text-xs">{t.id.slice(0, 10)}</td>
                    <td className="px-6 py-4">
                      <p className="font-bold text-white text-sm">{t.userName}</p>
                      <p className="font-mono text-xs text-neon-purple mt-0.5">{t.userId.slice(0, 10)}</p>
                      {t.userPhone && <p className="text-xs text-gray-500 mt-0.5">{t.userPhone}</p>}
                    </td>
                    <td className="px-6 py-4 max-w-xs">
                      <p className="font-semibold text-white">{t.subject}</p>
                      {t.message && (
                        <p className="text-xs text-gray-400 mt-1 truncate" title={t.message}>
                          {t.message}
                        </p>
                      )}
                      {t.adminReply && (
                        <p className="text-xs text-green-400 mt-1 flex items-center gap-1">
                          <CheckCircle size={12} /> Replied by Admin
                        </p>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {t.status === "OPEN" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-yellow-500/10 text-yellow-400 border border-yellow-500/20">
                          <Clock size={12} /> Open
                        </span>
                      ) : t.status === "REPLIED" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">
                          <MessageSquare size={12} /> Replied
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-green-500/10 text-green-400 border border-green-500/20">
                          <CheckCircle size={12} /> Resolved
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-gray-400 text-xs whitespace-nowrap">
                      {new Date(t.createdAt).toLocaleString()}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => {
                            setSelectedTicket(t);
                            setReplyText(t.adminReply || "");
                          }}
                          className="px-3 py-1.5 bg-blue-500/10 text-blue-400 hover:bg-blue-500 hover:text-white rounded transition-colors text-xs font-bold flex items-center gap-1"
                        >
                          <MessageSquare size={13} /> View / Reply
                        </button>
                        {t.status !== "RESOLVED" && t.status !== "CLOSED" ? (
                          <button
                            onClick={() => handleUpdateStatus(t.id, "RESOLVED")}
                            className="px-3 py-1.5 bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700 rounded transition-colors text-xs font-bold flex items-center gap-1"
                          >
                            <CheckCircle size={13} /> Resolve
                          </button>
                        ) : (
                          <button
                            onClick={() => handleUpdateStatus(t.id, "OPEN")}
                            className="px-3 py-1.5 bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700 rounded transition-colors text-xs font-bold flex items-center gap-1"
                          >
                            Re-open
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Ticket Reply Modal */}
      {selectedTicket && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-[#14141e] border border-gray-800 rounded-xl max-w-xl w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-5 shadow-2xl relative">
            <div className="flex justify-between items-start border-b border-gray-800 pb-4">
              <div>
                <h3 className="text-lg font-bold text-white">{selectedTicket.subject}</h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  From: <span className="text-neon-purple font-mono">{selectedTicket.userName}</span> ({selectedTicket.userId})
                </p>
              </div>
              <button
                onClick={() => setSelectedTicket(null)}
                className="text-gray-400 hover:text-white p-1 rounded-lg"
              >
                <X size={20} />
              </button>
            </div>

            <div className="bg-[#0a0a0f] p-4 rounded-lg border border-gray-800 space-y-2">
              <p className="text-xs text-gray-500 font-bold uppercase">Customer Message</p>
              <p className="text-sm text-gray-200 leading-relaxed whitespace-pre-wrap">
                {selectedTicket.message || "No description provided."}
              </p>
            </div>

            {selectedTicket.adminReply && (
              <div className="bg-blue-500/10 border border-blue-500/20 p-4 rounded-lg space-y-1">
                <p className="text-xs text-blue-400 font-bold uppercase flex items-center gap-1">
                  <CheckCircle size={13} /> Saved Admin Reply
                </p>
                <p className="text-sm text-blue-200">{selectedTicket.adminReply}</p>
              </div>
            )}

            <form onSubmit={handleSendReply} className="space-y-3">
              <label className="text-xs font-bold text-gray-400 uppercase">Write Response to Customer</label>
              <textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Type your official response to the player..."
                rows={4}
                required
                className="w-full bg-[#0a0a0f] border border-gray-800 text-white p-3 rounded-lg focus:outline-none focus:border-neon-purple text-sm"
              />

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedTicket(null)}
                  className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg text-sm font-bold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingReply}
                  className="px-5 py-2 bg-neon-purple hover:bg-neon-pink text-white rounded-lg text-sm font-bold transition-colors flex items-center gap-2 disabled:opacity-50"
                >
                  <Send size={15} /> Save & Send Reply
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
