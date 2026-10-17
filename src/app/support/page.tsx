"use client";

import { HelpCircle, MessageSquare, Mail, FileText } from "lucide-react";

export default function SupportPage() {
  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500">
      <div className="flex items-center gap-3 mb-6">
        <HelpCircle className="text-blue-400" size={32} />
        <h2 className="text-3xl font-bold">Help & Support</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="glass-card p-6 hover:bg-gray-800/50 transition-all cursor-pointer">
          <MessageSquare className="text-neon-pink mb-4" size={32} />
          <h3 className="text-xl font-bold mb-2">Live Chat</h3>
          <p className="text-gray-400">Chat with our support agents instantly to resolve your issues.</p>
        </div>

        <div className="glass-card p-6 hover:bg-gray-800/50 transition-all cursor-pointer">
          <Mail className="text-neon-purple mb-4" size={32} />
          <h3 className="text-xl font-bold mb-2">Email Support</h3>
          <p className="text-gray-400">Send us a detailed email at support@ludox.com.</p>
        </div>
      </div>

      <div className="glass-card p-8 mt-8">
        <h3 className="text-2xl font-bold mb-6 flex items-center gap-2">
          <FileText className="text-neon-cyan" /> Frequently Asked Questions
        </h3>
        
        <div className="space-y-4">
          <details className="group bg-[#0a0a0f] p-4 rounded-lg border border-gray-800 cursor-pointer">
            <summary className="font-bold text-white list-none flex justify-between items-center">
              How do I withdraw my winnings?
              <span className="text-neon-pink group-open:rotate-45 transition-transform">+</span>
            </summary>
            <p className="text-gray-400 mt-4 text-sm leading-relaxed">
              Withdrawals are currently processed within 24 hours. You must have a verified UPI ID linked to your account. Go to Wallet &gt; Withdraw to initiate a request.
            </p>
          </details>

          <details className="group bg-[#0a0a0f] p-4 rounded-lg border border-gray-800 cursor-pointer">
            <summary className="font-bold text-white list-none flex justify-between items-center">
              What happens if my opponent doesn't join the room?
              <span className="text-neon-pink group-open:rotate-45 transition-transform">+</span>
            </summary>
            <p className="text-gray-400 mt-4 text-sm leading-relaxed">
              If an opponent fails to join the room within 5 minutes, the match is automatically cancelled, and your locked entry coins will be refunded immediately.
            </p>
          </details>
        </div>
      </div>
    </div>
  );
}
