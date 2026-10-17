"use client";

import { useAuth } from "@/providers/AuthProvider";
import { useState, useEffect, Suspense } from "react";
import { Wallet as WalletIcon, QrCode, History, IndianRupee, ShieldCheck, UploadCloud, CheckCircle, ArrowDownToLine, Plus, Clock } from "lucide-react";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";
import { CldUploadWidget } from 'next-cloudinary';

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
  const [paymentState, setPaymentState] = useState<"INPUT" | "QR" | "SUBMITTED">("INPUT");
  const [paymentDetails, setPaymentDetails] = useState<any>(null);
  const [utr, setUtr] = useState("");
  const [screenshotUrl, setScreenshotUrl] = useState("");
  const [timeLeft, setTimeLeft] = useState<number>(0);

  const quickAmounts = [100, 500, 1000, 2000, 5000];

  const [pendingWithdrawals, setPendingWithdrawals] = useState<any[]>([]);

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

  useEffect(() => {
    if (paymentState === "QR" && paymentDetails?.expiresAt) {
      const interval = setInterval(() => {
        const remaining = Math.max(0, Math.floor((paymentDetails.expiresAt - Date.now()) / 1000));
        setTimeLeft(remaining);
        if (remaining <= 0) {
          clearInterval(interval);
          setPaymentState("INPUT");
          toast.error("Payment request expired");
        }
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [paymentState, paymentDetails]);

  const handleWithdraw = async () => {
    if (!amount || amount < 500) return toast.error("Minimum withdraw amount is ₹500");
    if (amount > (profile?.balance || 0)) return toast.error("Insufficient balance");
    if (!withdrawDetails) return toast.error("Please enter withdrawal details");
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
    if (!amount || amount < 10) return toast.error("Minimum amount is ₹10");
    setLoading(true);
    
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/payments/create', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}` 
        },
        body: JSON.stringify({ amount })
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create payment');
      
      setPaymentDetails(data);
      setPaymentState("QR");
      toast.success("Payment request created! Please pay the EXACT amount.");
    } catch (error: any) {
      toast.error(error.message || "Failed to create payment");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitProof = async () => {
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
          utr,
          screenshotUrl
        })
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit proof');
      
      setPaymentState("SUBMITTED");
      toast.success("Payment proof submitted for admin verification");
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
      toast.success("Payment request cancelled");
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
      const { db } = await import("@/lib/firebase/config");
      const { doc, deleteDoc } = await import("firebase/firestore");
      await deleteDoc(doc(db, "withdrawRequests", requestId));
      toast.success("Withdrawal request cancelled.");
    } catch (error: any) {
      toast.error(error.message || "Failed to cancel withdrawal request.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center gap-3 mb-6">
        <WalletIcon className="text-neon-purple" size={32} />
        <h2 className="text-3xl font-bold">My Wallet</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        
        {/* Balance Card */}
        <motion.div 
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          className="md:col-span-1"
        >
          <div className="relative w-full aspect-[1.586/1] rounded-2xl overflow-hidden p-6 text-white shadow-[0_10px_30px_rgba(157,78,221,0.3)]">
            <div className="absolute inset-0 bg-gradient-to-br from-neon-purple via-gray-900 to-[#14141e] z-0"></div>
            
            {/* Background pattern */}
            <div className="absolute inset-0 opacity-20 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] z-0 mix-blend-overlay"></div>
            
            {/* Glossy overlay */}
            <div className="absolute inset-0 bg-gradient-to-br from-white/20 to-transparent z-0 rounded-2xl pointer-events-none"></div>

            <div className="relative z-10 h-full flex flex-col justify-between">
              <div className="flex justify-between items-start">
                <span className="font-bold tracking-widest text-lg opacity-80">LUDOX CARD</span>
                <ShieldCheck className="text-white/80" />
              </div>
              
              <div>
                <p className="text-white/60 text-xs tracking-wider mb-1 uppercase">Available Balance</p>
                <div className="flex items-end gap-2">
                  <span className="text-4xl font-black tracking-tight drop-shadow-lg">🪙 {profile?.balance || 0}</span>
                </div>
              </div>

              <div className="flex justify-between items-end border-t border-white/20 pt-4 mt-2">
                <div>
                  <p className="text-[10px] text-white/50 uppercase tracking-widest">Locked</p>
                  <p className="text-sm font-bold opacity-90 tracking-widest">🪙 {profile?.lockedBalance || 0}</p>
                </div>
                <div className="text-[10px] text-white/50 uppercase tracking-widest">
                  MEMBER
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        <motion.div 
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          className="glass-card p-6 md:col-span-2 border border-gray-800 shadow-xl bg-[#14141e]"
        >
          {/* Tabs */}
          <div className="flex gap-4 mb-6 border-b border-gray-800 pb-4">
            <button 
              onClick={() => { setActiveTab("DEPOSIT"); setAmount(""); }}
              className={`flex items-center gap-2 font-bold px-5 py-2.5 rounded-xl transition-all ${
                activeTab === 'DEPOSIT' 
                  ? 'bg-purple-600/25 text-white border border-purple-500/50 shadow-sm' 
                  : 'text-gray-400 hover:text-white border border-transparent'
              }`}
            >
              <Plus size={18} className={activeTab === 'DEPOSIT' ? 'text-purple-400' : ''} /> Deposit
            </button>
            <button 
              onClick={() => { setActiveTab("WITHDRAW"); setAmount(""); }}
              className={`flex items-center gap-2 font-bold px-5 py-2.5 rounded-xl transition-all ${
                activeTab === 'WITHDRAW' 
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
                  min="10"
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
                  className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-4 text-2xl font-bold text-white placeholder-gray-600 focus:outline-none focus:border-purple-500 transition-colors"
                />
                <p className="text-xs text-gray-400 mt-2 font-medium">1 Rupee = 1 Coin</p>
              </div>

              <div className="flex flex-wrap gap-3 mb-8">
                {quickAmounts.map((q) => (
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    key={q}
                    onClick={() => setAmount(q)}
                    className="px-4 py-2 rounded-full border border-gray-700 hover:border-purple-500 hover:bg-purple-500/10 transition-all text-sm font-medium text-gray-200 hover:text-white"
                  >
                    + ₹{q}
                  </motion.button>
                ))}
              </div>

              <motion.button
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                onClick={handleAddCoins}
                disabled={loading || !amount}
                className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-bold py-4 rounded-xl hover:from-purple-500 hover:to-indigo-500 transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-lg shadow-lg shadow-purple-600/20"
              >
                {loading ? "Processing..." : "Generate QR"} <QrCode size={20} />
              </motion.button>
            </motion.div>
          )}

          {activeTab === "DEPOSIT" && paymentState === "QR" && paymentDetails && (
            <motion.div 
              key="qr"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="text-center py-2"
            >
              <h3 className="text-xl font-bold mb-2 text-neon-purple">Manual Payment Verification</h3>
              <div className="bg-red-500/10 border border-red-500/50 rounded-lg p-3 mb-4 text-left">
                <p className="text-red-400 font-bold text-sm">⚠️ CRITICAL INSTRUCTION:</p>
                <p className="text-gray-300 text-xs mt-1">You MUST pay exactly <span className="font-mono text-white text-base">₹{paymentDetails.paymentAmount}</span>. Do not round up or down, otherwise the system will not verify your payment.</p>
              </div>
              
              <div className="w-48 h-48 bg-white mx-auto rounded-xl flex items-center justify-center mb-4 p-2">
                <img 
                  src={paymentDetails.qrImageUrl}
                  alt="UPI QR Code"
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="bg-gray-800/50 rounded-lg p-4 mb-4 text-left w-full mx-auto">
                <p className="text-sm text-gray-400 flex justify-between">Coins Requested: <span className="text-white font-bold">🪙 {amount}</span></p>
                <p className="text-sm text-gray-400 flex justify-between mt-2 border-b border-gray-700 pb-2">EXACT Amount to Pay: <span className="font-bold font-mono text-lg text-neon-purple">₹{paymentDetails.paymentAmount}</span></p>
                <p className="text-sm text-gray-400 flex justify-between mt-2">Order ID: <span className="text-white font-mono text-xs mt-1">{paymentDetails.orderId}</span></p>
                <p className="text-sm text-gray-400 flex justify-between mt-2">Payment URL Version: <span className="text-white font-mono text-xs mt-1">{paymentDetails.qrConfigVersion || 1}</span></p>
              </div>


              <div className="bg-yellow-500/10 border border-yellow-500/50 rounded-lg p-3 mb-4 text-left text-xs text-gray-300">
                Payment instructions:<br/>
                1. Scan the QR.<br/>
                2. Pay exactly ₹{paymentDetails.paymentAmount}.<br/>
                3. Complete the payment.<br/>
                4. After payment is completed, tap "I HAVE PAID".
              </div>

              <button
                onClick={handleSubmitProof}
                disabled={loading}
                className="w-full bg-green-500 hover:bg-green-600 text-white font-bold py-3 rounded-lg transition-colors disabled:opacity-50 text-lg tracking-wider"
              >
                {loading ? "Submitting..." : "I HAVE PAID"}
              </button>

              <div className="text-gray-500 text-xs mt-4 flex justify-between items-center">
                <span>Expires in: {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}</span>
                <button onClick={handleCancelRequest} disabled={loading} className="hover:text-white underline disabled:opacity-50">Cancel Request</button>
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
              <h3 className="text-2xl font-bold mb-2 text-white">Payment Status:</h3>
              <h3 className="text-xl font-bold mb-8 text-yellow-500">Awaiting Admin Verification</h3>
              <p className="text-gray-400 mb-8">Payment submitted for verification. Coins will be credited to your wallet once the admin verifies the transaction.</p>
              <button
                onClick={() => {
                  setPaymentState("INPUT");
                  setAmount("");
                  setUtr("");
                  setScreenshotUrl("");
                  setPaymentDetails(null);
                }}
                className="px-6 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-white font-medium transition"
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
              <div className="inline-block bg-[#0d0d14] border border-gray-700 rounded-xl px-6 py-3 mb-6">
                <span className="text-xl font-bold text-white">₹{pendingWithdrawals[0].amount}</span>
                <span className="text-gray-400 text-sm mx-2">to</span>
                <span className="text-pink-400 font-mono font-bold text-lg">{pendingWithdrawals[0].upiId}</span>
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
                      className={`flex-1 py-2.5 rounded-lg border font-semibold transition-all ${
                        withdrawMethod === 'UPI' 
                          ? 'border-pink-500 bg-pink-600/25 text-white shadow-sm' 
                          : 'border-gray-800 bg-[#0d0d14] text-gray-400 hover:text-white hover:border-gray-700'
                      }`}
                    >
                      UPI
                    </button>
                    <button 
                      onClick={() => { setWithdrawMethod("PHONE"); setWithdrawDetails(""); setConfirmWithdrawDetails(""); }} 
                      className={`flex-1 py-2.5 rounded-lg border font-semibold transition-all ${
                        withdrawMethod === 'PHONE' 
                          ? 'border-pink-500 bg-pink-600/25 text-white shadow-sm' 
                          : 'border-gray-800 bg-[#0d0d14] text-gray-400 hover:text-white hover:border-gray-700'
                      }`}
                    >
                      Phone
                    </button>
                    <button 
                      onClick={() => { setWithdrawMethod("QR"); setWithdrawDetails(""); setConfirmWithdrawDetails(""); }} 
                      className={`flex-1 py-2.5 rounded-lg border font-semibold transition-all ${
                        withdrawMethod === 'QR' 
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
                          value={withdrawDetails}
                          onChange={(e) => setWithdrawDetails(e.target.value)}
                          placeholder="Enter Phone Number (e.g., 9876543210)"
                          className="w-full bg-[#0d0d14] border border-gray-700 rounded-xl p-3.5 text-base text-white placeholder-gray-500 focus:outline-none focus:border-pink-500 transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-300 mb-1.5 font-medium">Confirm Phone Number</label>
                        <input
                          type="tel"
                          value={confirmWithdrawDetails}
                          onChange={(e) => setConfirmWithdrawDetails(e.target.value)}
                          placeholder="Confirm Phone Number"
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
                    disabled={loading || !amount || amount < 500}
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

      {/* Transaction History Placeholder */}
      <div className="mt-8">
        <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
          <History className="text-gray-400" size={20} /> Transaction History
        </h3>
        <div className="glass-card p-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-gray-500 border-b border-gray-800">
              <tr>
                <th className="pb-3 font-medium">Transaction ID</th>
                <th className="pb-3 font-medium">Type</th>
                <th className="pb-3 font-medium">Amount</th>
                <th className="pb-3 font-medium text-right">Date</th>
              </tr>
            </thead>
            <tbody className="text-gray-300">
              {/* Add transaction rows here later */}
              <tr>
                <td colSpan={4} className="py-8 text-center text-gray-600">No transactions yet</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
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
