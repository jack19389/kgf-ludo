"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Image from "next/image";
import Login from "@/components/Login";
import { Trophy, Zap, ShieldCheck, ChevronRight, X, Loader2, Gamepad2 } from "lucide-react";
import { useSettings } from "@/providers/SettingsProvider";

export default function Home() {
  const { landingSettings, loading } = useSettings();
  const [showLogin, setShowLogin] = useState(false);
  const [tickerIndex, setTickerIndex] = useState(0);

  const winners = landingSettings.winnersTicker;

  useEffect(() => {
    if (winners.length === 0) return;
    const interval = setInterval(() => {
      setTickerIndex((prev) => (prev + 1) % winners.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [winners.length]);



  return (
    <main className="min-h-screen flex flex-col relative overflow-hidden bg-[#0a0a0f]">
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

      {/* Header */}
      <header className="w-full p-6 flex justify-between items-center z-10">
        <h1 className="text-3xl font-extrabold tracking-tighter neon-text-purple">LUDOX</h1>
        <button 
          onClick={() => setShowLogin(true)}
          className="px-6 py-2 rounded-full border border-neon-purple/50 text-neon-purple font-bold hover:bg-neon-purple hover:text-white transition-all shadow-[0_0_15px_rgba(157,78,221,0.3)]"
        >
          Login
        </button>
      </header>

      {/* Hero Section */}
      <div className="flex-1 flex flex-col items-center justify-center text-center px-4 z-10 mt-10 md:mt-0">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
        >
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 border border-white/10 mb-8 backdrop-blur-sm">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-green-500"></span>
            </span>
            <span className="text-sm font-medium text-gray-300">{landingSettings.activePlayers}</span>
          </div>

          <h2 
            className="text-5xl md:text-8xl font-black tracking-tight mb-6 leading-tight"
            dangerouslySetInnerHTML={{ __html: landingSettings.heroHeadline }}
          />
          
          <p className="text-xl md:text-2xl text-gray-400 max-w-2xl mx-auto mb-10">
            {landingSettings.heroSubhead}
          </p>

          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setShowLogin(true)}
            className="group relative inline-flex items-center gap-3 px-8 py-4 bg-gradient-to-r from-neon-purple to-neon-pink rounded-full text-white font-bold text-xl shadow-[0_0_30px_rgba(255,0,127,0.5)] overflow-hidden"
          >
            <span className="relative z-10">Start Playing Now</span>
            <ChevronRight className="relative z-10 group-hover:translate-x-1 transition-transform" />
            <div className="absolute inset-0 bg-white/20 translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-out" />
          </motion.button>
        </motion.div>
      </div>

      {/* Live Winners Ticker */}
      <div className="w-full bg-[#14141e]/80 backdrop-blur-md border-y border-gray-800 py-3 z-10 overflow-hidden relative mt-16">
        <div className="absolute left-0 top-0 bottom-0 w-20 bg-gradient-to-r from-[#0a0a0f] to-transparent z-20"></div>
        <div className="absolute right-0 top-0 bottom-0 w-20 bg-gradient-to-l from-[#0a0a0f] to-transparent z-20"></div>
        <div className="flex justify-center items-center">
          <Trophy className="text-yellow-500 mr-4" size={20} />
          {winners.length > 0 && (
            <AnimatePresence mode="wait">
              <motion.p
                key={tickerIndex}
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -20, opacity: 0 }}
                transition={{ duration: 0.3 }}
                className="text-neon-cyan font-bold tracking-wide"
              >
                🎉 {winners[tickerIndex]}
              </motion.p>
            </AnimatePresence>
          )}
        </div>
      </div>

      {/* Game Arena Modes Preview */}
      <div className="z-10 pt-20 px-4 max-w-4xl mx-auto w-full">
        <div className="text-center mb-10">
          <h3 className="text-3xl font-bold mb-4 flex items-center justify-center gap-3">
            <Gamepad2 className="text-neon-cyan" size={32} /> Game Arena Modes
          </h3>
          <p className="text-gray-400">Choose your favorite way to play and win.</p>
        </div>
        <div className="grid md:grid-cols-2 gap-6">
           {/* Ludo Classic Mode */}
           <div 
             onClick={() => setShowLogin(true)}
             className="glass-card p-6 rounded-2xl border border-neon-cyan/50 bg-[#1a1a24] text-center shadow-[0_0_20px_rgba(0,245,212,0.15)] relative overflow-hidden group hover:-translate-y-1 transition-transform cursor-pointer"
           >
             <div className="absolute top-0 right-0 bg-neon-cyan text-black text-xs font-bold px-3 py-1 rounded-bl-lg z-10">ACTIVE</div>
             <div className="relative w-full h-48 mb-4 rounded-xl overflow-hidden border border-white/10">
               <Image src="/images/ludo_classic.jpg" alt="Ludo Classic" fill sizes="(max-width: 768px) 100vw, 50vw" className="object-cover group-hover:scale-105 transition-transform duration-500" />
             </div>
             <h4 className="text-2xl font-bold text-white mt-2">Ludo Classic</h4>
             <p className="text-gray-400 mt-2">Play the original 4-token game</p>
           </div>
           
           {/* 1 Goti Ludo */}
           <div className="glass-card p-6 rounded-2xl border border-gray-800 text-center opacity-70 relative overflow-hidden group hover:-translate-y-1 transition-transform">
             <div className="absolute top-0 right-0 bg-gray-600 text-white text-xs font-bold px-3 py-1 rounded-bl-lg z-10">COMING SOON</div>
             <div className="relative w-full h-48 mb-4 rounded-xl overflow-hidden border border-white/5 grayscale">
               <Image src="/images/one_goti.jpg" alt="1 Goti Ludo" fill sizes="(max-width: 768px) 100vw, 50vw" className="object-cover" />
             </div>
             <h4 className="text-2xl font-bold text-white mt-2">1 Goti Ludo</h4>
             <p className="text-gray-400 mt-2">Fast paced single-token action</p>
           </div>
        </div>
      </div>

      {/* How It Works */}
      <div className="z-10 py-20 px-4 max-w-6xl mx-auto w-full">
        <div className="text-center mb-16">
          <h3 className="text-3xl font-bold mb-4">How It Works</h3>
          <p className="text-gray-400">Three simple steps to start winning.</p>
        </div>
        <div className="grid md:grid-cols-3 gap-8">
          {[
            { icon: Zap, title: "Add Coins", desc: "Add coin and play" },
            { icon: ShieldCheck, title: "Play Match", desc: "Get a room code and play on the official LudoKing app." },
            { icon: Trophy, title: "Win & Withdraw", desc: "Update your result and withdraw winnings instantly to your bank." }
          ].map((feature, i) => (
            <motion.div 
              key={i}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.2 }}
              className="glass-card p-8 rounded-2xl text-center neon-border hover:-translate-y-2 transition-transform duration-300"
            >
              <div className="w-16 h-16 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mx-auto mb-6 shadow-[0_0_15px_rgba(255,255,255,0.05)]">
                <feature.icon size={32} className={i === 0 ? "text-neon-cyan" : i === 1 ? "text-neon-purple" : "text-neon-pink"} />
              </div>
              <h4 className="text-xl font-bold mb-3">{feature.title}</h4>
              <p className="text-gray-400 leading-relaxed">{feature.desc}</p>
            </motion.div>
          ))}
        </div>
      </div>

      {/* Footer */}
      <footer className="z-10 border-t border-gray-800 bg-[#0f0f13] py-8 text-center text-gray-500 text-sm">
        <div className="flex justify-center gap-6 mb-4 flex-wrap">
          <a href="#" className="hover:text-white transition-colors">Terms of Service</a>
          <a href="#" className="hover:text-white transition-colors">Privacy Policy</a>
          <a href="#" className="hover:text-white transition-colors">Responsible Gaming</a>
          <a href="#" className="hover:text-neon-cyan transition-colors font-semibold">Contact Support 24/7</a>
          <a href="#" className="hover:text-neon-pink transition-colors font-bold">💬 Chat</a>
        </div>
        <p>© 2026 LUDOX Platform. All rights reserved.</p>
      </footer>

      {/* Login Modal */}
      <AnimatePresence>
        {showLogin && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="relative w-full max-w-md"
            >
              <button 
                onClick={() => setShowLogin(false)}
                className="absolute -top-12 right-0 text-white hover:text-neon-pink transition-colors bg-white/10 p-2 rounded-full"
              >
                <X size={24} />
              </button>
              <Login />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
