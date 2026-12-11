// konbi: the small oscilloscope of what plays (lib/plugin-sandbox/mini-player.ts), in the
// notification bell's place. A click goes to the player.

"use client";

import { useSyncExternalStore } from "react";
import { miniPlayer, subscribeMiniPlayer, type MiniPlayerState } from "@/lib/plugin-sandbox/mini-player";
import { requestPageNavigation } from "@/lib/plugin-sandbox/page-navigation";
import { cn } from "@/lib/utils";

export function useMiniPlayer(): MiniPlayerState | null {
  return useSyncExternalStore(subscribeMiniPlayer, miniPlayer, () => null);
}

/** The wave as a line across a 28 x 18 screen; flat when there is nothing to draw. */
export function wavePoints(wave: number[]): string {
  const samples = wave.length > 1 ? wave : [0, 0];
  return samples.map((v, i) => `${((i / (samples.length - 1)) * 28).toFixed(1)},${(9 - v * 8).toFixed(1)}`).join(" ");
}

export function MiniPlayer({ player, className }: { player: MiniPlayerState; className?: string }) {
  const label = player.playing ? player.title : `${player.title} (⏸)`;
  return (
    <button
      type="button"
      data-testid="mini-player"
      data-playing={player.playing || undefined}
      onClick={() => requestPageNavigation(player.pluginId, player.page, player.path)}
      title={label}
      aria-label={label}
      className={cn("flex items-center justify-center rounded-md transition-colors hover:bg-muted", player.playing ? "text-primary" : "text-muted-foreground", className)}
    >
      <svg width="28" height="18" viewBox="0 0 28 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
        <polyline points={wavePoints(player.wave)} />
      </svg>
    </button>
  );
}
