"use client";

import { useState } from "react";
import { FileSignature, Save, Link2, Type, Image as ImageIcon } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminCMSPage() {
  const [activeTab, setActiveTab] = useState("LEGAL");

  const handleSave = () => {
    toast.success("Content saved and published successfully! (Mocked)");
  };

  return (
    <div className="p-8 animate-in fade-in duration-500 max-w-5xl mx-auto">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white flex items-center gap-3">
          <FileSignature className="text-neon-pink" size={32} /> 
          CMS & Legal Pages
        </h2>
        <p className="text-gray-400 mt-1">Manage website content, branding, and legal documents.</p>
      </header>

      {/* Tabs */}
      <div className="flex space-x-1 border-b border-gray-800 mb-8">
        {['LEGAL', 'BRANDING', 'HOMEPAGE'].map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-6 py-3 font-bold text-sm transition-colors relative ${activeTab === tab ? "text-neon-pink" : "text-gray-500 hover:text-white"}`}
          >
            {tab}
            {activeTab === tab && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-neon-pink shadow-[0_0_10px_#ec4899]" />}
          </button>
        ))}
      </div>

      <div className="bg-[#14141e] border border-gray-800 rounded-xl p-6 shadow-2xl min-h-[500px]">
        
        {activeTab === 'LEGAL' && (
          <div className="space-y-6 animate-in fade-in">
            <h3 className="text-xl font-bold text-white mb-4">Legal Documents</h3>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-bold text-gray-400">Terms & Conditions</label>
                <textarea 
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-gray-300 p-4 rounded-lg focus:outline-none focus:border-neon-pink mt-2 min-h-[150px] font-mono text-sm"
                  defaultValue="1. Acceptance of Terms&#10;By accessing LUDOX, you agree to be bound by these terms..."
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400">Privacy Policy</label>
                <textarea 
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-gray-300 p-4 rounded-lg focus:outline-none focus:border-neon-pink mt-2 min-h-[150px] font-mono text-sm"
                  defaultValue="We collect your data securely. We do not sell to third parties..."
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400">Responsible Gaming</label>
                <textarea 
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-gray-300 p-4 rounded-lg focus:outline-none focus:border-neon-pink mt-2 min-h-[100px] font-mono text-sm"
                  defaultValue="Play responsibly. If you need help, contact support."
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'BRANDING' && (
          <div className="space-y-8 animate-in fade-in">
            <h3 className="text-xl font-bold text-white mb-4">Site Branding</h3>
            
            <div className="grid grid-cols-2 gap-8">
              <div>
                <label className="text-sm font-bold text-gray-400 flex items-center gap-2"><ImageIcon size={16}/> Logo URL</label>
                <input 
                  type="text" 
                  defaultValue="/logo.png"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-3 rounded-lg focus:outline-none focus:border-neon-pink mt-2"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400 flex items-center gap-2"><Type size={16}/> Platform Name</label>
                <input 
                  type="text" 
                  defaultValue="LUDOX"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-3 rounded-lg focus:outline-none focus:border-neon-pink mt-2"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400 flex items-center gap-2"><Link2 size={16}/> Support Email</label>
                <input 
                  type="email" 
                  defaultValue="support@ludox.com"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-3 rounded-lg focus:outline-none focus:border-neon-pink mt-2"
                />
              </div>
              <div>
                <label className="text-sm font-bold text-gray-400 flex items-center gap-2"><Link2 size={16}/> Social Discord Link</label>
                <input 
                  type="url" 
                  defaultValue="https://discord.gg/ludox"
                  className="w-full bg-[#0a0a0f] border border-gray-800 text-white px-4 py-3 rounded-lg focus:outline-none focus:border-neon-pink mt-2"
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'HOMEPAGE' && (
          <div className="space-y-6 animate-in fade-in flex items-center justify-center min-h-[400px]">
             <div className="text-center text-gray-500">
               <FileSignature size={48} className="mx-auto mb-4 opacity-50" />
               <p className="text-lg">Homepage CMS configuration goes here.</p>
               <p className="text-sm mt-2">Allows editing hero text, features list, and testimonials.</p>
             </div>
          </div>
        )}

        <div className="mt-8 pt-6 border-t border-gray-800 flex justify-end">
          <button 
            onClick={handleSave}
            className="py-3 px-8 bg-neon-pink hover:bg-neon-purple text-white font-bold rounded-lg transition-colors flex items-center gap-2"
          >
            <Save size={18} /> Save Changes
          </button>
        </div>

      </div>
    </div>
  );
}
