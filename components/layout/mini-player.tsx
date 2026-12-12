// konbi: five small bars for what plays (lib/plugin-sandbox/mini-player.ts), in the
// notification bell's place. A click pauses it and goes to the player.

"use client";

import { useSyncExternalStore } from "react";
import { miniPlayer, pauseMiniPlayer, subscribeMiniPlayer, type MiniPlayerState } from "@/lib/plugin-sandbox/mini-player";
import { requestPageNavigation } from "@/lib/plugin-sandbox/page-navigation";
import { cn } from "@/lib/utils";

export function useMiniPlayer(): MiniPlayerState | null {
  return useSyncExternalStore(subscribeMiniPlayer, miniPlayer, () => null);
}

export const BARS = 5;

/** The bars' heights in a 28 x 18 screen, from the plugin's levels (0..1); low when there are none. */
export function barHeights(levels: number[]): number[] {
  return Array.from({ length: BARS }, (_, i) => Math.round(Math.max(3, Math.abs(levels[i] ?? 0) * 18) * 10) / 10);
}

export function MiniPlayer({ player, className }: { player: MiniPlayerState; className?: string }) {
  const label = player.playing ? player.title : `${player.title} (⏸)`;
  return (
    <button
      type="button"
      data-testid="mini-player"
      data-playing={player.playing || undefined}
      onClick={() => { pauseMiniPlayer(); requestPageNavigation(player.pluginId, player.page, player.path); }}
      title={label}
      aria-label={label}
      className={cn("flex items-center justify-center rounded-md transition-colors hover:bg-muted", player.playing ? "text-primary" : "text-muted-foreground", className)}
    >
      <svg width="28" height="18" viewBox="0 0 28 18" fill="currentColor" aria-hidden="true">
        {barHeights(player.wave).map((height, i) => <rect key={i} x={i * 6} y={18 - height} width="4" height={height} rx="1.5" />)}
      </svg>
    </button>
  );
}
