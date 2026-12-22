"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { collection, doc, limit, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import { useAuth } from "@/providers/AuthProvider";
import { useSettings } from "@/providers/SettingsProvider";
import { GameMode, normalizeGameMode } from "@/lib/matches/constants";
import {
  DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS,
  LIVE_MATCHES_COLLECTION,
  RUNNING_BATTLES_SETTINGS_COLLECTION,
  RUNNING_BATTLES_SETTINGS_DOC_ID,
  RunningBattleSummary,
  RunningBattlesModeConfig,
  RunningBattlesPublicSettings,
  getRunningBattleSetWindow,
  mergeAndCapRunningBattles,
  sanitizeRunningBattlesPublicSettings,
  shuffleRunningBattlePool,
} from "@/lib/matches/runningBattles";
import { generateSimulatedRunningBattles } from "@/lib/matches/simulatedBattles";
import { FeeConfig } from "@/lib/utils/fee";

interface ModeRotationState {
  setIndex: number;
  secondsLeft: number;
  orderedIds: string[];
  lastVisibleIds: string[];
  epochSeen: number;
  resetSeen: number;
  simRefreshSeen: number;
  shuffleSeen: boolean;
  intervalSeen: number;
  usingSimSeen: boolean;
}

function makeInitialModeRotationState(
  cfg: RunningBattlesModeConfig
): ModeRotationState {
  return {
    setIndex: 0,
    secondsLeft: cfg.rotationIntervalSeconds,
    orderedIds: [],
    lastVisibleIds: [],
    epochSeen: cfg.rotationEpoch,
    resetSeen: cfg.resetCounter,
    simRefreshSeen: cfg.simulatedRefreshCounter,
    shuffleSeen: cfg.shuffleEnabled,
    intervalSeen: cfg.rotationIntervalSeconds,
    usingSimSeen: false,
  };
}

