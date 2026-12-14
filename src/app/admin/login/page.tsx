"use client";

import { useState } from "react";
import { ShieldCheck, Lock, Mail, ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth, db } from "@/lib/firebase/config";
import { doc, getDoc } from "firebase/firestore";
import {
  registerAdminSessionWithServer,
  reportFailedAdminLogin,
} from "@/lib/admin/clientSession";
import BrandLogo from "@/components/BrandLogo";

export default function AdminLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    
    setLoading(true);
    try {
      // 1. Authenticate with Firebase
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      
      // 2. Verify admin role
      const profileDoc = await getDoc(doc(db, "users", userCredential.user.uid));
      const userRole = profileDoc.data()?.role;
      if (!profileDoc.exists() || !['ADMIN', 'SUPER_ADMIN'].includes(userRole)) {
        await reportFailedAdminLogin({
          email,
          uid: userCredential.user.uid,
          reason: `Non-admin login blocked (role: ${userRole || 'NONE'})`,
        });
        await auth.signOut();
        throw new Error("Access Denied: You do not have administrator privileges.");
      }

      // 3. Register per-device admin session on backend & set HTTP-only session cookie
      const idToken = await userCredential.user.getIdToken(true);
      const regResult = await registerAdminSessionWithServer({
        idToken,
        explicitLogin: true,
      });
      if (!regResult.ok) {
        await auth.signOut();
        throw new Error(regResult.error || "Unable to initialize secure admin session.");
      }

      toast.success("Login Successful! Redirecting to dashboard...");
      router.push("/admin");
    } catch (error: any) {
      console.error(error);
      if (error?.code && String(error.code).startsWith("auth/")) {
        await reportFailedAdminLogin({
          email,
          reason: `Firebase Auth failure: ${error.code}`,
        });
      }
      toast.error(error.message || "Invalid credentials");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center bg-[#050508] relative overflow-hidden px-4 py-8">
      {/* Background decorations */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-neon-purple/20 rounded-full blur-[120px] pointer-events-none" />
      
      <div className="bg-[#0a0a0f] border border-gray-800 p-6 sm:p-8 rounded-2xl w-full max-w-md shadow-2xl relative z-10 animate-in fade-in zoom-in-95 duration-500">
        
        <div className="flex flex-col items-center mb-8">
          <BrandLogo
            priority
            sizes="160px"
            className="h-16 sm:h-20 w-auto rounded-2xl mb-3 shadow-[0_0_20px_rgba(139,92,246,0.28)]"
          />
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-neon-purple/10 border border-neon-purple/30 text-xs font-black uppercase tracking-widest text-white">
            <ShieldCheck className="text-neon-pink" size={14} />
            <span>Admin Secure Portal</span>
          </div>
          <h1 className="sr-only">KGF Ludo Admin Login</h1>
          <p className="text-gray-400 text-sm mt-2 text-center">Restricted Access. Admins Only.</p>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Work Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
              <input 
                type="email" 
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@kgfludo.com"
                className="w-full bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-3 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-colors"
                required
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Master Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={18} />
              <input 
                type="password" 
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full bg-[#14141e] border border-gray-800 text-white pl-10 pr-4 py-3 rounded-lg focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-colors"
                required
              />
            </div>
          </div>

          <button 
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-neon-purple hover:bg-neon-pink text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 mt-4 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? "Verifying..." : "Verify Identity"} <ArrowRight size={18} />
          </button>
        </form>

      </div>
    </div>
  );
}
