"use client";

import { GameMode } from "@/lib/matches/constants";
import { RunningBattlesFeed } from "./LiveBattleSystem";

export default function BattlesArenaPanel({ gameMode }: { gameMode: GameMode }) {
  return <RunningBattlesFeed gameMode={gameMode} showDemoWhenEmpty={false} />;
}
