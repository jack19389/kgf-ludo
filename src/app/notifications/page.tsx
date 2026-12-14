"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CheckCheck,
  Clock,
  ShieldAlert,
  Trophy,
  Swords,
  Loader2,
  CheckCircle2,
  Megaphone,
} from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { db } from "@/lib/firebase/config";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import toast from "react-hot-toast";

interface UserNotification {
  id: string;
  userId?: string;
  type: string;
  title: string;
  message: string;
  matchId?: string | null;
  metadata?: Record<string, any>;
  read?: boolean;
  createdAt: number;
}

export default function NotificationsPage() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!db || !user?.uid) {
      setLoading(false);
      return;
    }

    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      orderBy("createdAt", "desc"),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<UserNotification, "id">),
        }));
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setNotifications(list);
        setLoading(false);
      },
      (err) => {
        console.error("Notifications listener error:", err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user?.uid]);

  const markAsRead = async (id: string) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, "notifications", id), { read: true });
    } catch (err) {
      console.warn("Could not mark notification read:", err);
    }
  };

  const markAllRead = async () => {
    if (!db) return;
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      for (const item of unread.slice(0, 50)) {
        batch.update(doc(db, "notifications", item.id), { read: true });
      }
      await batch.commit();
      toast.success("All notifications marked as read");
    } catch {
      toast.error("Failed to mark notifications read");
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const getNotificationStyle = (type: string) => {
    switch (type) {
      case "MATCH_SETTLED":
        return {
          border: "border-l-green-500",
          badgeBg: "bg-green-500/20",
          icon: <Trophy size={16} className="text-green-400" />,
        };
      case "MATCH_CONFIRMED":
        return {
          border: "border-l-neon-cyan",
          badgeBg: "bg-neon-cyan/20",
          icon: <Swords size={16} className="text-neon-cyan" />,
        };
      case "LISTING_AUTO_CANCELLED":
      case "LISTING_EXPIRED":
      case "JOIN_REJECTED":
        return {
          border: "border-l-amber-500",
          badgeBg: "bg-amber-500/20",
          icon: <Clock size={16} className="text-amber-400" />,
        };
      case "EVIDENCE_TIMER_STARTED":
      case "EVIDENCE_SUBMITTED":
        return {
          border: "border-l-neon-cyan",
          badgeBg: "bg-neon-cyan/20",
          icon: <Clock size={16} className="text-neon-cyan" />,
        };
      case "MATCH_DISPUTED":
      case "NO_EVIDENCE":
      case "FRAUD_ALERT":
        return {
          border: "border-l-red-500",
          badgeBg: "bg-red-500/20",
          icon: <ShieldAlert size={16} className="text-red-400" />,
        };
      case "PROVISIONAL_WINNER":
      case "ADMIN_ACTION":
        return {
          border: "border-l-neon-purple",
          badgeBg: "bg-neon-purple/20",
          icon: <Swords size={16} className="text-neon-purple" />,
        };
      case "ADMIN_ANNOUNCEMENT":
        return {
          border: "border-l-yellow-500",
          badgeBg: "bg-yellow-500/20",
          icon: <Megaphone size={16} className="text-yellow-400" />,
        };
      default:
        return {
          border: "border-l-neon-pink",
          badgeBg: "bg-neon-pink/20",
          icon: <Bell size={16} className="text-neon-pink" />,
        };
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <Bell className="text-neon-cyan" size={30} />
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold">Notifications</h2>
            <p className="text-xs sm:text-sm text-gray-400">
              Real-time alerts for match completion timers, screenshots, disputes, and wallet payouts.
            </p>
          </div>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={markAllRead}
            className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 border border-gray-700 transition-colors"
          >
            <CheckCheck size={15} className="text-neon-cyan" />
            Mark All Read ({unreadCount})
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center p-12">
          <Loader2 className="animate-spin text-neon-cyan" size={32} />
        </div>
      ) : notifications.length === 0 ? (
        <div className="glass-card p-10 text-center space-y-2 border-dashed border border-gray-800">
          <CheckCircle2 size={36} className="mx-auto text-gray-500" />
          <p className="text-white font-semibold">No notifications yet</p>
          <p className="text-xs text-gray-500">
            Updates from your matches, 7-minute evidence windows, and wallet settlements appear here live.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => {
            const style = getNotificationStyle(n.type);
            return (
              <div
                key={n.id}
                onClick={() => !n.read && markAsRead(n.id)}
                className={`glass-card p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-l-4 ${style.border} ${n.read ? "opacity-75" : "ring-1 ring-white/10"
                  } transition-all cursor-pointer`}
              >
                <div className="flex gap-3.5 items-start">
                  <div className={`mt-1 ${style.badgeBg} p-2 rounded-full shrink-0`}>
                    {style.icon}
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-bold text-white text-sm sm:text-base">{n.title}</h4>
                      {(n.metadata?.gameMode === "ONE_KILL" || n.metadata?.gameMode === "CLASSIC") && (
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${n.metadata.gameMode === "ONE_KILL"
                            ? "bg-[#191124] border-[#B76CFF]/60 text-[#E0B3FF]"
                            : "bg-neon-cyan/10 border-neon-cyan/25 text-neon-cyan"
                            }`}
                        >
                          {n.metadata.gameMode === "ONE_KILL" ? "1 KILL" : "CLASSIC"}
                        </span>
                      )}
                      {!n.read && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-neon-cyan/20 text-neon-cyan">
                          NEW
                        </span>
                      )}
                    </div>
                    <p className="text-gray-300 text-xs sm:text-sm leading-relaxed">{n.message}</p>
                    <p className="text-[11px] text-gray-500">
                      {n.createdAt ? new Date(n.createdAt).toLocaleString() : ""}
                    </p>
                  </div>
                </div>

                {n.matchId && (
                  <Link
                    href={
                      n.metadata?.gameMode === "ONE_KILL" || n.metadata?.gameMode === "CLASSIC"
                        ? `/matches?mode=${n.metadata.gameMode}`
                        : "/matches"
                    }
                    className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-neon-cyan border border-white/10 rounded-lg text-xs font-bold self-start sm:self-center whitespace-nowrap"
                  >
                    View Match
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
