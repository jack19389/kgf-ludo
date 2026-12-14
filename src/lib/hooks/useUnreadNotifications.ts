"use client";

import { useEffect, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";

export function useUnreadNotifications(
  userId?: string | null,
  onlyType?: string
): number {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!db || !userId) {
      setUnreadCount(0);
      return;
    }

    const q = query(
      collection(db, "notifications"),
      where("userId", "==", userId),
      orderBy("createdAt", "desc"),
      limit(50)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        let count = 0;
        snap.forEach((doc) => {
          const data = doc.data();
          if (onlyType && data?.type !== onlyType) {
            return;
          }
          if (!data?.read) {
            count += 1;
          }
        });
        setUnreadCount(count);
      },
      () => {
        // Ignore transient permission/network warnings in shell nav
      }
    );

    return () => unsub();
  }, [userId, onlyType]);

  return unreadCount;
}

export function useUnreadAnnouncements(userId?: string | null): number {
  return useUnreadNotifications(userId, "ADMIN_ANNOUNCEMENT");
}
