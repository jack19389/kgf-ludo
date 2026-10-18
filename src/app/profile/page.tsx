"use client";

import { useAuth } from "@/providers/AuthProvider";
import { User as UserIcon, Calendar, Phone, Camera, Edit2, X, Check, Shield, Copy } from "lucide-react";
import { CldUploadWidget } from "next-cloudinary";
import Image from "next/image";
import toast from "react-hot-toast";
import { useState } from "react";

export default function ProfilePage() {
  const { profile, user } = useAuth();
  const isAdmin = profile?.role === 'ADMIN' || profile?.role === 'SUPER_ADMIN';
  
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [saving, setSaving] = useState(false);

  const startEditing = () => {
    setEditName(profile?.displayName || "");
    setEditPhone(profile?.phoneNumber || "");
    setIsEditing(true);
  };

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

  const saveEdits = async () => {
    setSaving(true);
    await handleUpdate({ displayName: editName, phoneNumber: editPhone });
    setSaving(false);
    setIsEditing(false);
  };

  const handleUploadSuccess = async (result: any) => {
    if (!profile?.uid) return;
    const photoURL = result.info.secure_url;
    toast.loading("Saving photo...", { id: "photo-upload" });
    await handleUpdate({ photoURL });
    toast.dismiss("photo-upload");
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center gap-3 mb-6">
        <UserIcon className="text-neon-purple" size={32} />
        <h2 className="text-3xl font-bold">My Profile</h2>
      </div>

      <div className="glass-card p-8">
        <div className="flex flex-col md:flex-row gap-8 items-center md:items-start">
          <CldUploadWidget 
            uploadPreset={process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "kgf_ludo_web"}
            onSuccess={handleUploadSuccess}
          >
            {({ open }) => (
              <div 
                onClick={() => open()}
                className="w-32 h-32 rounded-full bg-gradient-to-tr from-neon-purple to-neon-pink p-1 flex-shrink-0 relative group cursor-pointer"
              >
                <div className="w-full h-full bg-[#14141e] rounded-full flex items-center justify-center text-5xl font-bold overflow-hidden relative">
                  {profile?.photoURL ? (
                    <Image src={profile.photoURL} alt="Profile" fill className="object-cover" />
                  ) : (
                    profile?.displayName?.charAt(0) || "U"
                  )}
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-full">
                    <Camera size={32} className="text-white" />
                  </div>
                </div>
              </div>
            )}
          </CldUploadWidget>
          
          <div className="flex-1 space-y-4 text-center md:text-left w-full">
            <div className="flex justify-between items-start">
              <div className="flex-1">
                <p className="text-gray-400 text-sm">Display Name</p>
                {isEditing ? (
                  <input 
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    className="bg-[#0f0f13] border border-gray-800 text-white rounded px-3 py-1 mt-1 focus:border-neon-purple outline-none"
                  />
                ) : (
                  <p className="text-2xl font-bold text-white">{profile?.displayName}</p>
                )}
              </div>
              
              {!isEditing ? (
                <button onClick={startEditing} className="text-gray-400 hover:text-white transition flex items-center gap-1 text-sm bg-gray-800/50 px-3 py-1.5 rounded-lg border border-gray-700">
                  <Edit2 size={14}/> Edit Profile
                </button>
              ) : (
                <div className="flex gap-2">
                  <button disabled={saving} onClick={saveEdits} className="text-green-400 hover:text-white bg-green-500/20 hover:bg-green-500 transition flex items-center gap-1 text-sm px-3 py-1.5 rounded-lg border border-green-500/30">
                    <Check size={14}/> {saving ? 'Saving...' : 'Save'}
                  </button>
                  <button onClick={() => setIsEditing(false)} className="text-red-400 hover:text-white bg-red-500/20 hover:bg-red-500 transition flex items-center gap-1 text-sm px-3 py-1.5 rounded-lg border border-red-500/30">
                    <X size={14}/> Cancel
                  </button>
                </div>
              )}
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-gray-800/30 p-4 rounded-xl border border-gray-800">
                <p className="text-gray-400 text-sm flex items-center gap-2 mb-1"><Phone size={14}/> Phone Number</p>
                {isEditing ? (
                  <input 
                    value={editPhone}
                    onChange={e => setEditPhone(e.target.value)}
                    className="bg-[#0f0f13] border border-gray-800 text-white rounded px-3 py-1 mt-1 focus:border-neon-purple outline-none w-full"
                    placeholder="+91..."
                  />
                ) : (
                  <p className="font-semibold">{profile?.phoneNumber || "Hidden"}</p>
                )}
              </div>
              
              <div className="bg-gray-800/30 p-4 rounded-xl border border-gray-800">
                <p className="text-gray-400 text-sm flex items-center gap-2 mb-1"><Calendar size={14}/> Member Since</p>
                <p className="font-semibold">
                  {profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString() : "N/A"}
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
    </div>
  );
}
