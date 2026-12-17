"use client";

import { useAuth } from "@/providers/AuthProvider";
import { useState, useEffect, Suspense } from "react";
import dynamic from "next/dynamic";
import { Wallet as WalletIcon, QrCode, History, IndianRupee, ShieldCheck, UploadCloud, CheckCircle, ArrowDownToLine, Plus, Clock, Copy, Check, Image as ImageIcon, FileText } from "lucide-react";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";
import { isValidTenDigitPhone, sanitizePhoneInput } from "@/lib/utils/phone";

const CldUploadWidget = dynamic(
  () => import("next-cloudinary").then((mod) => mod.CldUploadWidget),
  {
    ssr: false,
    loading: () => (
      <span className="text-xs text-gray-400">Loading QR uploader...</span>
    ),
  }
);

const TransactionHistory = dynamic(() => import("./components/TransactionHistory"), {
  loading: () => (
    <div className="glass-card p-6 rounded-2xl border border-white/10 space-y-3 animate-pulse">
      <div className="h-6 w-48 bg-white/10 rounded" />
      <div className="h-14 w-full bg-white/5 rounded-xl" />
      <div className="h-14 w-full bg-white/5 rounded-xl" />
    </div>
  ),
});
import {
  isValidUtr,
  MAX_DEPOSIT_AMOUNT,
  MIN_DEPOSIT_AMOUNT,
  normalizeUtr,
  QR_DEPOSIT_MAX_AMOUNT,
  sanitizeUtrDigitsInput,
} from "@/lib/payments/depositRules";

const ACTIVE_DEPOSIT_STORAGE_KEY = "kgf_active_deposit_v1";