export function useRunningBattlesPool(options: {
  gameMode: GameMode;
  overrideModeConfig?: RunningBattlesModeConfig | null;
}) {
  const { user } = useAuth();
  const { platformSettings } = useSettings();
  const activeMode = normalizeGameMode(options.gameMode);

  const [publicSettings, setPublicSettings] = useState<RunningBattlesPublicSettings>(
    DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS
  );
  const [apiBattlesByMode, setApiBattlesByMode] = useState<
    Record<GameMode, RunningBattleSummary[]>
  >({
    CLASSIC: [],
    ONE_KILL: [],
  });
  const [liveDocsByMode, setLiveDocsByMode] = useState<
    Record<GameMode, Array<Record<string, any>>>
  >({
    CLASSIC: [],
    ONE_KILL: [],
  });
  const [loadedByMode, setLoadedByMode] = useState<Record<GameMode, boolean>>({
    CLASSIC: false,
    ONE_KILL: false,
  });
  const [errorByMode, setErrorByMode] = useState<Record<GameMode, string | null>>({
    CLASSIC: null,
    ONE_KILL: null,
  });
  const [apiFeeConfig, setApiFeeConfig] = useState<Partial<FeeConfig> | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [localSimSeedOffset, setLocalSimSeedOffset] = useState<Record<GameMode, number>>({
    CLASSIC: 0,
    ONE_KILL: 0,
  });
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === "undefined" ? true : document.visibilityState === "visible"
  );
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? false : navigator.onLine === false
  );

  const effectiveConfig = useMemo<RunningBattlesModeConfig>(() => {
    if (options.overrideModeConfig) return options.overrideModeConfig;
    return publicSettings.modes[activeMode];
  }, [options.overrideModeConfig, publicSettings.modes, activeMode]);

  const rotationMapRef = useRef<Record<GameMode, ModeRotationState>>({
    CLASSIC: makeInitialModeRotationState(DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS.modes.CLASSIC),
    ONE_KILL: makeInitialModeRotationState(DEFAULT_RUNNING_BATTLES_PUBLIC_SETTINGS.modes.ONE_KILL),
  });
  const configByModeRef = useRef(publicSettings.modes);
  configByModeRef.current = publicSettings.modes;
  const [rotationTickVersion, setRotationTickVersion] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Real-time listener on safe public rendering config (settings/runningBattles)
  useEffect(() => {
    if (!user || !db) return;
    const settingsRef = doc(
      db,
      RUNNING_BATTLES_SETTINGS_COLLECTION,
      RUNNING_BATTLES_SETTINGS_DOC_ID
    );
    const unsub = onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          setPublicSettings(sanitizeRunningBattlesPublicSettings(snap.data()));
        }
      },
      () => {
        // Fallback to API config silently
      }
    );
    return () => unsub();
  }, [user]);

  const overridePoolSize = options.overrideModeConfig?.maxPoolSize ?? null;
  const fetchRunningPool = useCallback(
    async (targetMode: GameMode = activeMode) => {
      if (!user) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setIsOffline(true);
        setLoadedByMode((prev) => (prev[targetMode] ? prev : { ...prev, [targetMode]: true }));
        return;
      }
      try {
        setRefreshing(true);
        const token = await user.getIdToken();
        const poolLimit =
          overridePoolSize !== null && targetMode === activeMode
            ? overridePoolSize
            : configByModeRef.current[targetMode].maxPoolSize;

        const res = await fetch(
          `/api/battles/running?gameMode=${encodeURIComponent(targetMode)}&poolLimit=${poolLimit}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          }
        );
        if (!res.ok) {
          const errPayload = await res.json().catch(() => ({}));
          setErrorByMode((prev) => ({
            ...prev,
            [targetMode]: errPayload.error || "Unable to load running battles.",
          }));
          return;
        }
        const data = await res.json();
        setErrorByMode((prev) => (prev[targetMode] ? { ...prev, [targetMode]: null } : prev));
        if (data.feeConfig) {
          setApiFeeConfig(data.feeConfig);
        }
        if (data.gameMode === targetMode) {
          if (data.config && overridePoolSize === null) {
            const nextCfg = sanitizeRunningBattlesPublicSettings({
              modes: { [targetMode]: data.config },
            }).modes[targetMode];
            const prevCfg = configByModeRef.current[targetMode];
            if (JSON.stringify(prevCfg) !== JSON.stringify(nextCfg)) {
              setPublicSettings((prev) => ({
                ...prev,
                modes: {
                  ...prev.modes,
                  [targetMode]: nextCfg,
                },
              }));
            }
          }
          if (Array.isArray(data.battles)) {
            setApiBattlesByMode((prev) => {
              const prevList = prev[targetMode] || [];
              const nextList = data.battles as RunningBattleSummary[];
              const same =
                prevList.length === nextList.length &&
                prevList.every(
                  (b, idx) =>
                    b.id === nextList[idx].id &&
                    b.badgeStatus === nextList[idx].badgeStatus &&
                    b.updatedAt === nextList[idx].updatedAt
                );
              if (same) return prev;
              return {
                ...prev,
                [targetMode]: nextList,
              };
            });
          }
        }
      } catch {
        setErrorByMode((prev) => ({
          ...prev,
          [targetMode]: "Network issue refreshing running battles.",
        }));
      } finally {
        setLoadedByMode((prev) => (prev[targetMode] ? prev : { ...prev, [targetMode]: true }));
        setRefreshing(false);
      }
    },
    [user, activeMode, overridePoolSize]
  );

  // Track visibility & immediately refresh genuine matches when page becomes active
  useEffect(() => {
    if (typeof document === "undefined") return;
    const handleVisibility = () => {
      const visible = document.visibilityState === "visible";
      setIsPageVisible(visible);
      if (visible && user) {
        void fetchRunningPool(activeMode);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [user, activeMode, fetchRunningPool]);

  // Real-time listener on `liveMatches` scoped strictly to activeMode + periodic refresh while visible
  useEffect(() => {
    if (!user) return;
    let active = true;
    void fetchRunningPool(activeMode);

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (active) void fetchRunningPool(activeMode);
      }, 250);
    };

    let unsubLive: (() => void) | undefined;
    if (db) {
      unsubLive = onSnapshot(
        query(
          collection(db, LIVE_MATCHES_COLLECTION),
          where("gameMode", "==", activeMode),
          limit(effectiveConfig.maxPoolSize)
        ),
        (snap) => {
          const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
          setLiveDocsByMode((prev) => ({ ...prev, [activeMode]: items }));
          setLoadedByMode((prev) => ({ ...prev, [activeMode]: true }));
          scheduleRefresh();
        },
        () => {
          scheduleRefresh();
        }
      );
    }

    const pollInterval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void fetchRunningPool(activeMode);
      }
    }, 10_000);

    return () => {
      active = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (unsubLive) unsubLive();
      clearInterval(pollInterval);
    };
  }, [user, activeMode, effectiveConfig.maxPoolSize, fetchRunningPool]);

  const effectiveFeeConfig = apiFeeConfig || platformSettings?.feeConfig;

  const genuinePool = useMemo(() => {
    return mergeAndCapRunningBattles(
      apiBattlesByMode[activeMode] || [],
      liveDocsByMode[activeMode] || [],
      {
        gameMode: activeMode,
        feeConfig: effectiveFeeConfig,
        limit: effectiveConfig.maxPoolSize,
      }
    );
  }, [apiBattlesByMode, liveDocsByMode, activeMode, effectiveFeeConfig, effectiveConfig.maxPoolSize]);

  const isUsingSimulated =
    genuinePool.length === 0 && effectiveConfig.simulatedFallbackEnabled;

  const simulatedPool = useMemo(() => {
    if (!isUsingSimulated) return [];
    return generateSimulatedRunningBattles({
      gameMode: activeMode,
      count: effectiveConfig.maxSimulatedCards,
      seed: effectiveConfig.simulatedRefreshCounter + (localSimSeedOffset[activeMode] || 0),
      feeConfig: effectiveFeeConfig,
    });
  }, [
    isUsingSimulated,
    activeMode,
    effectiveConfig.maxSimulatedCards,
    effectiveConfig.simulatedRefreshCounter,
    localSimSeedOffset,
    effectiveFeeConfig,
  ]);

  const activePool = isUsingSimulated ? simulatedPool : genuinePool;
  const activePoolRef = useRef<RunningBattleSummary[]>(activePool);
  activePoolRef.current = activePool;
  const canRotate = activePool.length > effectiveConfig.cardsPerSet;

  // Synchronize per-mode rotation state when config, pool membership, simulation switch, or epoch changes
  useEffect(() => {
    const state = rotationMapRef.current[activeMode];
    const poolMap = new Map(activePool.map((b) => [b.id, b]));
    let changed = false;

    const switchedRealVsSim = state.usingSimSeen !== isUsingSimulated;
    const epochChanged =
      state.epochSeen !== effectiveConfig.rotationEpoch ||
      state.resetSeen !== effectiveConfig.resetCounter ||
      state.simRefreshSeen !== effectiveConfig.simulatedRefreshCounter;

    if (switchedRealVsSim || epochChanged) {
      const nextOrdered = effectiveConfig.shuffleEnabled
        ? shuffleRunningBattlePool(activePool, {
            cardsPerSet: effectiveConfig.cardsPerSet,
            prevVisibleIds: state.lastVisibleIds,
          })
        : activePool;
      rotationMapRef.current[activeMode] = {
        setIndex: 0,
        secondsLeft: effectiveConfig.rotationIntervalSeconds,
        orderedIds: nextOrdered.map((b) => b.id),
        lastVisibleIds: state.lastVisibleIds,
        epochSeen: effectiveConfig.rotationEpoch,
        resetSeen: effectiveConfig.resetCounter,
        simRefreshSeen: effectiveConfig.simulatedRefreshCounter,
        shuffleSeen: effectiveConfig.shuffleEnabled,
        intervalSeen: effectiveConfig.rotationIntervalSeconds,
        usingSimSeen: isUsingSimulated,
      };
      setRotationTickVersion((v) => v + 1);
      return;
    }

    if (state.intervalSeen !== effectiveConfig.rotationIntervalSeconds) {
      state.intervalSeen = effectiveConfig.rotationIntervalSeconds;
      state.secondsLeft = Math.min(state.secondsLeft, effectiveConfig.rotationIntervalSeconds);
      if (state.secondsLeft <= 0) state.secondsLeft = effectiveConfig.rotationIntervalSeconds;
      changed = true;
    }

    if (state.shuffleSeen !== effectiveConfig.shuffleEnabled) {
      state.shuffleSeen = effectiveConfig.shuffleEnabled;
      const nextOrdered = effectiveConfig.shuffleEnabled
        ? shuffleRunningBattlePool(activePool, {
            cardsPerSet: effectiveConfig.cardsPerSet,
            prevVisibleIds: state.lastVisibleIds,
          })
        : activePool;
      state.orderedIds = nextOrdered.map((b) => b.id);
      state.setIndex = 0;
      changed = true;
    }

    const keptIds = state.orderedIds.filter((id) => poolMap.has(id));
    const keptSet = new Set(keptIds);
    const addedItems = activePool.filter((b) => !keptSet.has(b.id));

    if (state.orderedIds.length === 0 && activePool.length > 0) {
      const initialOrdered = effectiveConfig.shuffleEnabled
        ? shuffleRunningBattlePool(activePool, {
            cardsPerSet: effectiveConfig.cardsPerSet,
          })
        : activePool;
      state.orderedIds = initialOrdered.map((b) => b.id);
      changed = true;
    } else if (addedItems.length > 0 || keptIds.length !== state.orderedIds.length) {
      state.orderedIds = [...addedItems.map((b) => b.id), ...keptIds];
      const totalSets = Math.max(
        1,
        Math.ceil(state.orderedIds.length / Math.max(1, effectiveConfig.cardsPerSet))
      );
      if (state.setIndex >= totalSets) state.setIndex = 0;
      changed = true;
    }

    if (changed) {
      setRotationTickVersion((v) => v + 1);
    }
  }, [activeMode, activePool, effectiveConfig, isUsingSimulated]);

  // Independent 1-second rotation timer (paused automatically when tab is hidden or disabled)
  useEffect(() => {
    if (!effectiveConfig.autoRotateEnabled || !isPageVisible || !canRotate) return;

    const timer = setInterval(() => {
      const state = rotationMapRef.current[activeMode];
      const pool = activePoolRef.current;
      if (!state || pool.length <= effectiveConfig.cardsPerSet) return;

      const nextSeconds = state.secondsLeft - 1;
      if (nextSeconds > 0) {
        state.secondsLeft = nextSeconds;
        setRotationTickVersion((v) => v + 1);
        return;
      }

      const totalSets = Math.max(
        1,
        Math.ceil(pool.length / Math.max(1, effectiveConfig.cardsPerSet))
      );
      const nextSetIndex = totalSets > 1 ? (state.setIndex + 1) % totalSets : 0;

      if (nextSetIndex === 0 && effectiveConfig.shuffleEnabled && totalSets > 1) {
        const reshuffled = shuffleRunningBattlePool(pool, {
          cardsPerSet: effectiveConfig.cardsPerSet,
          prevVisibleIds: state.lastVisibleIds,
        });
        state.orderedIds = reshuffled.map((b) => b.id);
      } else if (!effectiveConfig.shuffleEnabled) {
        state.orderedIds = pool.map((b) => b.id);
      }

      state.setIndex = nextSetIndex;
      state.secondsLeft = effectiveConfig.rotationIntervalSeconds;
      setRotationTickVersion((v) => v + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [
    activeMode,
    canRotate,
    effectiveConfig.autoRotateEnabled,
    effectiveConfig.cardsPerSet,
    effectiveConfig.rotationIntervalSeconds,
    effectiveConfig.shuffleEnabled,
    isPageVisible,
  ]);

  const orderedPool = useMemo(() => {
    void rotationTickVersion;
    const state = rotationMapRef.current[activeMode];
    if (!effectiveConfig.shuffleEnabled) return activePool;
    const poolMap = new Map(activePool.map((b) => [b.id, b]));
    const ordered: RunningBattleSummary[] = [];
    const seen = new Set<string>();
    for (const id of state.orderedIds) {
      const item = poolMap.get(id);
      if (item && !seen.has(id)) {
        ordered.push(item);
        seen.add(id);
      }
    }
    for (const item of activePool) {
      if (!seen.has(item.id)) {
        ordered.push(item);
        seen.add(item.id);
      }
    }
    return ordered;
  }, [activeMode, activePool, effectiveConfig.shuffleEnabled, rotationTickVersion]);

  const { totalSets, currentSetIndex, visibleBattles } = useMemo(() => {
    void rotationTickVersion;
    const state = rotationMapRef.current[activeMode];
    const windowRes = getRunningBattleSetWindow(
      orderedPool,
      state.setIndex,
      effectiveConfig.cardsPerSet
    );
    state.lastVisibleIds = windowRes.visibleBattles.map((b) => b.id);
    return windowRes;
  }, [activeMode, orderedPool, effectiveConfig.cardsPerSet, rotationTickVersion]);

  const currentSecondsLeft = (() => {
    void rotationTickVersion;
    return rotationMapRef.current[activeMode]?.secondsLeft ?? effectiveConfig.rotationIntervalSeconds;
  })();

  const progressPercent = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (currentSecondsLeft / Math.max(1, effectiveConfig.rotationIntervalSeconds)) * 100
      )
    )
  );

  const refreshNow = useCallback(() => {
    void fetchRunningPool(activeMode);
  }, [activeMode, fetchRunningPool]);

  const refreshSimulatedLocal = useCallback(() => {
    setLocalSimSeedOffset((prev) => ({
      ...prev,
      [activeMode]: (prev[activeMode] || 0) + 1,
    }));
    const state = rotationMapRef.current[activeMode];
    if (state) {
      state.setIndex = 0;
      state.secondsLeft = effectiveConfig.rotationIntervalSeconds;
    }
    setRotationTickVersion((v) => v + 1);
  }, [activeMode, effectiveConfig.rotationIntervalSeconds]);

  const advanceSetManually = useCallback(() => {
    const state = rotationMapRef.current[activeMode];
    const pool = activePoolRef.current;
    const total = Math.max(
      1,
      Math.ceil(pool.length / Math.max(1, effectiveConfig.cardsPerSet))
    );
    if (total <= 1) return;
    const nextIdx = (state.setIndex + 1) % total;
    if (nextIdx === 0 && effectiveConfig.shuffleEnabled) {
      const reshuffled = shuffleRunningBattlePool(pool, {
        cardsPerSet: effectiveConfig.cardsPerSet,
        prevVisibleIds: state.lastVisibleIds,
      });
      state.orderedIds = reshuffled.map((b) => b.id);
    }
    state.setIndex = nextIdx;
    state.secondsLeft = effectiveConfig.rotationIntervalSeconds;
    setRotationTickVersion((v) => v + 1);
  }, [activeMode, effectiveConfig]);

  return {
    activeMode,
    config: effectiveConfig,
    genuinePool,
    simulatedPool,
    eligiblePool: activePool,
    visibleBattles,
    genuineCount: genuinePool.length,
    simulatedCount: isUsingSimulated ? simulatedPool.length : 0,
    totalEligible: genuinePool.length,
    visibleCount: visibleBattles.length,
    isUsingSimulated,
    currentSet: currentSetIndex + 1,
    totalSets,
    secondsLeft: currentSecondsLeft,
    progressPercent,
    isPageVisible,
    isOffline,
    error: errorByMode[activeMode],
    loaded: Boolean(loadedByMode[activeMode]),
    refreshing,
    refreshNow,
    refreshSimulatedLocal,
    advanceSetManually,
  };
}
