"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Clock,
  Flame,
  Gamepad2,
  History,
  Loader2,
  Play,
  Pause,
  RefreshCw,
  RotateCcw,
  Save,
  Shuffle,
  Sliders,
  Sparkles,
  Users,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/providers/AuthProvider";
import { GAME_MODES, GameMode } from "@/lib/matches/constants";
import {
  DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS,
  RUNNING_BATTLES_CARDS_MAX,
  RUNNING_BATTLES_CARDS_MIN,
  RUNNING_BATTLES_INTERVAL_MAX,
  RUNNING_BATTLES_INTERVAL_MIN,
  RUNNING_BATTLES_INTERVAL_PRESETS,
  RUNNING_BATTLES_POOL_MAX,
  RUNNING_BATTLES_POOL_MIN,
  RUNNING_BATTLES_SIM_MAX,
  RUNNING_BATTLES_SIM_MIN,
  RunningBattlesAdminMeta,
  RunningBattlesModeConfig,
  sanitizeRunningBattlesPublicSettings,
  validateRunningBattlesModeConfigInput,
} from "@/lib/matches/runningBattles";
import { useRunningBattlesPool } from "@/lib/matches/useRunningBattlesPool";
import { RunningBattleCard } from "@/app/dashboard/components/LiveBattleSystem";

