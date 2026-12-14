"use client";

import { useEffect, useState } from "react";
import { Megaphone, Calendar, AlertTriangle, UserCheck, CheckCheck } from "lucide-react";
import { useSettings } from "@/providers/SettingsProvider";
import { useAuth } from "@/providers/AuthProvider";
import { db } from "@/lib/firebase/config";
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc, where, writeBatch } from "firebase/firestore";
import toast from "react-hot-toast";

interface PersonalAnnouncement {
  id: string;
  title: string;
  message: string;
  read?: boolean;
  createdAt: number;
}

export default function AnnouncementsPage() {
  const { platformSettings } = useSettings();
  const { user } = useAuth();
  const [personalAnnouncements, setPersonalAnnouncements] = useState<PersonalAnnouncement[]>([]);

  useEffect(() => {
    if (!db || !user?.uid) {
      setPersonalAnnouncements([]);
      return;
    }

    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      orderBy("createdAt", "desc"),
      limit(50)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: PersonalAnnouncement[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .filter((item) => item.type === "ADMIN_ANNOUNCEMENT")
          .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        setPersonalAnnouncements(list);
      },
      (err) => {
        console.warn("Personal announcements listener warning:", err);
      }
    );

    return () => unsub();
  }, [user?.uid]);

  const markPersonalRead = async (id: string) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, "notifications", id), { read: true });
    } catch {
      // Non-critical read-state sync error
    }
  };

  const unreadPersonalCount = personalAnnouncements.filter((item) => !item.read).length;

  const markAllPersonalRead = async () => {
    if (!db || unreadPersonalCount === 0) return;
    try {
      const batch = writeBatch(db);
      for (const item of personalAnnouncements.filter((x) => !x.read).slice(0, 50)) {
        batch.update(doc(db, "notifications", item.id), { read: true });
      }
      await batch.commit();
      toast.success("All announcements marked as read");
    } catch {
      toast.error("Failed to mark announcements read");
    }
  };

  const liveAnnouncements = Array.isArray(platformSettings?.announcements)
    ? platformSettings.announcements.filter((item) => item && typeof item.text === "string" && item.text.trim())
    : [];
  const isMaintenance = Boolean(
    platformSettings?.maintenanceMode || platformSettings?.emergencyFreezes?.platform
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 sm:mb-6">
        <div className="flex items-center gap-3">
          <Megaphone className="text-yellow-500 shrink-0" size={28} />
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold">Announcements</h2>
            <p className="text-xs sm:text-sm text-gray-400 mt-0.5">
              Platform broadcasts and personal announcements sent specifically to your account.
            </p>
          </div>
        </div>
        {unreadPersonalCount > 0 && (
          <button
            type="button"
            onClick={() => void markAllPersonalRead()}
            className="px-3.5 py-2 min-h-[40px] rounded-xl bg-neon-cyan/15 border border-neon-cyan/40 text-neon-cyan text-xs font-bold hover:bg-neon-cyan/25 transition-colors inline-flex items-center gap-1.5"
          >
            <CheckCheck size={14} /> Mark All Read ({unreadPersonalCount})
          </button>
        )}
      </div>

      {isMaintenance && (
        <div className="bg-yellow-500/10 border border-yellow-500/40 rounded-xl p-4 flex items-center gap-3 text-yellow-300">
          <AlertTriangle className="text-yellow-400 shrink-0" size={20} />
          <p className="text-sm font-semibold">
            Platform maintenance is currently active. Matches and payments are temporarily paused.
          </p>
        </div>
      )}

      {/* Personal / User-Specific Announcements */}
      {personalAnnouncements.length > 0 && (
        <div className="space-y-3.5">
          <h3 className="text-sm font-bold uppercase tracking-wider text-neon-cyan flex items-center gap-2">
            <UserCheck size={16} /> Personal Announcements for You
          </h3>
          <div className="space-y-3.5">
            {personalAnnouncements.map((item) => (
              <div
                key={item.id}
                onClick={() => !item.read && void markPersonalRead(item.id)}
                className={`glass-card p-5 sm:p-6 border-l-4 transition-all ${!item.read
                  ? "border-l-neon-cyan border border-neon-cyan/40 bg-neon-cyan/5 shadow-[0_0_20px_rgba(0,245,212,0.1)]"
                  : "border-l-neon-purple border border-gray-800/80 opacity-85"
                  }`}
              >
                <div className="flex flex-wrap justify-between items-start gap-2 mb-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-base sm:text-lg font-bold text-white">{item.title}</h4>
                    <span className="px-2 py-0.5 rounded-full bg-neon-cyan/15 border border-neon-cyan/30 text-neon-cyan text-[10px] font-bold uppercase">
                      For You
                    </span>
                    {!item.read && (
                      <span className="px-2 py-0.5 rounded-full bg-yellow-500/20 border border-yellow-500/40 text-yellow-300 text-[10px] font-bold uppercase">
                        New
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1 text-xs text-gray-400 bg-gray-900 px-2.5 py-1 rounded">
                      <Calendar size={12} />{" "}
                      {item.createdAt ? new Date(item.createdAt).toLocaleString() : "Recent"}
                    </span>
                    {!item.read && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void markPersonalRead(item.id);
                        }}
                        className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs font-semibold text-white inline-flex items-center gap-1"
                      >
                        <CheckCheck size={12} /> Mark Read
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-sm sm:text-base text-gray-200 leading-relaxed break-words">
                  {item.message}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Global Platform Announcements */}
      <div className="space-y-3.5">
        <h3 className="text-sm font-bold uppercase tracking-wider text-yellow-400 flex items-center gap-2">
          <Megaphone size={16} /> Global Platform Broadcasts
        </h3>
        {liveAnnouncements.length === 0 ? (
          <div className="glass-card p-8 text-center border border-gray-800/80 rounded-2xl">
            <p className="text-sm text-gray-400">No global announcements posted right now.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {liveAnnouncements.map((item) => (
              <div
                key={item.id}
                className="glass-card p-5 sm:p-6 border-l-4 border-l-yellow-500"
              >
                <div className="flex flex-wrap justify-between items-start gap-2 mb-2">
                  <h4 className="text-base sm:text-xl font-bold text-yellow-400">Official Announcement</h4>
                  {item.date && (
                    <span className="flex items-center gap-1 text-xs text-gray-400 bg-gray-900 px-2.5 py-1 rounded">
                      <Calendar size={12} /> {item.date}
                    </span>
                  )}
                </div>
                <p className="text-sm sm:text-base text-gray-200 leading-relaxed break-words">
                  {item.text}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
