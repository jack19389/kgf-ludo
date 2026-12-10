"use client";

import { useEffect } from "react";
import { useToasterStore, toast } from "react-hot-toast";

interface SingleToastLimiterProps {
  limit?: number;
}

/**
 * Ensures only a single toast popup is visible at any given time.
 * When a new error or notification arrives, older toasts are immediately dismissed
 * so users never see multiple stacked popups.
 */
export default function SingleToastLimiter({ limit = 1 }: SingleToastLimiterProps) {
  const { toasts } = useToasterStore();

  useEffect(() => {
    toasts
      .filter((t) => t.visible)
      .filter((_, i) => i >= limit)
      .forEach((t) => toast.dismiss(t.id));
  }, [toasts, limit]);

  return null;
}
