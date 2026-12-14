"use client";

import dynamic from "next/dynamic";
import { useAuth } from "@/providers/AuthProvider";

const LiveMatchWatcher = dynamic(() => import("./LiveMatchWatcher"), {
  ssr: false,
});

/**
 * Mounts LiveMatchWatcher only for authenticated sessions so guest visitors
 * on public pages (like the landing page) avoid downloading match-watcher JS.
 */
export default function AuthenticatedMatchWatcher() {
  const { user } = useAuth();
  if (!user?.uid) return null;
  return <LiveMatchWatcher />;
}
