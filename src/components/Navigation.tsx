"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Wallet, Gamepad2, User, LogOut, Menu, X } from "lucide-react";
import { auth } from "@/lib/firebase/config";
import { signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { useAuth } from "@/providers/AuthProvider";
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

export default function Navigation() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile } = useAuth();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Don't render navigation on the main landing page if not logged in
  if (pathname === "/" && !user) return null;

  const handleLogout = async () => {
    if (auth) await signOut(auth);
    setIsMobileMenuOpen(false);
    router.push("/");
  };

  const navItems = [
    { name: "Dashboard", href: "/dashboard", icon: Home },
    { name: "Matches", href: "/matches", icon: Gamepad2 },
    { name: "Wallet", href: "/wallet", icon: Wallet },
    { name: "Profile", href: "/profile", icon: User },
  ];

  return (
    <>
      {/* Desktop Sidebar */}
      <div className="hidden md:flex flex-col w-64 h-screen fixed bg-[#14141e] border-r border-gray-800 p-6 z-50">
        <h1 className="text-3xl font-extrabold neon-text-purple mb-10 tracking-tight">LUDOX</h1>
        
        {/* User Balance Snapshot */}
        <div className="bg-black/40 border border-white/5 rounded-xl p-4 mb-6 relative overflow-hidden group">
          <div className="absolute inset-0 bg-gradient-to-r from-neon-purple/10 to-neon-pink/10 opacity-0 group-hover:opacity-100 transition-opacity"></div>
          <p className="text-xs text-gray-500 uppercase tracking-widest mb-1 relative z-10">Balance</p>
          <p className="text-xl font-bold text-white tracking-tight relative z-10">🪙 {profile?.balance || 0}</p>
        </div>

        <nav className="flex-1 space-y-2">
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link 
                key={item.name} 
                href={item.href}
                className={`flex items-center gap-4 px-4 py-3 rounded-xl transition-all relative overflow-hidden group ${
                  isActive 
                    ? "text-white" 
                    : "text-gray-400 hover:text-white hover:bg-white/5"
                }`}
              >
                {isActive && (
                  <motion.div 
                    layoutId="activeNavIndicatorDesktop"
                    className="absolute inset-0 bg-gradient-to-r from-neon-purple/20 to-transparent border-l-2 border-neon-purple z-0"
                    transition={{ type: "spring", stiffness: 300, damping: 30 }}
                  />
                )}
                <Icon size={20} className={`relative z-10 ${isActive ? 'text-neon-cyan drop-shadow-[0_0_8px_rgba(0,245,212,0.8)]' : ''}`} />
                <span className="font-semibold relative z-10">{item.name}</span>
              </Link>
            );
          })}
        </nav>
        <button 
          onClick={handleLogout}
          className="flex items-center gap-4 px-4 py-3 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-xl transition-all w-full mt-4"
        >
          <LogOut size={20} />
          <span className="font-semibold">Logout</span>
        </button>
      </div>

      {/* Mobile Navigation (Floating Header & Bottom Drawer) */}
      <div className="md:hidden">
        {/* Floating Header */}
        <div className="fixed top-0 left-0 right-0 h-16 bg-[#0a0a0f]/90 backdrop-blur-md border-b border-gray-800 z-40 flex items-center justify-between px-4 shadow-lg">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-neon-purple to-neon-pink">
              LUDOX
            </h1>
          </div>
          
          <div className="flex items-center gap-4">
            <div className="bg-black/50 px-3 py-1.5 rounded-full border border-neon-purple/30 shadow-[0_0_10px_rgba(157,78,221,0.2)]">
              <span className="font-bold text-sm text-white">🪙 {profile?.balance || 0}</span>
            </div>
            <button 
              onClick={() => setIsMobileMenuOpen(true)}
              className="p-1 rounded-md text-gray-300 hover:text-white"
            >
              <Menu size={24} />
            </button>
          </div>
        </div>

        {/* Mobile Drawer Menu */}
        <AnimatePresence>
          {isMobileMenuOpen && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm"
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <motion.div 
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={{ type: "spring", damping: 25, stiffness: 200 }}
                className="absolute right-0 top-0 bottom-0 w-64 bg-[#0a0a0f] border-l border-gray-800 p-4 shadow-2xl flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex justify-end mb-8">
                  <button onClick={() => setIsMobileMenuOpen(false)} className="p-2 text-gray-400 hover:text-white bg-white/5 rounded-full">
                    <X size={20} />
                  </button>
                </div>
                
                <div className="space-y-4 flex-1">
                  <div className="px-4 pb-4 border-b border-gray-800 mb-4">
                    <p className="text-sm text-gray-500">Phone</p>
                    <p className="font-mono text-white font-medium">{user?.phoneNumber || "Guest"}</p>
                  </div>
                  
                  <button 
                    onClick={handleLogout}
                    className="flex items-center gap-3 px-4 py-3 rounded-lg text-red-400 hover:bg-red-500/10 w-full transition-colors"
                  >
                    <LogOut size={20} />
                    <span className="font-semibold">Log Out</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Floating Bottom Nav */}
        <nav className="fixed bottom-4 left-4 right-4 z-40 bg-[#14141e]/90 backdrop-blur-xl border border-gray-800 rounded-2xl shadow-[0_10px_40px_rgba(0,0,0,0.5)]">
          <div className="flex justify-around items-center p-2">
            {navItems.map((item) => {
              const isActive = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link 
                  key={item.href} 
                  href={item.href}
                  className="relative flex flex-col items-center justify-center w-16 h-12"
                >
                  {isActive && (
                    <motion.div 
                      layoutId="mobileNavIndicator"
                      className="absolute inset-0 bg-neon-purple/20 rounded-xl"
                      transition={{ type: "spring", stiffness: 300, damping: 30 }}
                    />
                  )}
                  <Icon 
                    size={20} 
                    className={`relative z-10 transition-colors ${
                      isActive 
                        ? 'text-neon-cyan drop-shadow-[0_0_8px_rgba(0,245,212,0.8)]' 
                        : 'text-gray-500'
                    }`} 
                  />
                  <span className={`text-[10px] mt-1 relative z-10 font-medium ${
                    isActive ? 'text-white' : 'text-gray-500'
                  }`}>
                    {item.name}
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </>
  );
}