function WalletContent() {
  const { profile, user } = useAuth();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') === 'withdraw' ? 'WITHDRAW' : 'DEPOSIT';

  const [activeTab, setActiveTab] = useState<"DEPOSIT" | "WITHDRAW">(initialTab);
  const [amount, setAmount] = useState<number | "">("");
  const [withdrawMethod, setWithdrawMethod] = useState<"UPI" | "PHONE" | "QR">("UPI");
  const [withdrawDetails, setWithdrawDetails] = useState("");
  const [confirmWithdrawDetails, setConfirmWithdrawDetails] = useState("");
  const [loading, setLoading] = useState(false);
  const [paymentState, setPaymentState] = useState<"INPUT" | "QR" | "UPI_MANUAL" | "SUBMITTED">("INPUT");
  const [paymentDetails, setPaymentDetails] = useState<any>(null);
  const [utr, setUtr] = useState("");
  const [screenshotUrl, setScreenshotUrl] = useState("");
  const [uploadingScreenshot, setUploadingScreenshot] = useState(false);
  const [copiedUpiId, setCopiedUpiId] = useState(false);
  const [timeLeft, setTimeLeft] = useState<number>(0);

  const quickAmounts = [100, 500, 1000, 2000, 3500, 5000];

  const [pendingWithdrawals, setPendingWithdrawals] = useState<any[]>([]);

  // Restore unexpired deposit session across tab reloads
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(ACTIVE_DEPOSIT_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved?.paymentDetails?.expiresAt && saved.paymentDetails.expiresAt > Date.now()) {
        setPaymentDetails(saved.paymentDetails);
        if (saved.amount) setAmount(saved.amount);
        if (saved.paymentState === "SUBMITTED") {
          setPaymentState("SUBMITTED");
        } else {
          setPaymentState(
            saved.paymentDetails.depositMethod === "UPI_ID_MANUAL" ? "UPI_MANUAL" : "QR"
          );
        }
      } else {
        window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  // Expire any stale deposit requests belonging to the user when opening Wallet
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    user.getIdToken().then((token) => {
      if (cancelled || !token) return;
      fetch("/api/payments/expire", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ scope: "user" }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data?.cancelledOrderIds?.length) {
            window.dispatchEvent(new Event("wallet-updated"));
          }
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let unsubscribe: () => void;
    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, query, where, onSnapshot }) => {
        if (!db) return;
        const q = query(
          collection(db, "withdrawRequests"),
          where("userId", "==", user.uid),
          where("status", "==", "PENDING")
        );
        unsubscribe = onSnapshot(q, (snapshot) => {
          const reqs: any[] = [];
          snapshot.forEach(doc => reqs.push({ id: doc.id, ...doc.data() }));
          setPendingWithdrawals(reqs);
        });
      });
    });
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [user]);

  // Real-time listener on active payment request (both QR_ONLY and submitted UPI_ID_MANUAL)
  // so the screen updates/closes immediately when admin approves, rejects, or 15-min timeout auto-cancels.
  useEffect(() => {
    const activeOrderId = paymentDetails?.orderId;
    if (!user || !activeOrderId || (paymentState !== "QR" && paymentState !== "SUBMITTED")) {
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ doc, onSnapshot }) => {
        if (cancelled || !db) return;
        const paymentRef = doc(db, "paymentRequests", activeOrderId);
        unsubscribe = onSnapshot(
          paymentRef,
          (snap) => {
            if (!snap.exists()) {
              try {
                window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
              } catch { }
              setPaymentDetails(null);
              setUtr("");
              setScreenshotUrl("");
              setPaymentState("INPUT");
              return;
            }

            const data = snap.data();
            if (data.status === "VERIFIED" || data.status === "PAID") {
              try {
                window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
              } catch { }
              const credited = Number(data.creditedCoins || data.requestedCoins || paymentDetails?.requestedCoins || 0);
              setPaymentDetails(null);
              setAmount("");
              setUtr("");
              setScreenshotUrl("");
              setPaymentState("INPUT");
              toast.success(`Deposit approved! 🪙 ${credited} coins added to your wallet.`);
              window.dispatchEvent(new Event("wallet-updated"));
            } else if (data.status === "REJECTED") {
              try {
                window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
              } catch { }
              setPaymentDetails(null);
              setUtr("");
              setScreenshotUrl("");
              setPaymentState("INPUT");
              toast.error(
                data.rejectionReason
                  ? `Deposit rejected: ${data.rejectionReason}`
                  : "Deposit request was rejected by admin."
              );
              window.dispatchEvent(new Event("wallet-updated"));
            } else if (data.status === "CANCELLED" || data.status === "EXPIRED") {
              try {
                window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
              } catch { }
              setPaymentDetails(null);
              setUtr("");
              setScreenshotUrl("");
              setPaymentState("INPUT");
              if (data.autoCancelled) {
                toast.error("Payment request cancelled — admin did not verify or reject within 15 minutes.");
              }
              window.dispatchEvent(new Event("wallet-updated"));
            }
          },
          (error) => {
            console.warn("Active payment listener error:", error);
          }
        );
      });
    });

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [user, paymentDetails?.orderId, paymentDetails?.requestedCoins, paymentState]);

  useEffect(() => {
    if ((paymentState === "QR" || paymentState === "UPI_MANUAL" || paymentState === "SUBMITTED") && paymentDetails?.expiresAt) {
      const updateTimer = () => {
        const remaining = Math.max(0, Math.floor((paymentDetails.expiresAt - Date.now()) / 1000));
        setTimeLeft(remaining);
        return remaining;
      };
      const initialRemaining = updateTimer();
      if (initialRemaining <= 0) {
        setPaymentState("INPUT");
        try {
          window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
        } catch { }
        toast.error("Payment request cancelled — 15-minute verification window expired.");
        if (paymentDetails?.orderId) {
          user?.getIdToken().then((token) => {
            fetch('/api/payments/cancel', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({ orderId: paymentDetails.orderId })
            }).finally(() => {
              window.dispatchEvent(new Event("wallet-updated"));
            });
          });
        }
        return;
      }

      const interval = setInterval(() => {
        const remaining = updateTimer();
        if (remaining <= 0) {
          clearInterval(interval);
          setPaymentState("INPUT");
          try {
            window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
          } catch { }
          toast.error("Payment request cancelled — 15-minute verification window expired.");
          if (paymentDetails?.orderId) {
            user?.getIdToken().then((token) => {
              fetch('/api/payments/cancel', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ orderId: paymentDetails.orderId })
              }).finally(() => {
                window.dispatchEvent(new Event("wallet-updated"));
              });
            });
          }
        }
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [paymentState, paymentDetails, user]);

  const handleWithdraw = async () => {
    const currentBal = Number(profile?.balance || 0);
    if (currentBal < 0) {
      return toast.error(`Cannot withdraw while you have an outstanding penalty debt of 🪙 ${Math.abs(currentBal)}.`);
    }
    if (!amount || amount < 500) return toast.error("Minimum withdraw amount is ₹500");
    if (amount > currentBal) return toast.error("Insufficient balance");
    if (!withdrawDetails) return toast.error("Please enter withdrawal details");
    if (withdrawMethod === "PHONE" && !isValidTenDigitPhone(withdrawDetails)) {
      return toast.error("Please enter a valid 10-digit Phone Number");
    }
    if ((withdrawMethod === "UPI" || withdrawMethod === "PHONE") && withdrawDetails !== confirmWithdrawDetails) {
      return toast.error(`${withdrawMethod === "UPI" ? "UPI IDs" : "Phone numbers"} do not match!`);
    }

    setLoading(true);
    try {
      const { db } = await import("@/lib/firebase/config");
      const { collection, addDoc } = await import("firebase/firestore");

      await addDoc(collection(db, "withdrawRequests"), {
        userId: user?.uid,
        userName: profile?.displayName || "Unknown",
        userPhone: profile?.phoneNumber || "Unknown",
        amount: amount,
        method: withdrawMethod,
        paymentAddress: withdrawDetails,
        upiId: withdrawDetails, // kept for backward compatibility
        status: "PENDING",
        createdAt: Date.now()
      });

      toast.success("Withdraw request submitted! It will be processed soon.");
      setAmount("");
      setWithdrawDetails("");
      setConfirmWithdrawDetails("");
    } catch (error: any) {
      toast.error(error.message || "Failed to submit request");
    } finally {
      setLoading(false);
    }
  };

  const handleAddCoins = async () => {
    const numericAmount = Number(amount);
    if (!Number.isInteger(numericAmount)) {
      return toast.error(`Please enter a whole amount between ₹${MIN_DEPOSIT_AMOUNT} and ₹${MAX_DEPOSIT_AMOUNT.toLocaleString("en-IN")}`);
    }
    if (numericAmount < MIN_DEPOSIT_AMOUNT) {
      return toast.error(`Minimum deposit amount is ₹${MIN_DEPOSIT_AMOUNT}`);
    }
    if (numericAmount > MAX_DEPOSIT_AMOUNT) {
      return toast.error(`Maximum deposit amount is ₹${MAX_DEPOSIT_AMOUNT.toLocaleString("en-IN")}`);
    }
    setLoading(true);

    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ amount: numericAmount })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create payment');

      setUtr("");
      setScreenshotUrl("");
      setPaymentDetails(data);
      const nextState = data.depositMethod === "UPI_ID_MANUAL" ? "UPI_MANUAL" : "QR";
      setPaymentState(nextState);
      try {
        window.sessionStorage.setItem(
          ACTIVE_DEPOSIT_STORAGE_KEY,
          JSON.stringify({ amount: numericAmount, paymentDetails: data })
        );
      } catch { }
      if (nextState === "QR") {
        window.dispatchEvent(new Event("wallet-updated"));
      }
      toast.success(
        nextState === "UPI_MANUAL"
          ? "Pay the exact amount to the Admin UPI ID and upload screenshot + UTR."
          : "QR Code generated and request sent to Admin! Complete your exact payment."
      );
    } catch (error: any) {
      toast.error(error.message || "Failed to create payment");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyUpiId = async (text: string) => {
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const el = document.createElement("textarea");
        el.value = text;
        el.setAttribute("readonly", "");
        el.style.cssText = "position:fixed;inset-block-start:0;opacity:0;";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
      }
      setCopiedUpiId(true);
      toast.success("UPI ID copied!");
      setTimeout(() => setCopiedUpiId(false), 2000);
    } catch {
      toast.error("Could not copy UPI ID. Please copy manually.");
    }
  };

  const handleScreenshotFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      return toast.error("Please select a valid image screenshot (PNG, JPG, WebP).");
    }
    if (file.size > 10 * 1024 * 1024) {
      return toast.error("Screenshot file must be smaller than 10MB.");
    }

    setUploadingScreenshot(true);
    try {
      const token = await user?.getIdToken();
      const formData = new FormData();
      formData.append("file", file);
      formData.append("purpose", "payment_proof");

      const res = await fetch("/api/upload", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Failed to upload payment screenshot");
      }
      setScreenshotUrl(data.url);
      toast.success("Payment screenshot uploaded!");
    } catch (error: any) {
      toast.error(error.message || "Screenshot upload failed");
    } finally {
      setUploadingScreenshot(false);
    }
  };

  const handleSubmitProof = async () => {
    const isManualLarge =
      paymentDetails?.depositMethod === "UPI_ID_MANUAL" ||
      Number(paymentDetails?.requestedCoins || paymentDetails?.paymentAmount || 0) > QR_DEPOSIT_MAX_AMOUNT;
    const cleanedUtr = normalizeUtr(utr);

    if (isManualLarge) {
      if (!screenshotUrl) {
        return toast.error("Please upload your payment screenshot first.");
      }
      if (!isValidUtr(cleanedUtr)) {
        return toast.error("UTR must be strictly 12 numeric digits (0-9).");
      }
    }

    setLoading(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          orderId: paymentDetails.orderId,
          utr: isManualLarge ? cleanedUtr : utr,
          screenshotUrl
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit proof');

      const updatedDetails = {
        ...paymentDetails,
        expiresAt: data.expiresAt || paymentDetails?.expiresAt,
        submittedAt: data.submittedAt || Date.now(),
      };
      setPaymentDetails(updatedDetails);
      setPaymentState("SUBMITTED");
      try {
        window.sessionStorage.setItem(
          ACTIVE_DEPOSIT_STORAGE_KEY,
          JSON.stringify({
            amount: Number(paymentDetails?.requestedCoins || amount || 0),
            paymentDetails: updatedDetails,
            paymentState: "SUBMITTED",
          })
        );
      } catch { }
      window.dispatchEvent(new Event("wallet-updated"));
      toast.success("Deposit request submitted for admin verification (valid for 15 minutes)");
    } catch (error: any) {
      toast.error(error.message || "Failed to submit proof");
    } finally {
      setLoading(false);
    }
  };

  const handleCancelRequest = async () => {
    if (!paymentDetails?.orderId) {
      setPaymentState("INPUT");
      return;
    }
    setLoading(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ orderId: paymentDetails.orderId })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to cancel request');

      setPaymentState("INPUT");
      try {
        window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
      } catch { }
      toast.success("Payment request cancelled");
      window.dispatchEvent(new Event("wallet-updated"));
    } catch (error: any) {
      toast.error(error.message || "Failed to cancel request");
    } finally {
      setLoading(false);
    }
  };

  const handleCancelWithdrawal = async (requestId: string) => {
    if (!window.confirm("Are you sure you want to cancel this withdrawal request?")) return;
    setLoading(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/withdrawals/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ requestId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to cancel withdrawal request');
      toast.success("Withdrawal request cancelled.");
      window.dispatchEvent(new Event("wallet-updated"));
    } catch (error: any) {
      toast.error(error.message || "Failed to cancel withdrawal request.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center gap-3 mb-4 sm:mb-6">
        <WalletIcon className="text-neon-purple shrink-0" size={28} />
        <h2 className="text-2xl sm:text-3xl font-bold">My Wallet</h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">

        {/* Balance Card */}
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          className="lg:col-span-5 max-w-md w-full mx-auto lg:max-w-none"
        >
          <div className="relative w-full aspect-[1.586/1] rounded-2xl overflow-hidden p-5 sm:p-6 text-white shadow-[0_10px_30px_rgba(157,78,221,0.3)]">
            <div className="absolute inset-0 bg-gradient-to-br from-neon-purple via-gray-900 to-[#14141e] z-0"></div>

            {/* Background pattern */}
            <div className="absolute inset-0 opacity-20 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] z-0 mix-blend-overlay"></div>

            {/* Glossy overlay */}
            <div className="absolute inset-0 bg-gradient-to-br from-white/20 to-transparent z-0 rounded-2xl pointer-events-none"></div>

            <div className="relative z-10 h-full flex flex-col justify-between">
              <div className="flex justify-between items-start gap-2">
                <span className="font-bold tracking-widest text-base sm:text-lg opacity-80">KGF Ludo Card</span>
                <ShieldCheck className="text-white/80 shrink-0" />
              </div>

              <div className="min-w-0">
                <p className="text-white/60 text-xs tracking-wider mb-1 uppercase">
                  {Number(profile?.balance || 0) < 0 ? "Wallet Balance (Negative)" : "Available Balance"}
                </p>
                <div className="flex flex-wrap items-end gap-2">
                  <span
                    className={`text-3xl sm:text-4xl font-black tracking-tight drop-shadow-lg truncate ${Number(profile?.balance || 0) < 0 ? "text-rose-300" : "text-white"
                      }`}
                  >
                    🪙 {profile?.balance ?? 0}
                  </span>
                </div>
                {Number(profile?.balance || 0) < 0 && (
                  <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/25 border border-rose-400/50 text-[11px] font-extrabold text-rose-100">
                    Outstanding Debt: 🪙 {Math.abs(Number(profile?.balance || 0))}
                  </div>
                )}
              </div>

              <div className="flex justify-between items-end border-t border-white/20 pt-3 sm:pt-4 mt-2">
                <div>
                  <p className="text-[10px] text-white/50 uppercase tracking-widest">
                    {Number(profile?.balance || 0) < 0 ? "Available / Locked" : "Locked"}
                  </p>
                  <p className="text-xs sm:text-sm font-bold opacity-90 tracking-widest">
                    {Number(profile?.balance || 0) < 0
                      ? `🪙 0 / 🪙 ${profile?.lockedBalance || 0}`
                      : `🪙 ${profile?.lockedBalance || 0}`}
                  </p>
                </div>
                <div className="text-[10px] text-white/50 uppercase tracking-widest">
                  {Number(profile?.balance || 0) < 0 ? "DEBT DUE" : "MEMBER"}
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          className="glass-card p-4 sm:p-6 lg:col-span-7 border border-gray-800 shadow-xl bg-[#14141e]"
        >
          {/* Tabs */}
          <div className="flex gap-2.5 sm:gap-4 mb-5 sm:mb-6 border-b border-gray-800 pb-4">
            <button
              onClick={() => { setActiveTab("DEPOSIT"); setAmount(""); }}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-2 font-bold px-4 sm:px-5 py-2.5 min-h-[44px] text-sm sm:text-base rounded-xl transition-all ${activeTab === 'DEPOSIT'
                ? 'bg-purple-600/25 text-white border border-purple-500/50 shadow-sm'
                : 'text-gray-400 hover:text-white border border-transparent'
                }`}
            >
              <Plus size={18} className={activeTab === 'DEPOSIT' ? 'text-purple-400' : ''} /> Deposit
            </button>
            <button
              onClick={() => { setActiveTab("WITHDRAW"); setAmount(""); }}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-2 font-bold px-4 sm:px-5 py-2.5 min-h-[44px] text-sm sm:text-base rounded-xl transition-all ${activeTab === 'WITHDRAW'
                ? 'bg-pink-600/25 text-white border border-pink-500/50 shadow-sm'
                : 'text-gray-400 hover:text-white border border-transparent'
                }`}
            >
              <ArrowDownToLine size={18} className={activeTab === 'WITHDRAW' ? 'text-pink-400' : ''} /> Withdraw
            </button>
          </div>

          <AnimatePresence mode="wait">
            {activeTab === "DEPOSIT" && paymentState === "INPUT" && (
              <motion.div
                key="deposit-input"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <h3 className="text-xl font-bold mb-4 flex items-center gap-2 text-white">
                  <IndianRupee size={20} className="text-purple-400" /> Add Money
                </h3>

                <div className="mb-6">
                  <label className="block text-sm text-gray-300 font-medium mb-2">Enter Amount (₹)</label>
                  <input
                    type="number"
                    min={MIN_DEPOSIT_AMOUNT}
                    step="1"
                    value={amount}
                    onKeyDown={(e) => {
                      if (e.key === '-' || e.key === '+' || e.key === 'e' || e.key === 'E' || e.key === '.') {
                        e.preventDefault();
                      }
                    }}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (val < 0) return;
                      setAmount(val ? Math.floor(val) : "");
                    }}
                    placeholder={`e.g. 500 (Min ₹${MIN_DEPOSIT_AMOUNT})`}
                    className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-4 text-2xl font-bold text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 transition-colors"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
                    <p className="text-xs text-gray-400 font-medium">Minimum add money: ₹{MIN_DEPOSIT_AMOUNT} • 1 Rupee = 1 Coin</p>
                    {Number(amount) >= MIN_DEPOSIT_AMOUNT && (
                      <span
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                          Number(amount) > QR_DEPOSIT_MAX_AMOUNT
                            ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                            : "bg-cyan-500/15 text-neon-cyan border-cyan-500/40"
                        }`}
                      >
                        {Number(amount) > QR_DEPOSIT_MAX_AMOUNT
                          ? "Above ₹2,000: Admin UPI ID + Screenshot & UTR"
                          : `₹${MIN_DEPOSIT_AMOUNT} – ₹2,000: QR Code Only`}
                      </span>
                    )}
                  </div>
                  {amount !== "" && Number(amount) < MIN_DEPOSIT_AMOUNT && (
                    <p className="text-xs text-rose-400 font-semibold mt-1.5">
                      Minimum deposit amount is ₹{MIN_DEPOSIT_AMOUNT}.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2.5 sm:gap-3 mb-6 sm:mb-8">
                  {quickAmounts.map((q) => (
                    <motion.button
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      key={q}
                      onClick={() => setAmount(q)}
                      className="px-4 py-2.5 min-h-[44px] rounded-full border border-gray-700 hover:border-purple-500 hover:bg-purple-500/10 transition-all text-sm font-medium text-gray-200 hover:text-white"
                    >
                      + ₹{q.toLocaleString("en-IN")}
                    </motion.button>
                  ))}
                </div>

                <motion.button
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={handleAddCoins}
                  disabled={loading || !amount || Number(amount) < MIN_DEPOSIT_AMOUNT}
                  className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-bold py-4 rounded-xl hover:from-purple-500 hover:to-indigo-500 transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-lg shadow-lg shadow-purple-600/20"
                >
                  {loading
                    ? "Processing..."
                    : Number(amount) > QR_DEPOSIT_MAX_AMOUNT
                      ? "Continue with Admin UPI ID"
                      : "Generate QR"}{" "}
                  {Number(amount) > QR_DEPOSIT_MAX_AMOUNT ? <FileText size={20} /> : <QrCode size={20} />}
                </motion.button>
              </motion.div>
            )}

            {/* Case A: ₹100 to ₹2,000 Inclusive — QR Code Only (NEVER displays Admin UPI ID) */}
            {activeTab === "DEPOSIT" && paymentState === "QR" && paymentDetails && paymentDetails.depositMethod !== "UPI_ID_MANUAL" && (
              <motion.div
                key="qr"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="text-center py-2"
              >
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold text-neon-cyan bg-cyan-950/50 border border-cyan-800/60 px-3 py-1 rounded-full uppercase tracking-wider flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping"></span>
                    QR Active • Sent to Admin
                  </span>
                  <span className="text-xs text-gray-400 font-mono">
                    Expires: <strong className="text-yellow-400">{Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}</strong>
                  </span>
                </div>

                <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-xl p-3 mb-3 text-left text-xs text-emerald-200 flex items-center gap-2">
                  <CheckCircle size={16} className="text-emerald-400 shrink-0" />
                  <span>Your deposit request has been sent to Admin automatically. Scan &amp; pay below — no extra confirmation tap required.</span>
                </div>

                <div className="bg-red-500/10 border border-red-500/50 rounded-xl p-3 mb-4 text-left">
                  <p className="text-red-400 font-bold text-xs uppercase tracking-wider">⚠️ CRITICAL INSTRUCTION:</p>
                  <p className="text-gray-200 text-sm mt-1">
                    Scan the QR code below and pay <span className="font-mono font-bold text-yellow-300 text-lg">₹{paymentDetails.paymentAmount}</span> exactly. Do not round up or down, or your deposit will fail verification.
                  </p>
                </div>

                {/* Dynamic QR Display (Strictly QR Only) */}
                <div className="relative w-52 h-52 sm:w-64 sm:h-64 bg-white mx-auto rounded-2xl flex flex-col items-center justify-center mb-4 p-3 shadow-2xl border-4 border-neon-purple/40">
                  <img
                    src={paymentDetails.qrImageUrl}
                    alt="Dynamic UPI QR Code"
                    className="w-full h-full object-contain"
                  />
                </div>

                {/* Order & Amount Details */}
                <div className="bg-[#0e0e17] rounded-xl p-4 mb-4 text-left w-full mx-auto border border-gray-800 space-y-2.5">
                  <div className="flex justify-between items-center text-sm text-gray-400">
                    <span>Deposit Amount:</span>
                    <span className="text-white font-bold">₹{paymentDetails.requestedCoins || amount} (🪙 {paymentDetails.requestedCoins || amount})</span>
                  </div>
                  <div className="flex justify-between items-center text-sm text-gray-400 border-t border-gray-800 pt-2">
                    <span>EXACT Amount to Pay:</span>
                    <span className="font-black font-mono text-xl text-neon-cyan">₹{paymentDetails.paymentAmount}</span>
                  </div>
                </div>

                <div className="bg-yellow-500/10 border border-yellow-500/40 rounded-xl p-3 mb-4 text-left text-xs text-gray-300">
                  <p className="font-bold text-yellow-400 mb-1">Quick Payment Steps:</p>
                  <ol className="list-decimal list-inside space-y-0.5 text-gray-300">
                    <li>Scan the QR code above using your UPI app.</li>
                    <li>Ensure the amount is exactly ₹{paymentDetails.paymentAmount}.</li>
                    <li>Complete the payment inside your UPI app.</li>
                    <li>Your coins will be credited once the admin verifies your payment.</li>
                  </ol>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setPaymentState("INPUT");
                    setAmount("");
                    setUtr("");
                    setScreenshotUrl("");
                    setPaymentDetails(null);
                    try {
                      window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
                    } catch { }
                    window.dispatchEvent(new Event("wallet-updated"));
                  }}
                  disabled={loading}
                  className="w-full bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-400 hover:to-emerald-500 text-white font-bold py-3.5 rounded-xl transition-all disabled:opacity-50 text-base sm:text-lg tracking-wider shadow-lg shadow-green-500/20 active:scale-98"
                >
                  Done / Back to Wallet
                </button>

                <div className="text-gray-500 text-xs mt-4 flex justify-between items-center">
                  <span>Auto-cancels if not verified or rejected by admin within 15 mins</span>
                  <button onClick={handleCancelRequest} disabled={loading} className="text-red-400/80 hover:text-red-300 underline disabled:opacity-50">Cancel Request</button>
                </div>
              </motion.div>
            )}

            {/* Case B: Above ₹2,000 — Admin UPI ID Only + Screenshot Upload + UTR Verification (NO QR Code) */}
            {activeTab === "DEPOSIT" && paymentState === "UPI_MANUAL" && paymentDetails && (
              <motion.div
                key="upi-manual"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="text-left py-2 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-amber-300 bg-amber-950/50 border border-amber-700/60 px-3 py-1 rounded-full uppercase tracking-wider flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
                    Direct UPI ID Verification
                  </span>
                  <span className="text-xs text-gray-400 font-mono">
                    Expires: <strong className="text-yellow-400">{Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}</strong>
                  </span>
                </div>

                {/* Amount & Admin UPI ID Box */}
                <div className="rounded-xl bg-[#0e0e17] border border-purple-500/40 p-4 sm:p-5 space-y-3 shadow-lg">
                  <p className="text-sm sm:text-base font-bold text-white">
                    Pay <span className="text-neon-cyan font-mono text-lg sm:text-xl">₹{Number(paymentDetails.paymentAmount).toLocaleString("en-IN")}</span> to the following UPI ID:
                  </p>

                  <div className="flex items-center justify-between gap-2.5 bg-[#09090e] border border-gray-700 rounded-xl px-3.5 py-3">
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-wider text-gray-500 font-bold">
                        Official Admin UPI ID ({paymentDetails.payeeName || "KGF LUDO"})
                      </p>
                      <p className="text-sm sm:text-base font-mono font-extrabold text-neon-cyan truncate select-all mt-0.5">
                        {paymentDetails.upiId}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyUpiId(paymentDetails.upiId)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl bg-purple-600/25 hover:bg-purple-600/40 text-white text-xs font-bold border border-purple-500/40 transition-colors shrink-0"
                    >
                      {copiedUpiId ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                      <span>{copiedUpiId ? "Copied" : "Copy UPI ID"}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400 pt-1 border-t border-gray-800">
                    <span>Deposit Amount (Locked): <strong className="text-white">₹{Number(paymentDetails.paymentAmount).toLocaleString("en-IN")} (🪙 {paymentDetails.requestedCoins})</strong></span>
                    <span className="text-[11px] text-amber-300 font-semibold">Manual Verification Required</span>
                  </div>
                </div>

                {/* Instructions */}
                <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl p-3 text-xs text-gray-300 leading-relaxed">
                  <p className="font-bold text-blue-300 mb-1">Instructions for deposits above ₹2,000:</p>
                  <ol className="list-decimal list-inside space-y-0.5">
                    <li>Copy the UPI ID above and pay exactly <strong>₹{Number(paymentDetails.paymentAmount).toLocaleString("en-IN")}</strong> via your UPI app.</li>
                    <li>Take a clear screenshot of the completed payment confirmation.</li>
                    <li>Upload the payment screenshot and enter the exact UTR / Transaction Reference Number below.</li>
                  </ol>
                </div>

                {/* Screenshot Upload Field */}
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-gray-200">
                    Upload Payment Screenshot <span className="text-red-400">*</span>
                  </label>

                  {screenshotUrl ? (
                    <div className="rounded-xl bg-[#0e0e17] border border-emerald-500/40 p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={screenshotUrl}
                          alt="Uploaded payment screenshot"
                          className="w-16 h-16 object-cover rounded-lg border border-gray-700 bg-black shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-emerald-400 flex items-center gap-1">
                            <CheckCircle size={14} /> Screenshot Uploaded
                          </p>
                          <a
                            href={screenshotUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-blue-400 hover:underline truncate block mt-0.5"
                          >
                            Preview Full Screenshot
                          </a>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setScreenshotUrl("")}
                        disabled={loading || uploadingScreenshot}
                        className="px-3 py-2 text-xs font-bold text-red-400 hover:text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg shrink-0"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <label className="w-full bg-[#0d0d14] hover:bg-[#13131f] border-2 border-dashed border-gray-700 hover:border-purple-500/60 rounded-xl p-5 flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors text-center">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleScreenshotFileChange}
                        disabled={uploadingScreenshot || loading}
                        className="sr-only"
                      />
                      <UploadCloud size={26} className={uploadingScreenshot ? "text-purple-400 animate-bounce" : "text-purple-400"} />
                      <span className="text-sm font-bold text-white flex items-center gap-1.5">
                        <ImageIcon size={15} className="text-purple-400" />
                        {uploadingScreenshot ? "Uploading Screenshot..." : "Tap to Upload Payment Screenshot"}
                      </span>
                      <span className="text-[11px] text-gray-500">PNG, JPG, or WebP up to 10MB</span>
                    </label>
                  )}
                </div>

                {/* UTR / Transaction Reference Number Field */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="manual-upi-utr" className="block text-sm font-bold text-gray-200">
                      UTR / Transaction Reference Number <span className="text-red-400">*</span>
                    </label>
                    <span
                      className={`text-[11px] font-mono font-bold ${
                        utr.length === 12 ? "text-emerald-400" : "text-gray-400"
                      }`}
                    >
                      {utr.length}/12 digits
                    </span>
                  </div>
                  <input
                    id="manual-upi-utr"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{12}"
                    value={utr}
                    onChange={(e) => setUtr(sanitizeUtrDigitsInput(e.target.value))}
                    placeholder="Enter 12-digit numeric UTR (e.g. 412345678901)"
                    maxLength={12}
                    disabled={loading}
                    className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl px-4 py-3.5 text-base font-mono tracking-wider text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 transition-colors"
                  />
                  <p className="text-[11px] text-gray-500">
                    Enter strictly the 12-digit numeric UTR from your UPI app. Duplicate UTRs are rejected automatically.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleSubmitProof}
                  disabled={loading || uploadingScreenshot || !screenshotUrl || !isValidUtr(normalizeUtr(utr))}
                  className="w-full bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-400 hover:to-emerald-500 text-white font-bold py-3.5 min-h-[48px] rounded-xl transition-all disabled:opacity-50 text-base sm:text-lg tracking-wider shadow-lg shadow-green-500/20 active:scale-[0.99]"
                >
                  {loading ? "Submitting Deposit Request..." : "Submit Deposit Request"}
                </button>

                <div className="text-gray-500 text-xs pt-1 flex justify-between items-center">
                  <span>Auto-cancels if not submitted in 15 mins</span>
                  <button onClick={handleCancelRequest} disabled={loading} className="text-red-400/80 hover:text-red-300 underline disabled:opacity-50">Cancel Request</button>
                </div>
              </motion.div>
            )}

            {activeTab === "DEPOSIT" && paymentState === "SUBMITTED" && (
              <motion.div
                key="submitted"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="text-center py-10"
              >
                <CheckCircle size={64} className="text-green-500 mx-auto mb-4" />
                <h3 className="text-xl sm:text-2xl font-bold mb-2 text-white">Deposit Request Submitted —</h3>
                <h3 className="text-lg sm:text-xl font-bold mb-4 text-yellow-400">Pending Admin Verification</h3>
                {paymentDetails?.expiresAt && (
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-yellow-500/10 border border-yellow-500/40 text-xs font-mono text-yellow-300 mb-4">
                    <Clock size={14} />
                    <span>
                      Auto-cancels in {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')} if not verified/rejected
                    </span>
                  </div>
                )}
                <p className="text-gray-400 mb-8 max-w-md mx-auto text-sm">
                  Your deposit request for <strong className="text-white">₹{Number(paymentDetails?.requestedCoins || paymentDetails?.paymentAmount || amount || 0).toLocaleString("en-IN")}</strong> is awaiting admin verification. Coins will only be credited after the admin verifies your transaction within 15 minutes.
                </p>
                <button
                  onClick={() => {
                    setPaymentState("INPUT");
                    setAmount("");
                    setUtr("");
                    setScreenshotUrl("");
                    setPaymentDetails(null);
                    try {
                      window.sessionStorage.removeItem(ACTIVE_DEPOSIT_STORAGE_KEY);
                    } catch { }
                  }}
                  className="px-6 py-2.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-white font-medium transition"
                >
                  Back to Wallet
                </button>
              </motion.div>
            )}

            {activeTab === "WITHDRAW" && pendingWithdrawals.length > 0 && (
              <motion.div
                key="withdraw-pending"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="text-center py-10"
              >
                <Clock size={64} className="text-yellow-400 mx-auto mb-4" />
                <h3 className="text-2xl font-bold mb-3 text-white">Withdrawal Pending</h3>
                <div className="inline-block max-w-full bg-[#0d0d14] border border-gray-700 rounded-xl px-4 sm:px-6 py-3 mb-6">
                  <span className="text-lg sm:text-xl font-bold text-white">₹{pendingWithdrawals[0].amount}</span>
                  <span className="text-gray-400 text-xs sm:text-sm mx-2">to</span>
                  <span className="text-pink-400 font-mono font-bold text-sm sm:text-lg break-all">{pendingWithdrawals[0].upiId}</span>
                </div>
                <p className="text-gray-300 mb-8 max-w-md mx-auto">Your withdrawal request is currently being processed by our team.</p>

                <button
                  onClick={() => handleCancelWithdrawal(pendingWithdrawals[0].id)}
                  disabled={loading}
                  className="px-6 py-2.5 bg-gray-800 hover:bg-gray-700 rounded-lg text-white font-medium transition disabled:opacity-50 border border-gray-700"
                >
                  {loading ? "Cancelling..." : "Cancel Request"}
                </button>
              </motion.div>
            )}

            {activeTab === "WITHDRAW" && pendingWithdrawals.length === 0 && (
              <motion.div
                key="withdraw-input"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <h3 className="text-xl font-bold mb-4 flex items-center gap-2 text-white">
                  <ArrowDownToLine size={20} className="text-pink-400" /> Withdraw Winnings
                </h3>

                {Number(profile?.balance || 0) < 0 && (
                  <div className="mb-5 rounded-xl bg-rose-950/40 border border-rose-500/50 p-3.5 text-xs text-rose-200">
                    <p className="font-bold text-rose-300">
                      Withdrawals Blocked — Outstanding Penalty Debt: 🪙 {Math.abs(Number(profile?.balance || 0))}
                    </p>
                    <p className="mt-1 text-rose-100/80">
                      Your next deposit, match refund, or winning payout will first clear this negative balance before withdrawals are enabled.
                    </p>
                  </div>
                )}

                <div className="mb-6">
                  <label className="block text-sm text-gray-300 font-medium mb-2">Withdraw Amount (₹)</label>
                  <input
                    type="number"
                    min="500"
                    value={amount}
                    onKeyDown={(e) => {
                      if (e.key === '-' || e.key === '+' || e.key === 'e' || e.key === 'E') {
                        e.preventDefault();
                      }
                    }}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (val < 0) return;
                      setAmount(val || "");
                    }}
                    placeholder="e.g. 500"
                    className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-4 text-2xl font-bold text-white placeholder-gray-600 focus:outline-none focus:border-pink-500 transition-colors"
                  />
                  <p className="text-xs text-gray-400 mt-2 font-medium">Minimum withdraw: ₹500</p>
                </div>

                <div className="mb-8">
                  <label className="block text-sm text-gray-300 font-medium mb-2">Withdraw Method</label>
                  <div className="flex gap-2 mb-4">
                    <button
                      onClick={() => { setWithdrawMethod("UPI"); setWithdrawDetails(""); setConfirmWithdrawDetails(""); }}
                      className={`flex-1 py-2.5 min-h-[44px] rounded-lg border text-xs sm:text-sm font-semibold transition-all ${withdrawMethod === 'UPI'
                        ? 'border-pink-500 bg-pink-600/25 text-white shadow-sm'
                        : 'border-gray-800 bg-[#0d0d14] text-gray-400 hover:text-white hover:border-gray-700'
                        }`}
                    >
                      UPI
                    </button>
                    <button
                      onClick={() => { setWithdrawMethod("PHONE"); setWithdrawDetails(""); setConfirmWithdrawDetails(""); }}
                      className={`flex-1 py-2.5 min-h-[44px] rounded-lg border text-xs sm:text-sm font-semibold transition-all ${withdrawMethod === 'PHONE'
                        ? 'border-pink-500 bg-pink-600/25 text-white shadow-sm'
                        : 'border-gray-800 bg-[#0d0d14] text-gray-400 hover:text-white hover:border-gray-700'
                        }`}
                    >
                      Phone
                    </button>
                    <button
                      onClick={() => { setWithdrawMethod("QR"); setWithdrawDetails(""); setConfirmWithdrawDetails(""); }}
                      className={`flex-1 py-2.5 min-h-[44px] rounded-lg border text-xs sm:text-sm font-semibold transition-all ${withdrawMethod === 'QR'
                        ? 'border-pink-500 bg-pink-600/25 text-white shadow-sm'
                        : 'border-gray-800 bg-[#0d0d14] text-gray-400 hover:text-white hover:border-gray-700'
                        }`}
                    >
                      QR Code
                    </button>
                  </div>

                  {withdrawMethod === "UPI" && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs text-gray-300 mb-1.5 font-medium">UPI ID</label>
                        <input
                          type="text"
                          value={withdrawDetails}
                          onChange={(e) => setWithdrawDetails(e.target.value)}
                          placeholder="yourname@upi"
                          className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-3.5 text-base text-white placeholder-gray-500 focus:outline-none focus:border-pink-500 transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-300 mb-1.5 font-medium">Confirm UPI ID</label>
                        <input
                          type="text"
                          value={confirmWithdrawDetails}
                          onChange={(e) => setConfirmWithdrawDetails(e.target.value)}
                          placeholder="Confirm yourname@upi"
                          className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-3.5 text-base text-white placeholder-gray-500 focus:outline-none focus:border-pink-500 transition-colors"
                        />
                      </div>
                    </div>
                  )}
                  {withdrawMethod === "PHONE" && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs text-gray-300 mb-1.5 font-medium">Phone Number</label>
                        <input
                          type="tel"
                          inputMode="numeric"
                          pattern="[0-9]{10}"
                          maxLength={10}
                          autoComplete="tel-national"
                          value={withdrawDetails}
                          onChange={(e) => setWithdrawDetails(sanitizePhoneInput(e.target.value))}
                          placeholder="Enter 10-digit Phone Number (e.g., 9876543210)"
                          className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-3.5 text-base text-white placeholder-gray-500 focus:outline-none focus:border-pink-500 transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-300 mb-1.5 font-medium">Confirm Phone Number</label>
                        <input
                          type="tel"
                          inputMode="numeric"
                          pattern="[0-9]{10}"
                          maxLength={10}
                          autoComplete="tel-national"
                          value={confirmWithdrawDetails}
                          onChange={(e) => setConfirmWithdrawDetails(sanitizePhoneInput(e.target.value))}
                          placeholder="Confirm 10-digit Phone Number"
                          className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-3.5 text-base text-white placeholder-gray-500 focus:outline-none focus:border-pink-500 transition-colors"
                        />
                      </div>
                    </div>
                  )}
                  {withdrawMethod === "QR" && (
                    <div className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-4 flex flex-col items-center justify-center min-h-[140px] transition-all">
                      {withdrawDetails ? (
                        <div className="text-center">
                          <img src={withdrawDetails} alt="QR Code" className="w-24 h-24 object-contain mx-auto mb-3 border border-gray-700 rounded-lg p-1 bg-white" />
                          <button onClick={() => setWithdrawDetails("")} className="text-red-400 text-sm hover:text-red-300 transition-colors font-medium">Remove QR</button>
                        </div>
                      ) : (
                        <CldUploadWidget
                          uploadPreset={process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "ludox_uploads"}
                          onSuccess={(result: any) => {
                            setWithdrawDetails(result.info.secure_url);
                          }}
                        >
                          {({ open }) => (
                            <button onClick={(e) => { e.preventDefault(); open(); }} className="flex items-center gap-2 text-white bg-pink-600/20 border border-pink-500/40 rounded-lg px-6 py-3 hover:bg-pink-600/30 transition-colors font-semibold">
                              <UploadCloud size={20} className="text-pink-400" /> Upload QR Screenshot
                            </button>
                          )}
                        </CldUploadWidget>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex gap-4">
                  <motion.button
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={handleWithdraw}
                    disabled={loading || !amount || amount < 500 || Number(profile?.balance || 0) <= 0}
                    className="flex-1 bg-gradient-to-r from-pink-600 to-rose-600 text-white font-bold py-4 rounded-xl hover:from-pink-500 hover:to-rose-500 transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-lg shadow-lg shadow-pink-600/20"
                  >
                    Withdraw <ArrowDownToLine size={20} />
                  </motion.button>

                  <motion.button
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      setAmount("");
                      setWithdrawDetails("");
                      setConfirmWithdrawDetails("");
                      setActiveTab("DEPOSIT");
                    }}
                    disabled={loading}
                    className="px-8 bg-[#1a1a26] border border-gray-700 hover:bg-gray-800 text-gray-200 hover:text-white font-semibold py-4 rounded-xl transition-colors disabled:opacity-50 flex items-center justify-center text-lg"
                  >
                    Cancel
                  </motion.button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>

      {/* Real-Time Transaction History */}
      <TransactionHistory onDepositClick={() => { setActiveTab("DEPOSIT"); setAmount(""); }} />
    </div>
  );
}

export default function Wallet() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0a0a0f] flex items-center justify-center text-neon-purple">Loading...</div>}>
      <WalletContent />
    </Suspense>
  );
}
