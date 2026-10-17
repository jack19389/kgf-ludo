"use client";

import { useState } from "react";
import { auth } from "@/lib/firebase/config";
import { signInWithCustomToken, sendPasswordResetEmail } from "firebase/auth";
import toast from "react-hot-toast";
import { useRouter } from "next/navigation";

export default function Login() {
  const [mode, setMode] = useState<"LOGIN" | "REGISTER" | "FORGOT_PASSWORD">("LOGIN");
  const [name, setName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return toast.error("Please enter your Full Name");
    if (!phoneNumber.trim()) return toast.error("Please enter your Mobile Number");
    if (!email.trim() || !email.includes('@')) return toast.error("Please enter a valid Email Address");
    if (password.length < 6) return toast.error("Password must be at least 6 characters");
    if (password !== confirmPassword) return toast.error("Passwords do not match");

    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: name, phoneNumber, email, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to create account");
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
    if (!phoneNumber.trim()) return toast.error("Please enter your Mobile Number");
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
    if (!email.trim() || !email.includes('@')) return toast.error("Please enter a valid registered Email Address");

    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email);
      toast.success("Password reset email sent! Check your inbox.");
      setMode("LOGIN");
    } catch (error: any) {
      console.error(error);
      if (error.code === 'auth/user-not-found') {
        toast.error("No account found with this email address");
      } else {
        toast.error(error.message || "Failed to send reset email");
      }
    }
    setLoading(false);
  };

  return (
    <div className="w-full max-w-md mx-auto glass-card p-8 neon-border">
      <h2 className="text-3xl font-bold mb-6 text-center neon-text-purple">
        {mode === "LOGIN" && "LUDOX LOGIN"}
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
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value.replace('+91', ''))}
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
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold py-3 rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 mt-2"
          >
            {loading ? "Registering..." : "Create Account"}
          </button>
          <div className="text-center mt-4">
            <button type="button" onClick={() => setMode("LOGIN")} className="text-sm text-gray-400 hover:text-white">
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
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value.replace('+91', ''))}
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
            <button type="button" onClick={() => setMode("FORGOT_PASSWORD")} className="text-xs text-neon-purple hover:text-neon-pink">
              Forgot Password?
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold py-3 rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 mt-2"
          >
            {loading ? "Logging in..." : "Login Securely"}
          </button>
          <div className="text-center mt-4">
            <button type="button" onClick={() => setMode("REGISTER")} className="text-sm text-gray-400 hover:text-white">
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
            className="w-full bg-gradient-to-r from-neon-purple to-neon-pink text-white font-bold py-3 rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 mt-2"
          >
            {loading ? "Sending Link..." : "Send Reset Link"}
          </button>
          <div className="text-center mt-4">
            <button type="button" onClick={() => setMode("LOGIN")} className="text-sm text-gray-400 hover:text-white">
              Back to Login
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
