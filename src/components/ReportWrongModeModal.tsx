'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { auth } from '@/lib/firebase/config';
import { AlertTriangle, Camera, CheckCircle2, FileWarning, Flame, ShieldAlert, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { GAME_MODES, normalizeGameMode } from '@/lib/matches/constants';

interface ReportWrongModeModalProps {
  open: boolean;
  onClose: () => void;
  match: {
    matchId: string;
    entryAmount: number;
    roomCode?: string | null;
    opponentName: string;
    gameMode?: string;
  };
  onSubmitted?: () => void;
}

export default function ReportWrongModeModal({
  open,
  onClose,
  match,
  onSubmitted,
}: ReportWrongModeModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const resolvedMode = normalizeGameMode(match.gameMode);
  const isOneKill = resolvedMode === GAME_MODES.ONE_KILL;
  const modeDisplayName = isOneKill ? '1 Kill Ludo' : 'Ludo Classic';
  const expectedOppModeName = isOneKill ? 'Ludo Classic' : '1 Kill / wrong game mode';

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
      dialog.returnValue = '';
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please select a valid screenshot image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Screenshot size must be 10 MB or smaller.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      toast.error(
        isOneKill
          ? 'Please upload a screenshot showing the Classic room code/mode.'
          : 'Please upload a screenshot showing the 1 Kill / wrong mode room code.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        toast.error('Please sign in again.');
        setSubmitting(false);
        return;
      }

      const fd = new FormData();
      fd.append('matchId', match.matchId);
      fd.append('expectedGameMode', resolvedMode);
      fd.append('file', selectedFile);
      fd.append('description', description.trim());

      const res = await fetch('/api/matches/report-wrong-mode', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to submit wrong game mode report.');
        setSubmitting(false);
        return;
      }

      toast.success('Wrong game mode report submitted! Match paused for Admin review.');
      setSelectedFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setDescription('');
      onSubmitted?.();
      onClose();
    } catch {
      toast.error('Network error while submitting report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="bg-transparent p-3 sm:p-4 max-w-lg w-full m-auto backdrop:bg-black/80 backdrop:backdrop-blur-sm"
    >
      <div
        className={`border-2 rounded-2xl text-white overflow-hidden ${
          isOneKill
            ? 'bg-[#140E1D] border-[#49305F] shadow-[0_0_36px_rgba(183,108,255,0.22)]'
            : 'bg-[#14141e] border-gray-700 shadow-[0_0_36px_rgba(0,245,212,0.16)]'
        }`}
      >
        <div
          className={`px-4 sm:px-5 py-3.5 border-b flex items-center justify-between gap-3 ${
            isOneKill ? 'bg-[#191124] border-[#49305F]' : 'bg-[#0f0f17] border-gray-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                isOneKill ? 'bg-[#140E1D] border-[#49305F]' : 'bg-[#14141e] border-neon-cyan/30'
              }`}
            >
              <ShieldAlert className={`w-5 h-5 ${isOneKill ? 'text-[#B76CFF]' : 'text-amber-400'}`} />
            </div>
            <div>
              <h2 id={titleId} className="text-sm sm:text-base font-extrabold text-white tracking-wide">
                REPORT WRONG GAME MODE
              </h2>
              <p className={`text-[11px] ${isOneKill ? 'text-[#A7A0B2]' : 'text-gray-400'}`}>
                {modeDisplayName} — Report {expectedOppModeName} room code
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close report dialog"
            className={`min-w-[44px] min-h-[44px] rounded-lg border flex items-center justify-center transition-colors shrink-0 ${
              isOneKill
                ? 'border-[#49305F] bg-[#140E1D] hover:border-[#B76CFF] text-[#A7A0B2] hover:text-white'
                : 'border-gray-700 bg-[#14141e] hover:border-neon-cyan text-gray-400 hover:text-white'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 max-h-[calc(82dvh-env(safe-area-inset-bottom,0px))] overflow-y-auto">
          {/* Match Metadata Summary */}
          <div
            className={`grid grid-cols-2 sm:grid-cols-3 gap-2.5 border rounded-xl p-3 text-xs ${
              isOneKill ? 'bg-[#191124] border-[#49305F]' : 'bg-[#0e0e16] border-gray-800'
            }`}
          >
            <div>
              <p className={`text-[10px] uppercase font-bold ${isOneKill ? 'text-[#A7A0B2]' : 'text-gray-400'}`}>Selected Mode</p>
              <p className={`font-bold flex items-center gap-1 ${isOneKill ? 'text-[#E0B3FF]' : 'text-neon-cyan'}`}>
                {isOneKill && <Flame className="w-3.5 h-3.5 text-[#D946EF] shrink-0" />}
                {modeDisplayName}
              </p>
            </div>
            <div>
              <p className={`text-[10px] uppercase font-bold ${isOneKill ? 'text-[#A7A0B2]' : 'text-gray-400'}`}>Opponent</p>
              <p className="font-semibold text-white truncate">{match.opponentName || 'Opponent'}</p>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <p className={`text-[10px] uppercase font-bold ${isOneKill ? 'text-[#A7A0B2]' : 'text-gray-400'}`}>Entry & Room Code</p>
              <p className="font-semibold text-white">
                🪙 {match.entryAmount} {match.roomCode ? `• ${match.roomCode}` : ''}
              </p>
            </div>
          </div>

          {/* Mandatory Screenshot Upload */}
          <div>
            <label className="block text-xs font-bold text-white mb-1.5">
              {isOneKill
                ? 'Mandatory Proof Screenshot * (Show Classic Mode / Wrong Code Inside Ludo King)'
                : 'Mandatory Proof Screenshot * (Show 1 Kill / Wrong Mode Inside Ludo King)'}
            </label>
            <label
              className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed transition-all p-4 cursor-pointer text-center min-h-[112px] ${
                isOneKill
                  ? 'border-[#49305F] bg-[#191124] hover:border-[#B76CFF]'
                  : 'border-gray-700 bg-[#0e0e16] hover:border-neon-cyan'
              }`}
            >
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="sr-only"
                autoFocus
              />
              {previewUrl ? (
                <div className="space-y-2 w-full">
                  <img
                    src={previewUrl}
                    alt="Wrong mode proof preview"
                    className={`max-h-40 mx-auto rounded-lg border object-contain ${isOneKill ? 'border-[#49305F]' : 'border-gray-700'}`}
                  />
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {selectedFile?.name} (Tap to replace)
                  </span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Camera className={`w-6 h-6 mx-auto ${isOneKill ? 'text-[#B76CFF]' : 'text-neon-cyan'}`} />
                  <p className="text-xs font-semibold text-white">
                    Tap to upload Ludo King screenshot evidence
                  </p>
                  <p className={`text-[11px] ${isOneKill ? 'text-[#A7A0B2]' : 'text-gray-400'}`}>
                    Reports without screenshot evidence cannot be submitted.
                  </p>
                </div>
              )}
            </label>
          </div>

          {/* Optional Description */}
          <div>
            <label
              htmlFor="wrong-mode-notes"
              className={`block text-xs font-semibold mb-1 ${isOneKill ? 'text-[#A7A0B2]' : 'text-gray-400'}`}
            >
              Notes / Explanation (Optional)
            </label>
            <textarea
              id="wrong-mode-notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              maxLength={400}
              placeholder={
                isOneKill
                  ? 'E.g., Opponent shared a Classic Ludo room code instead of 1 Kill Ludo...'
                  : 'E.g., Opponent shared a 1 Kill room code instead of Ludo Classic...'
              }
              className={`w-full rounded-xl border px-3 py-2.5 text-base sm:text-sm text-white focus:outline-none ${
                isOneKill
                  ? 'bg-[#191124] border-[#49305F] placeholder-[#A7A0B2] focus:border-[#B76CFF]'
                  : 'bg-[#0e0e16] border-gray-700 placeholder-gray-500 focus:border-neon-cyan'
              }`}
            />
          </div>

          {/* Alert notice */}
          <div
            className={`rounded-xl border p-3 text-[11px] flex items-start gap-2 ${
              isOneKill ? 'bg-[#191124] border-[#49305F] text-[#A7A0B2]' : 'bg-[#0e0e16] border-amber-500/30 text-gray-300'
            }`}
          >
            <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${isOneKill ? 'text-[#B76CFF]' : 'text-amber-400'}`} />
            <span>
              Submitting freezes this match in <strong className="text-white">DISPUTED</strong> status. Admin will review the screenshot, verify the room code history, settle the stake cleanly, and apply a ₹100 penalty if confirmed.
            </span>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              disabled={submitting}
              className={`px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold transition-colors min-h-[44px] ${
                isOneKill
                  ? 'bg-[#000000] hover:border-[#B76CFF] border-[#49305F] text-[#A7A0B2] hover:text-white'
                  : 'bg-gray-900 hover:bg-gray-800 border-gray-700 text-gray-300 hover:text-white'
              }`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedFile}
              className={`px-4 py-2.5 rounded-xl bg-gradient-to-r hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm font-extrabold text-white flex items-center gap-1.5 transition-all min-h-[44px] ${
                isOneKill
                  ? 'from-[#7E22CE] to-[#C026D3] shadow-[0_0_18px_rgba(183,108,255,0.32)]'
                  : 'from-amber-600 to-rose-600 shadow-[0_0_18px_rgba(245,158,11,0.28)]'
              }`}
            >
              <FileWarning className="w-4 h-4" />
              {submitting ? 'Submitting Report...' : 'Submit Wrong Mode Report'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
