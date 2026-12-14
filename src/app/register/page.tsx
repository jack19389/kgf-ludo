"use client";

import { useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Login from "@/components/Login";
import BrandLogo from "@/components/BrandLogo";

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
      {/* Lightweight CSS Ambient Glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -left-24 w-[420px] h-[420px] rounded-full opacity-20"
        style={{ background: "radial-gradient(circle, rgba(157,78,221,0.55) 0%, rgba(157,78,221,0) 70%)" }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -right-24 w-[420px] h-[420px] rounded-full opacity-20"
        style={{ background: "radial-gradient(circle, rgba(255,0,127,0.45) 0%, rgba(255,0,127,0) 70%)" }}
      />

      <div className="w-full max-w-md relative z-10">
        <div className="text-center mb-5 sm:mb-6 flex flex-col items-center">
          <Link href="/" className="inline-flex rounded-2xl mb-2" aria-label="KGF Ludo Home">
            <BrandLogo
              priority
              sizes="(max-width: 640px) 140px, 180px"
              className="h-16 sm:h-20 w-auto rounded-2xl"
            />
          </Link>
          <h1 className="sr-only">KGF Ludo Registration</h1>
          <p className="text-gray-400 text-xs sm:text-sm mt-1">Create an account to claim your referral bonuses and play!</p>
        </div>

        <div className="bg-[#12121c] border border-white/10 rounded-2xl p-2 sm:p-4 shadow-2xl backdrop-blur-xl">
          <Login showLogo={false} />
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

