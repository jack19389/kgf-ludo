'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { GAME_MODES, GameMode, isValidGameMode, normalizeGameMode } from '@/lib/matches/constants';

interface GameModeContextValue {
  gameMode: GameMode;
  setGameMode: (mode: GameMode) => void;
  isOneKillMode: boolean;
  isClassicMode: boolean;
  themeClass: string;
}

const STORAGE_KEY = 'kgf_ludo_active_game_mode';

const GameModeContext = createContext<GameModeContextValue>({
  gameMode: GAME_MODES.CLASSIC,
  setGameMode: () => {},
  isOneKillMode: false,
  isClassicMode: true,
  themeClass: 'ludo-classic-theme',
});

export function GameModeProvider({ children }: { children: React.ReactNode }) {
  const [gameMode, setGameModeState] = useState<GameMode>(GAME_MODES.CLASSIC);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlMode = params.get('mode');
      if (isValidGameMode(urlMode)) {
        setGameModeState(urlMode);
        window.localStorage.setItem(STORAGE_KEY, urlMode);
        return;
      }
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (isValidGameMode(saved)) {
        setGameModeState(saved);
      }
    } catch {
      // Ignore storage/URL access restrictions
    }
  }, []);

  const setGameMode = useCallback((mode: GameMode) => {
    const normalized = isValidGameMode(mode) ? mode : normalizeGameMode(mode);
    setGameModeState(normalized);
    try {
      window.localStorage.setItem(STORAGE_KEY, normalized);
      const url = new URL(window.location.href);
      if (url.searchParams.has('mode')) {
        url.searchParams.set('mode', normalized);
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // Ignore storage/history access restrictions
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (gameMode === GAME_MODES.ONE_KILL) {
      root.classList.remove('ludo-classic-theme');
      root.classList.add('ludo-1kill-theme', 'ludo-one-kill-theme');
      root.dataset.gameMode = GAME_MODES.ONE_KILL;
    } else {
      root.classList.remove('ludo-1kill-theme', 'ludo-one-kill-theme');
      root.classList.add('ludo-classic-theme');
      root.dataset.gameMode = GAME_MODES.CLASSIC;
    }
  }, [gameMode]);

  const isOneKillMode = gameMode === GAME_MODES.ONE_KILL;

  const contextValue = useMemo(
    () => ({
      gameMode,
      setGameMode,
      isOneKillMode,
      isClassicMode: !isOneKillMode,
      themeClass: isOneKillMode
        ? 'ludo-1kill-theme ludo-one-kill-theme'
        : 'ludo-classic-theme',
    }),
    [gameMode, setGameMode, isOneKillMode]
  );

  return (
    <GameModeContext.Provider value={contextValue}>
      {children}
    </GameModeContext.Provider>
  );
}

export function useGameMode() {
  return useContext(GameModeContext);
}
