"use client";

import { useState, useEffect } from "react";
import { auth } from "@/lib/firebase/config";
import { signInWithCustomToken } from "firebase/auth";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";
import { Gift } from "lucide-react";
import { isValidTenDigitPhone, sanitizePhoneInput } from "@/lib/utils/phone";
import BrandLogo from "@/components/BrandLogo";

export default function Login({ showLogo = true }: { showLogo?: boolean }) {
  const [mode, setMode] = useState<"LOGIN" | "REGISTER" | "FORGOT_PASSWORD">("LOGIN");
  const [name, setName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [referralCheck, setReferralCheck] = useState<{ status: "idle" | "checking" | "valid" | "invalid"; referrerName?: string }>({ status: "idle" });
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  useEffect(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const refParam = urlParams.get("ref");
      const modeParam = urlParams.get("mode")?.toUpperCase();
      if (refParam) {
        const clean = refParam.trim().toUpperCase();
        setReferralCode(clean);
        sessionStorage.setItem("kgf_referral_code", clean);
        setMode("REGISTER");
      } else {
        const stored = sessionStorage.getItem("kgf_referral_code");
        if (stored) setReferralCode(stored);
        if (modeParam === "REGISTER" || modeParam === "SIGNUP") {
          setMode("REGISTER");
        } else if (modeParam === "LOGIN") {
          setMode("LOGIN");
        }
      }
    }
  }, []);

  useEffect(() => {
    const clean = referralCode.trim().toUpperCase();
    if (!clean) {
      setReferralCheck({ status: "idle" });
      return;
    }
    if (clean.length < 3) {
      setReferralCheck({ status: "invalid" });
      return;
    }

    let cancelled = false;
    setReferralCheck({ status: "checking" });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/referrals/validate?code=${encodeURIComponent(clean)}`);
        const json = await res.json();
        if (cancelled) return;
        if (json.valid) {
          setReferralCheck({ status: "valid", referrerName: json.referrerName });
        } else {
          setReferralCheck({ status: "invalid" });
        }
      } catch {
        if (!cancelled) setReferralCheck({ status: "idle" });
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [referralCode]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return toast.error("Please enter your Full Name");
    if (!isValidTenDigitPhone(phoneNumber)) return toast.error("Please enter a valid 10-digit Mobile Number");
    if (!email.trim() || !email.includes('@')) return toast.error("Please enter a valid Email Address");
    if (password.length < 6) return toast.error("Password must be at least 6 characters");
    if (password !== confirmPassword) return toast.error("Passwords do not match");

    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: name,
          phoneNumber,
          email,
          password,
          referralCode: referralCode.trim() || undefined
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to create account");
      }

      if (typeof window !== "undefined") {
        sessionStorage.removeItem("kgf_referral_code");
      }
      await signInWithCustomToken(auth, data.customToken);
      toast.success("Account created successfully!");
      router.push("/dashboard");
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || "Failed to register");
    }
    setLoading(false);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidTenDigitPhone(phoneNumber)) return toast.error("Please enter a valid 10-digit Mobile Number");
    if (!password) return toast.error("Please enter your password");

    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to log in");
      }

      await signInWithCustomToken(auth, data.customToken);
      toast.success("Logged in successfully!");
      router.push("/dashboard");
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || "Login failed");
    }
    setLoading(false);
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      return toast.error("Please enter a valid registered Email Address");
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to send reset email");
      }

      toast.success(data.message || "Password reset email sent! Check your inbox.");
      setMode("LOGIN");
    } catch (error: any) {
      console.error(error);
      toast.error(error.message || "Failed to send reset email");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto glass-card p-5 sm:p-8 neon-border">
      {showLogo && (
        <div className="flex justify-center mb-3 pr-8 sm:pr-0">
          <BrandLogo
            priority
            sizes="140px"
            className="h-14 sm:h-16 w-auto rounded-xl"
          />
        </div>
      )}
      <h2 className="text-xl sm:text-2xl font-bold mb-5 sm:mb-6 text-center neon-text-purple pr-8 sm:pr-0">
        {mode === "LOGIN" && "Player Login"}
        {mode === "REGISTER" && "CREATE ACCOUNT"}
        {mode === "FORGOT_PASSWORD" && "RESET PASSWORD"}
      </h2>

      {mode === "REGISTER" && (
        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Full Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="John Doe"
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-lg p-3 text-white focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-all"
              disabled={loading}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Mobile Number</label>
            <div className="relative flex items-center">
              <span className="absolute left-3 text-gray-500 font-bold text-sm">+91</span>
              <input
                type="tel"
                inputMode="numeric"
                pattern="[0-9]{10}"
                maxLength={10}
                autoComplete="tel-national"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(sanitizePhoneInput(e.target.value))}
                placeholder="9876543210"
                className="w-full bg-[#0a0a0f] border border-gray-800 rounded-lg py-3 pl-11 pr-3 text-white focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-all"
                disabled={loading}
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="john@example.com"
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-lg p-3 text-white focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-all"
              disabled={loading}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-lg p-3 text-white focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-all"
              disabled={loading}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Confirm Password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-lg p-3 text-white focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-all"
              disabled={loading}
            />
          </div>
          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="block text-sm font-medium text-gray-400">Referral Code (Optional)</label>
              {referralCode && referralCheck.status === "checking" && (
                <span className="text-[11px] text-gray-400 font-semibold">Checking...</span>
              )}
              {referralCode && referralCheck.status === "valid" && (
                <span className="text-[11px] text-neon-cyan flex items-center gap-1 font-semibold">
                  <Gift size={12} /> Valid ({referralCheck.referrerName})
                </span>
              )}
              {referralCode && referralCheck.status === "invalid" && (
                <span className="text-[11px] text-red-400 font-semibold">Invalid code</span>
              )}
            </div>
            <input
              type="text"
              value={referralCode}
              onChange={(e) => {
                const val = e.target.value.toUpperCase();
                setReferralCode(val);
                if (!val.trim() && typeof window !== "undefined") {
                  sessionStorage.removeItem("kgf_referral_code");
                }
              }}
              placeholder="e.g. KGF123"
              className={`w-full bg-[#0a0a0f] border rounded-lg p-3 text-white uppercase tracking-wider focus:outline-none focus:ring-1 transition-all ${referralCheck.status === "valid"
                ? "border-neon-cyan/60 focus:border-neon-cyan focus:ring-neon-cyan"
                : referralCheck.status === "invalid"
                  ? "border-red-500/60 focus:border-red-500 focus:ring-red-500"
                  : "border-gray-800 focus:border-neon-purple focus:ring-neon-purple"
                }`}
              disabled={loading}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold py-3 min-h-[48px] rounded-xl hover:opacity-90 transition-opacity disabled:opacity-50 mt-2 text-sm sm:text-base"
          >
            {loading ? "Registering..." : "Create Account"}
          </button>
          <div className="text-center mt-4">
            <button type="button" onClick={() => setMode("LOGIN")} className="text-sm text-gray-400 hover:text-white min-h-[44px] px-3">
              Already have an account? Login
            </button>
          </div>
        </form>
      )}

      {mode === "LOGIN" && (
        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Mobile Number</label>
            <div className="relative flex items-center">
              <span className="absolute left-3 text-gray-500 font-bold text-sm">+91</span>
              <input
                type="tel"
                inputMode="numeric"
                pattern="[0-9]{10}"
                maxLength={10}
                autoComplete="tel-national"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(sanitizePhoneInput(e.target.value))}
                placeholder="9876543210"
                className="w-full bg-[#0a0a0f] border border-gray-800 rounded-lg py-3 pl-11 pr-3 text-white focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-all"
                disabled={loading}
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-lg p-3 text-white focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-all"
              disabled={loading}
            />
          </div>

          <div className="text-right">
            <button type="button" onClick={() => setMode("FORGOT_PASSWORD")} className="text-xs sm:text-sm text-neon-purple hover:text-neon-pink min-h-[40px] px-1">
              Forgot Password?
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold py-3 min-h-[48px] rounded-xl hover:opacity-90 transition-opacity disabled:opacity-50 mt-2 text-sm sm:text-base"
          >
            {loading ? "Logging in..." : "Login Securely"}
          </button>
          <div className="text-center mt-4">
            <button type="button" onClick={() => setMode("REGISTER")} className="text-sm text-gray-400 hover:text-white min-h-[44px] px-3">
              Don't have an account? Create one
            </button>
          </div>
        </form>
      )}

      {mode === "FORGOT_PASSWORD" && (
        <form onSubmit={handleForgotPassword} className="space-y-4">
          <p className="text-sm text-gray-400 mb-4 text-center">
            Enter your registered email address to receive a secure password reset link.
          </p>
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="john@example.com"
              className="w-full bg-[#0a0a0f] border border-gray-800 rounded-lg p-3 text-white focus:outline-none focus:border-neon-purple focus:ring-1 focus:ring-neon-purple transition-all"
              disabled={loading}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold py-3 min-h-[48px] rounded-xl hover:opacity-90 transition-opacity disabled:opacity-50 mt-2 text-sm sm:text-base"
          >
            {loading ? "Sending Link..." : "Send Reset Link"}
          </button>
          <div className="text-center mt-4">
            <button type="button" onClick={() => setMode("LOGIN")} className="text-sm text-gray-400 hover:text-white min-h-[44px] px-3">
              Back to Login
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
