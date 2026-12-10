'use client';

import React, { useId } from 'react';
import { AlertTriangle, CheckSquare, Flame, ShieldAlert, Square } from 'lucide-react';
import {
  CLASSIC_HINDI_ROOM_CODE_WARNING_COPY,
  GAME_MODES,
  GameMode,
  ONE_KILL_HINDI_ROOM_CODE_WARNING_COPY,
  ONE_KILL_WARNING_COPY,
  normalizeGameMode,
} from '@/lib/matches/constants';

interface OneKillWarningBoxProps {
  confirmed: boolean;
  onChange: (confirmed: boolean) => void;
  compact?: boolean;
  disabled?: boolean;
  variant?: 'join' | 'room-code';
  gameMode?: GameMode;
}

function renderHighlightedHindiParagraph(
  text: string,
  index: number,
  mode: GameMode
) {
  const isClassic = mode === GAME_MODES.CLASSIC;

  if (index === 2) {
    return (
      <p
        key={index}
        className={`font-bold ${isClassic ? 'text-amber-300' : 'text-[#E0B3FF]'}`}
      >
        {text}
      </p>
    );
  }
  if (index === 5) {
    return (
      <p key={index} className="font-bold text-white">
        {text}
      </p>
    );
  }
  const boldPhrase =
    index === 1
      ? isClassic
        ? 'ऑफिशियल Ludo Classic मोड'
        : 'ऑफिशियल 1 Kill / 1 Goti Ludo मोड'
      : index === 3
        ? '₹100 का जुर्माना'
        : null;
  if (!boldPhrase || !text.includes(boldPhrase)) {
    return <p key={index}>{text}</p>;
  }
  const [before, after] = text.split(boldPhrase);
  return (
    <p key={index}>
      {before}
      <strong className="font-bold text-white">{boldPhrase}</strong>
      {after}
    </p>
  );
}

function renderHindiWarningBody(
  paragraphs: readonly string[],
  mode: GameMode
) {
  const isClassic = mode === GAME_MODES.CLASSIC;
  return (
    <div
      className={`mt-2 space-y-2.5 text-[13px] sm:text-sm leading-[1.72] ${
        isClassic ? 'text-gray-200' : 'text-[#E6DFF0]'
      }`}
    >
      {paragraphs.map((line, index) =>
        renderHighlightedHindiParagraph(line, index, mode)
      )}
    </div>
  );
}

export default function OneKillWarningBox({
  confirmed,
  onChange,
  compact = false,
  disabled = false,
  variant = 'join',
  gameMode = GAME_MODES.ONE_KILL,
}: OneKillWarningBoxProps) {
  const checkboxId = useId();
  const activeMode = normalizeGameMode(gameMode);
  const isClassic = activeMode === GAME_MODES.CLASSIC;
  const isHindiRoomCode = isClassic || variant === 'room-code';
  const copy = isClassic
    ? CLASSIC_HINDI_ROOM_CODE_WARNING_COPY
    : isHindiRoomCode
      ? ONE_KILL_HINDI_ROOM_CODE_WARNING_COPY
      : ONE_KILL_WARNING_COPY;

  return (
    <div
      role="alert"
      className={`rounded-xl border-2 ${
        isClassic
          ? 'border-neon-cyan/60 bg-[#0d111a] shadow-[0_0_20px_rgba(0,245,212,0.14)]'
          : 'border-[#B76CFF] bg-[#191124] shadow-[0_0_24px_rgba(183,108,255,0.22)]'
      } ${compact ? 'p-3.5 space-y-2.5' : 'p-4 sm:p-5 space-y-3'}`}
    >
      <div className="flex items-start gap-2.5 sm:gap-3">
        <div
          className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${
            isClassic
              ? 'bg-[#14141e] border-neon-cyan/40'
              : 'bg-[#140E1D] border-[#49305F]'
          }`}
        >
          <AlertTriangle
            className={`w-4 h-4 ${isClassic ? 'text-amber-400' : 'text-[#B76CFF]'}`}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {isClassic ? (
              <ShieldAlert className="w-3.5 h-3.5 text-neon-cyan shrink-0" />
            ) : (
              <Flame className="w-3.5 h-3.5 text-[#D946EF] shrink-0" />
            )}
            <h4
              className={`text-xs sm:text-sm font-extrabold tracking-wide uppercase ${
                isClassic ? 'text-neon-cyan' : 'text-[#E0B3FF]'
              }`}
            >
              {copy.title}
            </h4>
          </div>
          {isHindiRoomCode ? (
            renderHindiWarningBody(copy.paragraphs, activeMode)
          ) : (
            <div className="mt-1.5 space-y-1.5 text-xs sm:text-[13px] text-[#A7A0B2] leading-relaxed">
              {ONE_KILL_WARNING_COPY.paragraphs.map((line, index) => (
                <p
                  key={index}
                  className={
                    index === 2 || index === 3
                      ? 'font-semibold text-white'
                      : undefined
                  }
                >
                  {line}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      <label
        htmlFor={checkboxId}
        className={`w-full flex items-start gap-3 text-left rounded-lg border p-3 transition-all min-h-[48px] text-xs sm:text-sm leading-snug ${
          isClassic
            ? `focus-within:ring-2 focus-within:ring-neon-cyan ${
                confirmed
                  ? 'border-neon-cyan bg-neon-cyan/15 text-white shadow-[0_0_12px_rgba(0,245,212,0.22)]'
                  : 'border-gray-700 bg-[#14141e] text-gray-300 hover:border-neon-cyan/70 hover:text-white'
              }`
            : `focus-within:ring-2 focus-within:ring-[#B76CFF] ${
                confirmed
                  ? 'border-[#B76CFF] bg-[#B76CFF]/20 text-white shadow-[0_0_14px_rgba(183,108,255,0.3)]'
                  : 'border-[#49305F] bg-[#140E1D] text-[#A7A0B2] hover:border-[#B76CFF] hover:text-white'
              }`
        } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <input
          id={checkboxId}
          type="checkbox"
          checked={confirmed}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only peer"
        />
        {confirmed ? (
          <CheckSquare
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              isClassic ? 'text-neon-cyan' : 'text-[#B76CFF]'
            }`}
          />
        ) : (
          <Square
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              isClassic ? 'text-gray-500' : 'text-[#49305F]'
            }`}
          />
        )}
        <span
          className={`font-bold ${
            isHindiRoomCode
              ? 'text-xs sm:text-[13px] leading-relaxed'
              : 'text-[11px] sm:text-xs leading-snug'
          }`}
        >
          {copy.checkboxLabel}
        </span>
      </label>
    </div>
  );
}
