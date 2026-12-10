"use client";

import { useState, useEffect } from "react";
import { Gift, Users, Tag, Plus, Search, CheckCircle, Trash2, ToggleLeft, ToggleRight, RefreshCw, AlertCircle } from "lucide-react";
import toast from "react-hot-toast";

interface PromoCodeItem {
  id: string;
  code: string;
  rewardAmount: number;
  usageLimit: number;
  usedCount: number;
  active: boolean;
  createdAt: number;
}

interface TopReferrer {
  id: string;
  name: string;
  phone?: string;
  totalReferred: number;
  totalEarned: number;
}

export default function AdminPromotionsPage() {
  const [promoCode, setPromoCode] = useState("");
  const [rewardAmount, setRewardAmount] = useState("");
  const [usageLimit, setUsageLimit] = useState("500");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [promoList, setPromoList] = useState<PromoCodeItem[]>([]);
  const [topReferrers, setTopReferrers] = useState<TopReferrer[]>([]);
  const [loading, setLoading] = useState(true);

  // Subscribe to promoCodes and users in real time
  useEffect(() => {
    let unsubscribePromos: () => void = () => { };

    import("@/lib/firebase/config").then(({ db }) => {
      import("firebase/firestore").then(({ collection, onSnapshot, query, orderBy, getDocs }) => {
        if (!db) return;

        // 1. Subscribe to promo codes
        const qPromos = query(collection(db, "promoCodes"), orderBy("createdAt", "desc"));
        unsubscribePromos = onSnapshot(
          qPromos,
          (snapshot) => {
            const list: PromoCodeItem[] = [];
            snapshot.forEach((doc) => {
              const d = doc.data();
              list.push({
                id: doc.id,
                code: d.code || doc.id,
                rewardAmount: Number(d.rewardAmount || 0),
                usageLimit: Number(d.usageLimit || 100),
                usedCount: Number(d.usedCount || 0),
                active: d.active !== false,
                createdAt: d.createdAt || Date.now()
              });
            });
            setPromoList(list);
            setLoading(false);
          },
          (err) => {
            console.warn("Promo codes listener warning:", err);
            setLoading(false);
          }
        );

        // 2. Fetch users to compute top referrers
        getDocs(collection(db, "users"))
          .then((usersSnap) => {
            const refCounts: Record<string, number> = {};
            const userNames: Record<string, { name: string; phone?: string }> = {};

            usersSnap.forEach((doc) => {
              const d = doc.data();
              userNames[doc.id] = {
                name: d.displayName || d.fullName || "Player",
                phone: d.phone || d.phoneNumber
              };

              // Check if user was referred by someone
              if (d.referredBy) {
                refCounts[d.referredBy] = (refCounts[d.referredBy] || 0) + 1;
              }
              // Also check direct referralCount field if stored on user
              if (d.referralCount && d.referralCount > 0) {
                refCounts[doc.id] = Math.max(refCounts[doc.id] || 0, d.referralCount);
              }
            });

            const ranked: TopReferrer[] = Object.entries(refCounts)
              .map(([uid, count]) => ({
                id: uid,
                name: userNames[uid]?.name || `User (${uid.slice(0, 6)})`,
                phone: userNames[uid]?.phone,
                totalReferred: count,
                totalEarned: count * 50 // Standard ₹50/🪙50 referral bonus
              }))
              .sort((a, b) => b.totalReferred - a.totalReferred)
              .slice(0, 10);

            setTopReferrers(ranked);
          })
          .catch((err) => console.warn("Referrers fetch warning:", err));
      });
    });

    return () => unsubscribePromos();
  }, []);

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const codeClean = promoCode.trim().toUpperCase();
    const coins = Number(rewardAmount);
    const limit = Number(usageLimit) || 100;

    if (!codeClean) {
      toast.error("Please enter a valid promo code");
      return;
    }
    if (!coins || coins <= 0) {
      toast.error("Please enter a valid coin bonus");
      return;
    }

    setIsSubmitting(true);
    const loadingToast = toast.loading(`Creating promo code ${codeClean}...`);

    try {
      const { db } = await import("@/lib/firebase/config");
      const { doc, setDoc } = await import("firebase/firestore");
      if (!db) throw new Error("Database not connected");

      await setDoc(doc(db, "promoCodes", codeClean), {
        code: codeClean,
        rewardAmount: coins,
        usageLimit: limit,
        usedCount: 0,
        active: true,
        createdAt: Date.now()
      });

      toast.success(`Promo code ${codeClean} created for 🪙${coins}!`, { id: loadingToast });
      setPromoCode("");
      setRewardAmount("");
    } catch (err: any) {
      toast.error(err.message || "Failed to create promo code", { id: loadingToast });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (item: PromoCodeItem) => {
    try {
      const { db } = await import("@/lib/firebase/config");
      const { doc, updateDoc } = await import("firebase/firestore");
      if (!db) return;

      await updateDoc(doc(db, "promoCodes", item.id), {
        active: !item.active
      });

      toast.success(`${item.code} is now ${!item.active ? "Active" : "Inactive"}`);
    } catch (err: any) {
      toast.error("Failed to update promo status");
    }
  };

  const handleDeletePromo = async (id: string) => {
    if (!confirm(`Delete promo code ${id}?`)) return;
    try {
      const { db } = await import("@/lib/firebase/config");
      const { doc, deleteDoc } = await import("firebase/firestore");
      if (!db) return;

      await deleteDoc(doc(db, "promoCodes", id));
      toast.success(`Promo code ${id} removed`);
    } catch (err: any) {
      toast.error("Failed to delete promo code");
    }
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 animate-in fade-in duration-500 max-w-7xl mx-auto">
      <header className="mb-6 sm:mb-8">
        <h2 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5 sm:gap-3">
          <Gift className="text-neon-purple shrink-0" size={28} />
          <span>Promotions &amp; Marketing</span>
        </h2>
        <p className="text-sm sm:text-base text-gray-400 mt-1">Manage real promo codes, coin rewards, and monitor affiliate referral leaders.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8">
        {/* Promo Codes Creator & List */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-4 sm:p-6 shadow-2xl space-y-6">
          <h3 className="text-lg sm:text-xl font-bold text-white border-b border-gray-800 pb-4 flex items-center gap-2">
            <Tag className="text-neon-pink" size={20} /> Generate Live Promo Code
          </h3>

          <form onSubmit={handleCreatePromo} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-gray-400 uppercase">Promo Code</label>
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="e.g. FESTIVE100"
                  required
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-purple font-mono font-bold mt-1 text-sm uppercase"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-400 uppercase">Bonus Coins 🪙</label>
                <input
                  type="number"
                  value={rewardAmount}
                  onChange={(e) => setRewardAmount(e.target.value)}
                  placeholder="100"
                  required
                  min="1"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-purple font-mono font-bold mt-1 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold text-gray-400 uppercase">Usage Limit (Max Claims)</label>
              <input
                type="number"
                value={usageLimit}
                onChange={(e) => setUsageLimit(e.target.value)}
                placeholder="500"
                min="1"
                className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-neon-purple font-mono mt-1 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 bg-neon-purple hover:bg-neon-pink text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2 mt-4 text-sm disabled:opacity-50 shadow-lg shadow-neon-purple/20"
            >
              <Plus size={18} /> Save & Activate Promo Code
            </button>
          </form>

          {/* Active Promo Codes List */}
          <div className="pt-4 border-t border-gray-800">
            <h4 className="text-sm font-bold text-gray-300 mb-3 flex items-center justify-between">
              <span>Active Database Promo Codes</span>
              <span className="text-xs text-neon-purple font-mono">({promoList.length})</span>
            </h4>

            {loading ? (
              <div className="flex items-center justify-center p-8 text-gray-500">
                <RefreshCw size={20} className="animate-spin mr-2" /> Loading promos...
              </div>
            ) : promoList.length === 0 ? (
              <div className="bg-[#0a0a0f] p-6 rounded-lg border border-gray-800 text-center">
                <p className="text-gray-500 text-sm">No promo codes in database yet. Create one above!</p>
              </div>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                {promoList.map((item) => (
                  <div
                    key={item.id}
                    className="bg-[#0a0a0f] p-3.5 rounded-lg border border-gray-800 flex justify-between items-center hover:border-gray-700 transition-colors"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-mono font-bold text-neon-pink text-sm">{item.code}</p>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-bold ${item.active ? "bg-green-500/10 text-green-400" : "bg-gray-800 text-gray-500"
                            }`}
                        >
                          {item.active ? "Active" : "Disabled"}
                        </span>
                      </div>
                      <p className="text-xs text-gray-400 mt-1">
                        Reward: <span className="font-bold text-white">🪙{item.rewardAmount}</span> | Claims:{" "}
                        <span className="font-mono text-gray-300">
                          {item.usedCount} / {item.usageLimit}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleToggleActive(item)}
                        className="p-1.5 text-gray-400 hover:text-white transition-colors"
                        title={item.active ? "Deactivate" : "Activate"}
                      >
                        {item.active ? (
                          <ToggleRight size={22} className="text-green-400" />
                        ) : (
                          <ToggleLeft size={22} className="text-gray-600" />
                        )}
                      </button>
                      <button
                        onClick={() => handleDeletePromo(item.id)}
                        className="p-1.5 text-gray-500 hover:text-red-400 transition-colors"
                        title="Delete Promo"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Top Referrers */}
        <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center mb-6 border-b border-gray-800 pb-4">
              <h3 className="text-xl font-bold text-white flex items-center gap-2">
                <Users className="text-blue-400" size={20} /> Live Top Referrers
              </h3>
              <div className="bg-[#0a0a0f] text-gray-400 text-xs px-3 py-1 rounded-full border border-gray-800">
                Calculated from users
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center p-12 text-gray-500">
                <RefreshCw size={24} className="animate-spin mr-2" /> Computing affiliate leaders...
              </div>
            ) : topReferrers.length === 0 ? (
              <div className="p-8 text-center text-gray-500">
                <Users className="mx-auto mb-2 text-gray-600" size={32} />
                <p className="text-sm">No player referrals tracked yet.</p>
                <p className="text-xs text-gray-600 mt-1">When users sign up with a referral code, they will rank here.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {topReferrers.map((user, idx) => (
                  <div
                    key={user.id}
                    className="flex justify-between items-center p-3.5 bg-[#0a0a0f] rounded-lg border border-gray-800/80 hover:border-gray-700 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${idx === 0
                          ? "bg-yellow-500/20 text-yellow-400 border border-yellow-500/30"
                          : idx === 1
                            ? "bg-gray-400/20 text-gray-300 border border-gray-400/30"
                            : idx === 2
                              ? "bg-amber-600/20 text-amber-500 border border-amber-600/30"
                              : "bg-gray-800 text-gray-500"
                          }`}
                      >
                        {idx + 1}
                      </div>
                      <div>
                        <p className="font-bold text-white text-sm">{user.name}</p>
                        <p className="font-mono text-xs text-gray-500">
                          {user.phone || `UID: ${user.id.slice(0, 8)}...`}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-neon-purple text-sm">{user.totalReferred} Invites</p>
                      <p className="text-xs text-green-400 font-mono">🪙 {user.totalEarned.toLocaleString()}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-gray-800 text-xs text-gray-500 flex items-center gap-2">
            <CheckCircle size={14} className="text-green-400" />
            <span>Referrals automatically credit affiliate bonuses upon sign-up and match completion.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
