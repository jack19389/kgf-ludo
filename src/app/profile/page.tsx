"use client";

import { useAuth } from "@/providers/AuthProvider";
import { useSettings } from "@/providers/SettingsProvider";
import { User as UserIcon, Calendar, Phone, Mail, Camera, Shield, Copy, Send, ExternalLink, HelpCircle, ScrollText, ChevronRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import toast from "react-hot-toast";
import { useState } from "react";
import ProfilePhotoPickerModal from "@/components/ProfilePhotoPickerModal";
import BrandLogo from "@/components/BrandLogo";

export default function ProfilePage() {
  const { profile, user } = useAuth();
  const { telegramSupportUrl, telegramHandle } = useSettings();
  const isAdmin = profile?.role === 'ADMIN' || profile?.role === 'SUPER_ADMIN';
  
  const [photoPickerOpen, setPhotoPickerOpen] = useState(false);

  const handleUpdate = async (updates: any) => {
    try {
      const token = await user?.getIdToken();
      const res = await fetch('/api/profile/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(updates)
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      toast.success(data.message || "Profile updated!");
      setTimeout(() => window.location.reload(), 1500);
    } catch (e: any) {
      toast.error(e.message || "Failed to update profile");
    }
  };

  const handleConfirmProfilePhoto = async (dataUri: string) => {
    if (!profile?.uid || !user) return;
    toast.loading("Saving photo...", { id: "photo-upload" });
    try {
      const token = await user.getIdToken();
      const uploadRes = await fetch("/api/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          image: dataUri,
          purpose: "profile",
        }),
      });

      const uploadData = await uploadRes.json();
      if (!uploadRes.ok || !uploadData?.url) {
        throw new Error(uploadData?.error || "Failed to upload photo");
      }

      await handleUpdate({ photoURL: uploadData.url });
    } catch (e: any) {
      toast.error(e.message || "Failed to save profile photo");
    } finally {
      toast.dismiss("photo-upload");
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between gap-3 mb-4 sm:mb-6 flex-wrap">
        <div className="flex items-center gap-3">
          <UserIcon className="text-neon-purple shrink-0" size={28} />
          <h2 className="text-2xl sm:text-3xl font-bold">My Profile</h2>
        </div>
        <Link href="/dashboard" className="shrink-0 rounded-xl" title="KGF Ludo">
          <BrandLogo
            sizes="(max-width: 640px) 84px, 112px"
            className="h-10 sm:h-12 w-auto rounded-xl"
          />
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="glass-card p-5 sm:p-8 lg:col-span-8">
        <div className="flex flex-col md:flex-row gap-6 sm:gap-8 items-center md:items-start">
          <div className="flex flex-col items-center gap-3 flex-shrink-0">
            <button
              type="button"
              onClick={() => setPhotoPickerOpen(true)}
              aria-label="Update profile picture from gallery or camera"
              className="w-24 h-24 sm:w-32 sm:h-32 rounded-full bg-gradient-to-tr from-neon-purple to-neon-pink p-1 relative group cursor-pointer"
            >
              <div className="w-full h-full bg-[#14141e] rounded-full flex items-center justify-center text-4xl sm:text-5xl font-bold overflow-hidden relative">
                {profile?.photoURL ? (
                  <Image src={profile.photoURL} alt="Profile" fill className="object-cover" />
                ) : (
                  profile?.displayName?.charAt(0) || "U"
                )}
                <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-full">
                  <Camera size={28} className="text-white" />
                </div>
              </div>
              <span className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-neon-purple text-white border-2 border-[#14141e] flex items-center justify-center shadow-md">
                <Camera size={14} />
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPhotoPickerOpen(true)}
              className="text-xs font-semibold text-gray-300 hover:text-white bg-gray-800/70 hover:bg-gray-700/80 border border-gray-700 px-3 py-1.5 min-h-[36px] rounded-full transition-colors flex items-center gap-1.5"
            >
              <Camera size={13} /> Change Photo
            </button>
          </div>
          
          <div className="flex-1 space-y-4 text-left w-full">
            <div className="flex flex-wrap justify-between items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-gray-400 text-xs sm:text-sm">Display Name</p>
                <p className="text-xl sm:text-2xl font-bold text-white truncate">{profile?.displayName}</p>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-gray-800/30 p-4 rounded-xl border border-gray-800">
                <p className="text-gray-400 text-xs sm:text-sm flex items-center gap-2 mb-1"><Phone size={14}/> Phone Number</p>
                <p className="font-semibold text-sm sm:text-base">{profile?.phoneNumber || "Hidden"}</p>
              </div>
              
              <div className="bg-gray-800/30 p-4 rounded-xl border border-gray-800">
                <p className="text-gray-400 text-sm flex items-center gap-2 mb-1"><Calendar size={14}/> Member Since</p>
                <p className="font-semibold">
                  {profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString() : "N/A"}
                </p>
              </div>

              <div className="bg-gray-800/30 p-4 rounded-xl border border-gray-800 md:col-span-2">
                <p className="text-gray-400 text-xs sm:text-sm flex items-center gap-2 mb-1"><Mail size={14}/> Login Email</p>
                <p className="font-semibold text-sm sm:text-base break-all text-white">
                  {profile?.email || user?.email || "Not linked"}
                </p>
              </div>

              {/* Admin-Only UID Card */}
              {isAdmin && (
                <div className="bg-neon-purple/10 border border-neon-purple/30 p-4 rounded-xl md:col-span-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-neon-purple text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 mb-1">
                        <Shield size={14} /> User UID (Admin Visibility Only)
                      </p>
                      <p className="font-mono text-xs text-gray-300 select-all break-all">{profile?.uid}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (profile?.uid) {
                          navigator.clipboard.writeText(profile.uid);
                          toast.success("UID copied to clipboard!");
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-bold bg-neon-purple/20 text-neon-purple hover:bg-neon-purple hover:text-black rounded-lg transition-colors flex items-center gap-1.5 self-start sm:self-center border border-neon-purple/40"
                    >
                      <Copy size={13} /> Copy UID
                    </button>
                  </div>
                </div>
              )}
            </div>


          </div>
        </div>
      </div>

      {/* Contact Admin Support (Telegram) */}
      <div className="glass-card p-5 sm:p-6 border border-[#229ED9]/40 bg-[#0f1823]/80 shadow-[0_0_20px_rgba(34,158,217,0.12)] lg:col-span-4">
        <div className="flex flex-col sm:flex-row lg:flex-col sm:items-center lg:items-stretch justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#229ED9]/15 border border-[#229ED9]/40 flex items-center justify-center text-[#38bdf8] shrink-0">
              <Send size={20} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-white">Contact Support on Telegram</h3>
              <p className="text-xs sm:text-sm text-gray-300 mt-0.5 leading-relaxed">
                Need help with matches, deposits, or withdrawals? Chat directly with Admin on Telegram ({telegramHandle}).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap lg:flex-col items-center lg:items-stretch gap-2.5 shrink-0">
            <a
              href={telegramSupportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 sm:flex-initial lg:w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#229ED9] hover:bg-[#1d8ec4] text-white text-xs sm:text-sm font-bold shadow-[0_0_16px_rgba(34,158,217,0.3)] transition-colors whitespace-nowrap"
            >
              <Send size={15} /> Chat on Telegram <ExternalLink size={13} />
            </a>
            <Link
              href="/support"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] lg:w-full rounded-xl bg-gray-800/70 hover:bg-gray-700/80 border border-gray-700 text-gray-200 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <HelpCircle size={14} /> Support Desk
            </Link>
            <Link
              href="/rules"
              className="inline-flex items-center justify-between gap-2 px-3.5 py-2.5 min-h-[44px] lg:w-full rounded-xl bg-neon-purple/15 hover:bg-neon-purple/25 border border-neon-purple/40 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-1.5">
                <ScrollText size={14} className="text-neon-cyan" /> 📜 Rules &amp; Guidelines
              </span>
              <ChevronRight size={14} className="text-gray-400" />
            </Link>
          </div>
        </div>
      </div>
      </div>

      <ProfilePhotoPickerModal
        open={photoPickerOpen}
        onClose={() => setPhotoPickerOpen(false)}
        onConfirmPhoto={handleConfirmProfilePhoto}
      />
    </div>
  );
}
