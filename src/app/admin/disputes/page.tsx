"use client";

import { useState } from "react";
import { AlertOctagon, ShieldAlert, Coins, SplitSquareHorizontal, CheckCircle2, XCircle, RotateCcw } from "lucide-react";
import toast from "react-hot-toast";

export default function AdminDisputesPage() {
  const [activeTab, setActiveTab] = useState<"PENDING" | "RESOLVED">("PENDING");
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);

  const mockDisputes = [
    {
      id: "D_9001",
      matchId: "M_1001",
      pool: 180,
      apiResult: "U_1001 WINS (Auto)",
      playerA: { id: "U_1001", claim: "WIN", proofUrl: "https://via.placeholder.com/150/0f0f13/8b5cf6?text=P1+Proof" },
      playerB: { id: "U_1002", claim: "WIN", proofUrl: "https://via.placeholder.com/150/0f0f13/ec4899?text=P2+Proof" },
      status: "PENDING",
      createdAt: "10m ago"
    },
    {
      id: "D_9002",
      matchId: "M_1005",
      pool: 900,
      apiResult: "UNKNOWN",
      playerA: { id: "U_2001", claim: "WIN", proofUrl: "https://via.placeholder.com/150/0f0f13/8b5cf6?text=P1+Proof" },
      playerB: { id: "U_2005", claim: "CANCEL", proofUrl: null },
      status: "PENDING",
      createdAt: "1h ago"
    }
  ];

  const handleResolve = (disputeId: string, resolution: string) => {
    toast.success(`Dispute ${disputeId} resolved via Server-Side API: ${resolution}`);
  };

  return (
    <div className="p-8 animate-in fade-in duration-500">
      <header className="mb-8 flex justify-between items-center">
        <div>
          <h2 className="text-3xl font-bold text-white flex items-center gap-3">
            <AlertOctagon className="text-red-500" size={32} /> 
            Dispute Resolution
          </h2>
          <p className="text-gray-400 mt-1">Review API results vs Player Evidence to settle matches securely.</p>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex space-x-1 border-b border-gray-800 mb-6">
        <button
          onClick={() => setActiveTab("PENDING")}
          className={`px-4 py-2 font-medium text-sm transition-colors relative ${activeTab === "PENDING" ? "text-neon-purple" : "text-gray-400 hover:text-white"}`}
        >
          Action Required (2)
          {activeTab === "PENDING" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-neon-purple shadow-[0_0_10px_#8b5cf6]" />}
        </button>
        <button
          onClick={() => setActiveTab("RESOLVED")}
          className={`px-4 py-2 font-medium text-sm transition-colors relative ${activeTab === "RESOLVED" ? "text-neon-purple" : "text-gray-400 hover:text-white"}`}
        >
          Resolved History
          {activeTab === "RESOLVED" && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-neon-purple shadow-[0_0_10px_#8b5cf6]" />}
        </button>
      </div>

      <div className="space-y-6">
        {mockDisputes.map((dispute) => (
          <div key={dispute.id} className="bg-[#14141e] border border-red-500/20 rounded-xl overflow-hidden shadow-[0_0_15px_rgba(239,68,68,0.05)]">
            <div className="bg-[#1a1a24] p-4 border-b border-gray-800 flex justify-between items-center">
              <div className="flex items-center gap-4">
                <ShieldAlert className="text-red-400" size={24} />
                <div>
                  <h3 className="font-bold text-white">Dispute #{dispute.id} <span className="text-gray-500 font-normal">| Match {dispute.matchId}</span></h3>
                  <p className="text-sm text-gray-400">Opened {dispute.createdAt}</p>
                </div>
              </div>
              <div className="text-center bg-[#0a0a0f] border border-gray-800 px-6 py-2 rounded-lg">
                <p className="text-xs text-gray-500 mb-1">Provider API Result</p>
                <p className="font-mono font-bold text-neon-purple text-sm">{dispute.apiResult}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-gray-500">Prize Pool</p>
                <p className="font-bold text-green-400 text-lg flex items-center justify-end gap-1">
                  <Coins size={16} /> {dispute.pool}
                </p>
              </div>
            </div>

            <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-8 relative">
              {/* VS Divider */}
              <div className="hidden lg:flex absolute inset-0 items-center justify-center pointer-events-none">
                <div className="w-12 h-12 bg-[#0f0f13] border-4 border-[#14141e] rounded-full flex items-center justify-center font-black text-gray-600 text-sm z-10">VS</div>
                <div className="absolute w-px h-full bg-gray-800/50"></div>
              </div>

              {/* Player A Panel */}
              <div className="space-y-4">
                <div className="flex justify-between items-center p-3 bg-[#0a0a0f] rounded-lg border border-gray-800">
                  <span className="font-mono text-white font-bold">{dispute.playerA.id}</span>
                  <span className={`px-2 py-1 rounded text-xs font-bold ${dispute.playerA.claim === 'WIN' ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-400'}`}>
                    Claimed: {dispute.playerA.claim}
                  </span>
                </div>
                <div 
                  className="aspect-[9/16] bg-[#0a0a0f] rounded-lg border border-gray-800 flex items-center justify-center overflow-hidden relative group cursor-pointer"
                  onClick={() => dispute.playerA.proofUrl && setFullscreenImage(dispute.playerA.proofUrl)}
                >
                  {dispute.playerA.proofUrl ? (
                    <>
                      <img src={dispute.playerA.proofUrl} alt="Proof A" className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white font-bold text-sm">
                        Click to Enlarge
                      </div>
                    </>
                  ) : (
                    <span className="text-gray-600">No screenshot provided</span>
                  )}
                </div>
                <button 
                  onClick={() => handleResolve(dispute.id, `${dispute.playerA.id} WINS`)}
                  className="w-full py-3 bg-neon-purple/20 text-neon-purple hover:bg-neon-purple hover:text-white border border-neon-purple/50 font-bold rounded-lg transition-all flex justify-center items-center gap-2"
                >
                  <CheckCircle2 size={18} /> Declare {dispute.playerA.id} Winner
                </button>
              </div>

              {/* Player B Panel */}
              <div className="space-y-4">
                <div className="flex justify-between items-center p-3 bg-[#0a0a0f] rounded-lg border border-gray-800">
                  <span className="font-mono text-white font-bold">{dispute.playerB.id}</span>
                  <span className={`px-2 py-1 rounded text-xs font-bold ${dispute.playerB.claim === 'WIN' ? 'bg-green-500/10 text-green-400' : 'bg-yellow-500/10 text-yellow-500'}`}>
                    Claimed: {dispute.playerB.claim}
                  </span>
                </div>
                <div 
                  className="aspect-[9/16] bg-[#0a0a0f] rounded-lg border border-gray-800 flex items-center justify-center overflow-hidden relative group cursor-pointer"
                  onClick={() => dispute.playerB.proofUrl && setFullscreenImage(dispute.playerB.proofUrl)}
                >
                  {dispute.playerB.proofUrl ? (
                    <>
                      <img src={dispute.playerB.proofUrl} alt="Proof B" className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white font-bold text-sm">
                        Click to Enlarge
                      </div>
                    </>
                  ) : (
                    <span className="text-gray-600">No screenshot provided</span>
                  )}
                </div>
                <button 
                  onClick={() => handleResolve(dispute.id, `${dispute.playerB.id} WINS`)}
                  className="w-full py-3 bg-neon-pink/20 text-neon-pink hover:bg-neon-pink hover:text-white border border-neon-pink/50 font-bold rounded-lg transition-all flex justify-center items-center gap-2"
                >
                  <CheckCircle2 size={18} /> Declare {dispute.playerB.id} Winner
                </button>
              </div>
            </div>

            <div className="bg-[#0f0f13] p-4 border-t border-gray-800 flex justify-center gap-4">
              <button 
                onClick={() => handleResolve(dispute.id, "DRAW (SPLIT POOL)")}
                className="flex items-center gap-2 px-6 py-2 bg-blue-500/10 text-blue-400 hover:bg-blue-500 hover:text-white rounded-lg font-bold transition-colors"
              >
                <SplitSquareHorizontal size={18} /> Draw (Split Pool)
              </button>
              <button 
                onClick={() => handleResolve(dispute.id, "CANCEL & REFUND BOTH")}
                className="flex items-center gap-2 px-6 py-2 bg-gray-800 text-white hover:bg-red-500 rounded-lg font-bold transition-colors"
              >
                <RotateCcw size={18} /> Cancel & Refund Both
              </button>
              <button 
                onClick={() => handleResolve(dispute.id, "KEEP DISPUTED")}
                className="flex items-center gap-2 px-6 py-2 bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white rounded-lg font-bold transition-colors"
              >
                <XCircle size={18} /> Keep Disputed
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Fullscreen Image Modal */}
      {fullscreenImage && (
        <div 
          className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => setFullscreenImage(null)}
        >
          <img 
            src={fullscreenImage} 
            alt="Fullscreen Evidence" 
            className="max-w-full max-h-[90vh] object-contain rounded-lg border border-gray-800 shadow-2xl" 
          />
          <button className="absolute top-6 right-6 text-white hover:text-red-500 bg-gray-900/50 p-2 rounded-full backdrop-blur">
            <XCircle size={32} />
          </button>
        </div>
      )}
    </div>
  );
}
