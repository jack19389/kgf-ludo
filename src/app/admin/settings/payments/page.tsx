"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, ExternalLink } from "lucide-react";

export default function PaymentSettingsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/admin/payments/settings");
  }, [router]);

  return (
    <div className="p-4 sm:p-8 text-white min-h-[400px] flex flex-col items-center justify-center text-center">
      <CreditCard className="text-neon-cyan animate-pulse mb-4" size={48} />
      <h2 className="text-2xl font-bold mb-2">Redirecting to Dynamic QR Settings...</h2>
      <p className="text-gray-400 mb-6 text-sm">
        Please use the enhanced Dynamic QR Payment Settings with QR code image uploading.
      </p>
      <a
        href="/admin/payments/settings"
        className="px-6 py-3 bg-neon-cyan text-black font-bold rounded-xl flex items-center gap-2 hover:bg-cyan-300 transition-colors"
      >
        Go to Dynamic QR Settings <ExternalLink size={16} />
      </a>
    </div>
  );
}