function formatIstDateTime(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return "Not modified yet";
  return new Date(ms).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

export default function AdminRunningBattlesPage() {
  const { user } = useAuth();
  const [selectedMode, setSelectedMode] = useState<GameMode>(GAME_MODES.CLASSIC);

  const [savedModes, setSavedModes] = useState<Record<GameMode, RunningBattlesModeConfig>>(
    DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS.modes
  );
  const [draftModes, setDraftModes] = useState<Record<GameMode, RunningBattlesModeConfig>>(
    DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS.modes
  );
  const [customIntervalInputs, setCustomIntervalInputs] = useState<Record<GameMode, string>>({
    CLASSIC: String(DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS.modes.CLASSIC.rotationIntervalSeconds),
    ONE_KILL: String(DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS.modes.ONE_KILL.rotationIntervalSeconds),
  });
  const [adminMeta, setAdminMeta] = useState<RunningBattlesAdminMeta | null>(null);
  const [history, setHistory] = useState<Array<Record<string, any>>>([]);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [savingAction, setSavingAction] = useState<string | null>(null);

  const loadAdminConfig = useCallback(async () => {
    if (!user) return;
    try {
      setLoadingConfig(true);
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/running-battles", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load settings");
      }
      const clean = sanitizeRunningBattlesPublicSettings(data.settings);
      setSavedModes(clean.modes);
      setDraftModes(clean.modes);
      setCustomIntervalInputs({
        CLASSIC: String(clean.modes.CLASSIC.rotationIntervalSeconds),
        ONE_KILL: String(clean.modes.ONE_KILL.rotationIntervalSeconds),
      });
      setAdminMeta(data.adminMeta || null);
      setHistory(Array.isArray(data.history) ? data.history : []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load Running Battles Control.");
    } finally {
      setLoadingConfig(false);
    }
  }, [user]);

  useEffect(() => {
    void loadAdminConfig();
  }, [loadAdminConfig]);

  const activeDraft = draftModes[selectedMode];
  const isOneKill = selectedMode === GAME_MODES.ONE_KILL;

  // Live Preview uses the exact same pool/eligibility/rotation engine as public RunningBattlesFeed
  const preview = useRunningBattlesPool({
    gameMode: selectedMode,
    overrideModeConfig: activeDraft,
  });

  const updateDraftField = <K extends keyof RunningBattlesModeConfig>(
    mode: GameMode,
    key: K,
    value: RunningBattlesModeConfig[K]
  ) => {
    setDraftModes((prev) => ({
      ...prev,
      [mode]: {
        ...prev[mode],
        [key]: value,
      },
    }));
  };

  const handleIntervalInput = (mode: GameMode, raw: string) => {
    setCustomIntervalInputs((prev) => ({ ...prev, [mode]: raw }));
    const parsed = Number(raw);
    if (
      Number.isInteger(parsed) &&
      parsed >= RUNNING_BATTLES_INTERVAL_MIN &&
      parsed <= RUNNING_BATTLES_INTERVAL_MAX
    ) {
      updateDraftField(mode, "rotationIntervalSeconds", parsed);
    }
  };

  const submitControlAction = async (params: {
    scope: "MODE" | "GLOBAL";
    action: "SAVE" | "RESTART_ROTATION" | "RESET_FIRST_SET" | "REFRESH_SIMULATED";
    modeOverride?: GameMode;
  }) => {
    if (!user) return;
    const targetMode = params.modeOverride || selectedMode;
    const sourceCfg = draftModes[targetMode];

    const customNum = Number(customIntervalInputs[targetMode]);
    const mergedCfg: RunningBattlesModeConfig = {
      ...sourceCfg,
      rotationIntervalSeconds:
        params.action === "SAVE" && customIntervalInputs[targetMode].trim() !== ""
          ? customNum
          : sourceCfg.rotationIntervalSeconds,
    };

    if (params.action === "SAVE") {
      const check = validateRunningBattlesModeConfigInput(mergedCfg, savedModes[targetMode]);
      if (!check.valid) {
        toast.error(check.error);
        return;
      }
    }

    try {
      setSavingAction(`${params.scope}_${params.action}`);
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/running-battles", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scope: params.scope,
          gameMode: params.scope === "MODE" ? targetMode : undefined,
          action: params.action,
          config: params.action === "SAVE" ? mergedCfg : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update Running Battles Control");
      }

      const clean = sanitizeRunningBattlesPublicSettings(data.settings);
      setSavedModes(clean.modes);
      setDraftModes(clean.modes);
      setCustomIntervalInputs({
        CLASSIC: String(clean.modes.CLASSIC.rotationIntervalSeconds),
        ONE_KILL: String(clean.modes.ONE_KILL.rotationIntervalSeconds),
      });
      if (data.adminMeta) setAdminMeta(data.adminMeta);
      if (data.historyEntry) {
        setHistory((prev) => [data.historyEntry, ...prev].slice(0, 25));
      }

      if (params.action === "RESTART_ROTATION") {
        toast.success(
          params.scope === "GLOBAL"
            ? "Rotation restarted for both Classic & 1 Kill!"
            : `Rotation restarted for ${targetMode === GAME_MODES.ONE_KILL ? "1 Kill" : "Ludo Classic"}!`
        );
      } else if (params.action === "RESET_FIRST_SET") {
        toast.success(
          params.scope === "GLOBAL"
            ? "Reset to Set 1 for both Classic & 1 Kill!"
            : `Reset to Set 1 for ${targetMode === GAME_MODES.ONE_KILL ? "1 Kill" : "Ludo Classic"}!`
        );
      } else if (params.action === "REFRESH_SIMULATED") {
        preview.refreshSimulatedLocal();
        toast.success(
          params.scope === "GLOBAL"
            ? "Refreshed simulated battle cards for both modes!"
            : `Refreshed simulated battle cards for ${targetMode === GAME_MODES.ONE_KILL ? "1 Kill" : "Ludo Classic"}!`
        );
      } else {
        toast.success(
          params.scope === "GLOBAL"
            ? "Applied configuration to both Ludo Classic & 1 Kill!"
            : `Saved ${targetMode === GAME_MODES.ONE_KILL ? "1 Kill" : "Ludo Classic"} settings!`
        );
      }
    } catch (err: any) {
      toast.error(err?.message || "Update failed.");
    } finally {
      setSavingAction(null);
    }
  };

  const activeMeta = adminMeta?.modes?.[selectedMode];
  const hasUnsavedChanges =
    JSON.stringify(draftModes[selectedMode]) !== JSON.stringify(savedModes[selectedMode]) ||
    Number(customIntervalInputs[selectedMode]) !== savedModes[selectedMode].rotationIntervalSeconds;

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white flex items-center gap-2.5">
            <Flame className="text-neon-pink shrink-0" size={28} />
            <span>Running Battles Control</span>
          </h1>
          <p className="text-gray-400 text-xs sm:text-sm mt-1">
            Configure automatic rotation, shuffle, pool limits, and live previews independently for Ludo Classic and 1 Kill / 1 Goti.
          </p>
        </div>

        {/* Header Refresh Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => preview.refreshNow()}
            disabled={preview.refreshing}
            className="px-4 py-2.5 rounded-xl bg-[#14141e] border border-neon-cyan/40 text-neon-cyan hover:bg-neon-cyan/10 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <RefreshCw size={15} className={preview.refreshing ? "animate-spin" : ""} />
            <span>Refresh Genuine Pool</span>
          </button>
          <button
            type="button"
            disabled={Boolean(savingAction)}
            onClick={() => void submitControlAction({ scope: "GLOBAL", action: "REFRESH_SIMULATED" })}
            className="px-4 py-2.5 rounded-xl bg-[#14141e] border border-amber-400/40 text-amber-300 hover:bg-amber-500/10 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <Sparkles size={15} />
            <span>Refresh Simulated Cards</span>
          </button>
        </div>
      </div>

      {/* Global Controls Strip */}
      <div className="glass-card rounded-2xl border border-neon-purple/30 bg-[#14141e] p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <Sliders size={16} className="text-neon-purple" />
              Global Quick Controls (Applies Only When Explicitly Saved)
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Apply current rotation, pool, interval, shuffle &amp; simulated fallback settings to both Classic and 1 Kill, or trigger global rotation resets.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(savingAction)}
              onClick={() => void submitControlAction({ scope: "GLOBAL", action: "RESTART_ROTATION" })}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-gray-200 flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <RefreshCw size={13} /> Restart Rotation (All)
            </button>
            <button
              type="button"
              disabled={Boolean(savingAction)}
              onClick={() => void submitControlAction({ scope: "GLOBAL", action: "RESET_FIRST_SET" })}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-gray-200 flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <RotateCcw size={13} /> Reset to First Set (All)
            </button>
            <button
              type="button"
              disabled={Boolean(savingAction)}
              onClick={() => void submitControlAction({ scope: "GLOBAL", action: "SAVE" })}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-neon-purple to-neon-pink text-white text-xs font-extrabold flex items-center gap-1.5 hover:brightness-110 transition-all shadow-[0_0_15px_rgba(157,78,221,0.35)] disabled:opacity-50"
            >
              {savingAction === "GLOBAL_SAVE" ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Save size={13} />
              )}
              Apply Selected Settings Globally
            </button>
          </div>
        </div>
      </div>

      {/* Independent Mode Selector */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 max-w-2xl">
        <button
          type="button"
          onClick={() => setSelectedMode(GAME_MODES.CLASSIC)}
          className={`p-4 rounded-2xl border-2 text-left transition-all ${
            selectedMode === GAME_MODES.CLASSIC
              ? "border-neon-cyan bg-[#1c2330] shadow-[0_0_20px_rgba(0,245,212,0.2)]"
              : "border-white/10 bg-[#14141e] hover:border-neon-cyan/40"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm sm:text-base font-extrabold text-white">
              <Gamepad2 size={17} className="text-neon-cyan" />
              Ludo Classic
            </span>
            <span className="px-2 py-0.5 rounded-full bg-neon-cyan/15 border border-neon-cyan/40 text-neon-cyan text-[10px] font-bold">
              CLASSIC
            </span>
          </div>
          <p className="text-[11px] text-gray-400 mt-1.5">
            Pool {savedModes.CLASSIC.maxPoolSize} • {savedModes.CLASSIC.cardsPerSet}/set •{" "}
            {savedModes.CLASSIC.rotationIntervalSeconds}s •{" "}
            {savedModes.CLASSIC.autoRotateEnabled ? "Auto" : "Paused"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSelectedMode(GAME_MODES.ONE_KILL)}
          className={`p-4 rounded-2xl border-2 text-left transition-all ${
            selectedMode === GAME_MODES.ONE_KILL
              ? "border-[#B76CFF] bg-[#140E1D] shadow-[0_0_22px_rgba(183,108,255,0.24)]"
              : "border-[#49305F]/60 bg-[#191124]/60 hover:border-[#B76CFF]/60"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm sm:text-base font-extrabold text-white">
              <Flame size={17} className="text-[#B76CFF]" />
              1 Kill / 1 Goti
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#191124] border border-[#B76CFF]/50 text-[#E0B3FF] text-[10px] font-bold">
              ONE_KILL
            </span>
          </div>
          <p className="text-[11px] text-[#A7A0B2] mt-1.5">
            Pool {savedModes.ONE_KILL.maxPoolSize} • {savedModes.ONE_KILL.cardsPerSet}/set •{" "}
            {savedModes.ONE_KILL.rotationIntervalSeconds}s •{" "}
            {savedModes.ONE_KILL.autoRotateEnabled ? "Auto" : "Paused"}
          </p>
        </button>
      </div>

      {loadingConfig ? (
        <div className="glass-card rounded-2xl border border-white/10 p-10 flex items-center justify-center">
          <Loader2 size={28} className="animate-spin text-neon-purple" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Independent Mode Settings Form */}
          <div
            className={`lg:col-span-5 glass-card rounded-2xl border p-5 space-y-5 ${
              isOneKill
                ? "bg-[#140E1D] border-[#49305F]"
                : "bg-[#14141e] border-neon-purple/25"
            }`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-white">
                  {isOneKill ? "1 Kill / 1 Goti Settings" : "Ludo Classic Settings"}
                </h2>
                <p className="text-xs text-gray-400">
                  Saved independently for {selectedMode}.
                </p>
              </div>
              {hasUnsavedChanges && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[10px] font-bold">
                  Unsaved Draft
                </span>
              )}
            </div>

            {/* Automatic Rotation + Shuffle + Simulated Fallback Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  updateDraftField(selectedMode, "autoRotateEnabled", !activeDraft.autoRotateEnabled)
                }
                className={`p-3 rounded-xl border text-left transition-all ${
                  activeDraft.autoRotateEnabled
                    ? "bg-emerald-500/10 border-emerald-400/40 text-emerald-300"
                    : "bg-white/5 border-white/10 text-gray-400"
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span>Auto Rotation</span>
                  {activeDraft.autoRotateEnabled ? <Play size={13} /> : <Pause size={13} />}
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-white mt-1">
                  {activeDraft.autoRotateEnabled ? "Enabled" : "Disabled"}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  updateDraftField(selectedMode, "shuffleEnabled", !activeDraft.shuffleEnabled)
                }
                className={`p-3 rounded-xl border text-left transition-all ${
                  activeDraft.shuffleEnabled
                    ? isOneKill
                      ? "bg-[#B76CFF]/15 border-[#B76CFF]/50 text-[#E0B3FF]"
                      : "bg-neon-cyan/10 border-neon-cyan/40 text-neon-cyan"
                    : "bg-white/5 border-white/10 text-gray-400"
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span>Shuffle</span>
                  <Shuffle size={13} />
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-white mt-1">
                  {activeDraft.shuffleEnabled ? "Enabled" : "Sequential"}
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  updateDraftField(
                    selectedMode,
                    "simulatedFallbackEnabled",
                    !activeDraft.simulatedFallbackEnabled
                  )
                }
                className={`p-3 rounded-xl border text-left transition-all ${
                  activeDraft.simulatedFallbackEnabled
                    ? "bg-amber-500/15 border-amber-400/45 text-amber-300"
                    : "bg-white/5 border-white/10 text-gray-400"
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span>Simulated Fallback</span>
                  <Sparkles size={13} />
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-white mt-1">
                  {activeDraft.simulatedFallbackEnabled ? "Enabled" : "Disabled"}
                </div>
              </button>
            </div>

            {/* Max Pool Size, Cards Per Set & Max Simulated Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1.5">
                  Max Real Pool ({RUNNING_BATTLES_POOL_MIN}–{RUNNING_BATTLES_POOL_MAX})
                </label>
                <input
                  type="number"
                  min={RUNNING_BATTLES_POOL_MIN}
                  max={RUNNING_BATTLES_POOL_MAX}
                  value={activeDraft.maxPoolSize}
                  onChange={(e) =>
                    updateDraftField(selectedMode, "maxPoolSize", Number(e.target.value))
                  }
                  className="w-full rounded-xl bg-[#0a0a0f] border border-white/15 px-3 py-2.5 text-sm font-bold text-white focus:outline-none focus:border-neon-cyan"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1.5">
                  Cards Per Set ({RUNNING_BATTLES_CARDS_MIN}–{RUNNING_BATTLES_CARDS_MAX})
                </label>
                <input
                  type="number"
                  min={RUNNING_BATTLES_CARDS_MIN}
                  max={RUNNING_BATTLES_CARDS_MAX}
                  value={activeDraft.cardsPerSet}
                  onChange={(e) =>
                    updateDraftField(selectedMode, "cardsPerSet", Number(e.target.value))
                  }
                  className="w-full rounded-xl bg-[#0a0a0f] border border-white/15 px-3 py-2.5 text-sm font-bold text-white focus:outline-none focus:border-neon-cyan"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1.5">
                  Max Simulated ({RUNNING_BATTLES_SIM_MIN}–{RUNNING_BATTLES_SIM_MAX})
                </label>
                <input
                  type="number"
                  min={RUNNING_BATTLES_SIM_MIN}
                  max={RUNNING_BATTLES_SIM_MAX}
                  value={activeDraft.maxSimulatedCards}
                  onChange={(e) =>
                    updateDraftField(selectedMode, "maxSimulatedCards", Number(e.target.value))
                  }
                  className="w-full rounded-xl bg-[#0a0a0f] border border-white/15 px-3 py-2.5 text-sm font-bold text-white focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {/* Rotation Interval Presets + Validated Custom */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-gray-300">
                Rotation Interval (Presets or Custom {RUNNING_BATTLES_INTERVAL_MIN}–{RUNNING_BATTLES_INTERVAL_MAX}s)
              </label>
              <div className="flex flex-wrap gap-2">
                {RUNNING_BATTLES_INTERVAL_PRESETS.map((preset) => {
                  const active = activeDraft.rotationIntervalSeconds === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        updateDraftField(selectedMode, "rotationIntervalSeconds", preset);
                        setCustomIntervalInputs((prev) => ({
                          ...prev,
                          [selectedMode]: String(preset),
                        }));
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-extrabold transition-colors ${
                        active
                          ? isOneKill
                            ? "bg-[#B76CFF] border-[#E0B3FF] text-white"
                            : "bg-neon-cyan border-neon-cyan text-black"
                          : "bg-white/5 border-white/10 text-gray-300 hover:bg-white/10"
                      }`}
                    >
                      {preset}s
                    </button>
                  );
                })}

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={RUNNING_BATTLES_INTERVAL_MIN}
                    max={RUNNING_BATTLES_INTERVAL_MAX}
                    value={customIntervalInputs[selectedMode]}
                    onChange={(e) => handleIntervalInput(selectedMode, e.target.value)}
                    placeholder="Custom"
                    aria-label="Custom rotation interval seconds"
                    className="w-24 rounded-lg bg-[#0a0a0f] border border-white/15 px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-neon-cyan"
                  />
                  <span className="text-xs text-gray-400">sec</span>
                </div>
              </div>
            </div>

            {/* Mode Control Actions */}
            <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={Boolean(savingAction)}
                onClick={() =>
                  void submitControlAction({ scope: "MODE", action: "SAVE" })
                }
                className={`flex-1 min-w-[140px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold text-white flex items-center justify-center gap-2 transition-all disabled:opacity-50 ${
                  isOneKill
                    ? "bg-gradient-to-r from-[#7E22CE] to-[#C026D3]"
                    : "bg-gradient-to-r from-neon-purple to-neon-pink"
                }`}
              >
                {savingAction === "MODE_SAVE" ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Save size={15} />
                )}
                Save {isOneKill ? "1 Kill" : "Classic"} Config
              </button>

              <button
                type="button"
                disabled={Boolean(savingAction)}
                onClick={() =>
                  void submitControlAction({ scope: "MODE", action: "RESTART_ROTATION" })
                }
                className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-gray-200 flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw size={13} /> Restart
              </button>

              <button
                type="button"
                disabled={Boolean(savingAction)}
                onClick={() =>
                  void submitControlAction({ scope: "MODE", action: "RESET_FIRST_SET" })
                }
                className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-gray-200 flex items-center gap-1.5 disabled:opacity-50"
              >
                <RotateCcw size={13} /> Set 1
              </button>

              <button
                type="button"
                onClick={() => preview.refreshNow()}
                disabled={preview.refreshing}
                className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-neon-cyan flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw size={13} className={preview.refreshing ? "animate-spin" : ""} /> Refresh Pool
              </button>

              <button
                type="button"
                disabled={Boolean(savingAction)}
                onClick={() =>
                  void submitControlAction({ scope: "MODE", action: "REFRESH_SIMULATED" })
                }
                className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/35 text-xs font-bold text-amber-300 flex items-center gap-1.5 disabled:opacity-50"
              >
                <Sparkles size={13} /> Refresh Simulated
              </button>
            </div>
          </div>

          {/* Right: Live Preview Section */}
          <div className="lg:col-span-7 glass-card rounded-2xl border border-white/10 bg-[#14141e] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap border-b border-white/10 pb-3">
              <div>
                <h2 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
                  Live Preview
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                      isOneKill
                        ? "bg-[#191124] border-[#B76CFF]/45 text-[#E0B3FF]"
                        : "bg-neon-cyan/10 border-neon-cyan/35 text-neon-cyan"
                    }`}
                  >
                    {isOneKill ? "1 Kill / 1 Goti" : "Ludo Classic"}
                  </span>
                </h2>
                <p className="text-xs text-gray-400">
                  Uses the exact same eligibility, simulation fallback &amp; rotation engine as the user dashboard.
                </p>
              </div>
              {preview.totalSets > 1 && (
                <button
                  type="button"
                  onClick={preview.advanceSetManually}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-bold text-gray-200"
                >
                  Next Set →
                </button>
              )}
            </div>

            {/* Required Live Preview Telemetry Grid (All 11 fields) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl bg-[#0a0a0f] border border-white/10 p-3">
                <div className="text-gray-400 font-medium">Selected Game Mode</div>
                <div className="font-extrabold text-white mt-0.5">
                  {isOneKill ? "1 Kill / 1 Goti" : "Ludo Classic"}
                </div>
              </div>
              <div className="rounded-xl bg-[#0a0a0f] border border-white/10 p-3">
                <div className="text-gray-400 font-medium">Genuine Running</div>
                <div className="font-extrabold text-emerald-400 mt-0.5">
                  {preview.genuineCount} match{preview.genuineCount === 1 ? "" : "es"}
                </div>
              </div>
              <div className="rounded-xl bg-[#0a0a0f] border border-white/10 p-3">
                <div className="text-gray-400 font-medium">Simulated Cards</div>
                <div className="font-extrabold text-amber-300 mt-0.5">
                  {preview.simulatedCount} {preview.isUsingSimulated ? "(Active)" : "(Standby)"}
                </div>
              </div>
              <div className="rounded-xl bg-[#0a0a0f] border border-white/10 p-3">
                <div className="text-gray-400 font-medium">Total Visible Cards</div>
                <div className="font-extrabold text-neon-cyan mt-0.5">
                  {preview.visibleCount} cards
                </div>
              </div>
              <div className="rounded-xl bg-[#0a0a0f] border border-white/10 p-3">
                <div className="text-gray-400 font-medium">Current Set &amp; Countdown</div>
                <div className="font-extrabold text-white mt-0.5 flex items-center gap-2">
                  <span>
                    SET {preview.currentSet}/{preview.totalSets}
                  </span>
                  <span className="inline-flex items-center gap-1 text-neon-pink">
                    <Clock size={12} />
                    {activeDraft.autoRotateEnabled
                      ? preview.totalSets > 1
                        ? `${preview.secondsLeft}s`
                        : "1 set"
                      : "Paused"}
                  </span>
                </div>
                {preview.totalSets > 1 && activeDraft.autoRotateEnabled && (
                  <div className="mt-1.5 h-1 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-neon-cyan transition-[width] duration-700"
                      style={{ width: `${preview.progressPercent}%` }}
                    />
                  </div>
                )}
              </div>
              <div className="rounded-xl bg-[#0a0a0f] border border-white/10 p-3">
                <div className="text-gray-400 font-medium">Rotation Status</div>
                <div className="font-extrabold text-white mt-0.5">
                  {activeDraft.autoRotateEnabled ? "Enabled" : "Disabled"}
                </div>
              </div>
              <div className="rounded-xl bg-[#0a0a0f] border border-white/10 p-3">
                <div className="text-gray-400 font-medium">Shuffle Status</div>
                <div className="font-extrabold text-white mt-0.5">
                  {activeDraft.shuffleEnabled ? "Enabled (Shuffled)" : "Disabled (Sequential)"}
                </div>
              </div>
              <div className="rounded-xl bg-[#0a0a0f] border border-white/10 p-3">
                <div className="text-gray-400 font-medium">Simulation Status</div>
                <div className="font-extrabold text-white mt-0.5">
                  {!activeDraft.simulatedFallbackEnabled
                    ? "Disabled"
                    : preview.isUsingSimulated
                      ? "Active (Fallback)"
                      : "Enabled (Standby)"}
                </div>
              </div>
              <div className="rounded-xl bg-[#0a0a0f] border border-white/10 p-3 col-span-2 sm:col-span-1">
                <div className="text-gray-400 font-medium">Last Config Update</div>
                <div className="font-bold text-white mt-0.5 truncate" title={formatIstDateTime(activeMeta?.updatedAt || savedModes[selectedMode].updatedAt)}>
                  {formatIstDateTime(activeMeta?.updatedAt || savedModes[selectedMode].updatedAt)}
                </div>
                <div className="text-[11px] text-gray-400 truncate flex items-center gap-1 mt-0.5">
                  <Users size={10} />
                  {activeMeta?.updatedByName || "Default"}
                  {activeMeta?.updatedByEmail ? ` (${activeMeta.updatedByEmail})` : ""}
                </div>
              </div>
            </div>

            {/* Rendered Cards Preview */}
            {!preview.loaded ? (
              <div className="p-8 flex items-center justify-center">
                <Loader2 size={24} className="animate-spin text-neon-cyan" />
              </div>
            ) : preview.visibleBattles.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[520px] overflow-y-auto pr-1">
                {preview.visibleBattles.map((battle) => (
                  <RunningBattleCard key={battle.id} battle={battle} isOneKill={isOneKill} />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-white/15 p-6 text-center text-xs sm:text-sm text-gray-400">
                No eligible running matches currently active in{" "}
                {isOneKill ? "1 Kill / 1 Goti" : "Ludo Classic"}.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Private Admin Audit History */}
      <div className="glass-card rounded-2xl border border-white/10 bg-[#14141e] p-5 space-y-3">
        <h2 className="text-base font-extrabold text-white flex items-center gap-2">
          <History size={17} className="text-neon-cyan" />
          Configuration Audit History (Admin Only)
        </h2>

        {history.length === 0 ? (
          <p className="text-xs text-gray-400">No configuration changes recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-gray-400 border-b border-white/10">
                <tr>
                  <th className="py-2 pr-4">Time (IST)</th>
                  <th className="py-2 pr-4">Admin</th>
                  <th className="py-2 pr-4">Action</th>
                  <th className="py-2 pr-4">Modes</th>
                  <th className="py-2">Applied Settings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-gray-200">
                {history.map((entry) => {
                  const modesList = Array.isArray(entry.targetModes)
                    ? entry.targetModes
                    : [];
                  const firstMode = modesList[0] as GameMode | undefined;
                  const cfg = firstMode ? entry.nextModes?.[firstMode] : null;
                  return (
                    <tr key={entry.id}>
                      <td className="py-2.5 pr-4 whitespace-nowrap text-gray-400">
                        {formatIstDateTime(entry.createdAt)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="font-bold text-white">{entry.adminName || "Admin"}</div>
                        <div className="text-[11px] text-gray-400">
                          {entry.adminEmail || entry.adminId}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 font-bold text-neon-cyan">{entry.action}</td>
                      <td className="py-2.5 pr-4">{modesList.join(", ")}</td>
                      <td className="py-2.5 text-gray-300">
                        {cfg
                          ? `Pool ${cfg.maxPoolSize}, ${cfg.cardsPerSet}/set, ${cfg.rotationIntervalSeconds}s, ${
                              cfg.autoRotateEnabled ? "Auto" : "Paused"
                            }, ${cfg.shuffleEnabled ? "Shuffle" : "Sequential"}`
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
