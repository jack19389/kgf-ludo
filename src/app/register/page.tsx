"use client";

import { useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Login from "@/components/Login";
import { motion } from "framer-motion";

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const refCode = searchParams.get("ref");
    if (refCode && typeof window !== "undefined") {
      sessionStorage.setItem("kgf_referral_code", refCode.trim().toUpperCase());
    }
  }, [searchParams]);

  return (
    <main className="min-h-dvh flex items-center justify-center px-3.5 py-6 pt-[max(1.5rem,env(safe-area-inset-top,0px))] pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] bg-[#0a0a0f] relative overflow-x-clip">
      {/* Dynamic Background Glows */}
      <motion.div
        animate={{ scale: [1, 1.2, 1], opacity: [0.1, 0.2, 0.1] }}
        transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
        className="absolute top-[-20%] left-[-10%] w-[50vw] h-[50vw] bg-neon-purple rounded-full mix-blend-screen filter blur-[120px] pointer-events-none"
      />
      <motion.div
        animate={{ scale: [1, 1.3, 1], opacity: [0.1, 0.2, 0.1] }}
        transition={{ duration: 10, repeat: Infinity, ease: "easeInOut", delay: 2 }}
        className="absolute bottom-[-20%] right-[-10%] w-[50vw] h-[50vw] bg-neon-pink rounded-full mix-blend-screen filter blur-[120px] pointer-events-none"
      />

      <div className="w-full max-w-md relative z-10">
        <div className="text-center mb-5 sm:mb-6">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight neon-text-purple">KGF Ludo</h1>
          <p className="text-gray-400 text-xs sm:text-sm mt-1">Create an account to claim your referral bonuses and play!</p>
        </div>

        <div className="bg-[#12121c] border border-white/10 rounded-2xl p-2 sm:p-4 shadow-2xl backdrop-blur-xl">
          <Login />
        </div>
      </div>
    </main>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[#0a0a0f] flex items-center justify-center text-white">Loading...</div>}>
      <RegisterContent />
    </Suspense>
  );
}

