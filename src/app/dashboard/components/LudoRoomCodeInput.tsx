"use client";

import type { RefObject } from "react";
import { KeyRound, CheckCircle2, AlertCircle } from "lucide-react";
import { validateLudoRoomCode } from "@/lib/matches/constants";
import { useGameMode } from "@/providers/GameModeProvider";

interface LudoRoomCodeInputProps {
  id: string;
  value: string;
  onChange: (cleanValue: string) => void;
  onBlurValidate?: () => void;
  error?: string | null;
  disabled?: boolean;
  autoFocus?: boolean;
  inputRef?: RefObject<HTMLInputElement>;
  helperText?: string;
}

/**
 * Shared mobile-optimized numeric input for entering a 6 to 8 digit Ludo King room code.
 */
export default function LudoRoomCodeInput({
  id,
  value,
  onChange,
  onBlurValidate,
  error,
  disabled = false,
  autoFocus = false,
  inputRef,
  helperText = "Create a Private Room in Ludo King and enter the 6–8 digit code here.",
}: LudoRoomCodeInputProps) {
  const { isOneKillMode } = useGameMode();
  const isValid = validateLudoRoomCode(value).valid;
  const helpId = `${id}-help`;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={id}
        className={`text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 ${isOneKillMode ? "text-white" : "text-gray-300"}`}
      >
        <span>
          Ludo King Room Code <span className={isOneKillMode ? "text-[#D946EF]" : "text-neon-pink"} aria-hidden="true">*</span>
        </span>
        <span className={`text-[11px] font-normal ${isOneKillMode ? "text-[#A7A0B2]" : "text-gray-400"}`}>6–8 digits</span>
      </label>

      <div className="relative">
        <KeyRound
          size={17}
          className={`absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
            error ? "text-red-400" : isValid ? "text-green-400" : isOneKillMode ? "text-[#B76CFF]" : "text-neon-cyan"
          }`}
        />
        <input
          ref={inputRef}
          id={id}
          name="roomCode"
          type="text"
          inputMode="numeric"
          pattern="\d{6,8}"
          maxLength={8}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="done"
          autoFocus={autoFocus}
          required
          disabled={disabled}
          value={value}
          onChange={(e) => {
            const clean = e.target.value.replace(/\D/g, "").slice(0, 8);
            onChange(clean);
          }}
          onBlur={onBlurValidate}
          aria-describedby={helpId}
          aria-invalid={error ? "true" : undefined}
          placeholder="e.g. 48291034"
          className={`w-full appearance-none border text-white font-mono tracking-widest pl-10 pr-20 py-3 min-h-[48px] rounded-xl text-base sm:text-lg font-bold transition-colors focus:outline-none focus:ring-1 ${isOneKillMode ? "bg-[#191124] placeholder-[#A7A0B2]" : "bg-[#14141e] placeholder-gray-600"} ${
            error
              ? "border-red-500/80 focus:border-red-500 focus:ring-red-500"
              : isValid
                ? isOneKillMode
                  ? "border-green-500/60 focus:border-[#B76CFF] focus:ring-[#B76CFF]"
                  : "border-green-500/60 focus:border-neon-cyan focus:ring-neon-cyan"
                : isOneKillMode
                ? "border-[#49305F] focus:border-[#B76CFF] focus:ring-[#B76CFF]"
                : "border-gray-700 focus:border-neon-cyan focus:ring-neon-cyan"
          }`}
        />

        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none flex items-center gap-1">
          {isValid ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-green-400 bg-green-500/10 border border-green-500/30 px-2 py-0.5 rounded-md">
              <CheckCircle2 size={12} /> Ready
            </span>
          ) : (
            <span className={`text-[11px] font-mono ${isOneKillMode ? "text-[#A7A0B2]" : "text-gray-500"}`}>
              {value.length}/8
            </span>
          )}
        </div>
      </div>

      <p
        id={helpId}
        role={error ? "alert" : undefined}
        className={`text-xs flex items-start gap-1.5 ${
          error ? "text-red-400 font-medium" : isOneKillMode ? "text-[#A7A0B2]" : "text-gray-400"
        }`}
      >
        {error && <AlertCircle size={13} className="shrink-0 mt-0.5" />}
        <span>{error || helperText}</span>
      </p>
    </div>
  );
}
