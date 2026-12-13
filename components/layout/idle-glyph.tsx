"use client";

// konbi: a plugin's idle glyph (lib/plugin-sandbox/idle-glyph.ts): its icon over its text.
import { useSyncExternalStore } from "react";
import { iconForName, Puzzle } from "@/components/icons";
import { idleGlyph, subscribeIdleGlyph, type IdleGlyph } from "@/lib/plugin-sandbox/idle-glyph";

export function useIdleGlyph(): IdleGlyph | null {
  return useSyncExternalStore(subscribeIdleGlyph, idleGlyph, () => null);
}

/** `beside`: icon and text on one line, for a button that has its name under it. */
export function IdleGlyphFace({ glyph, beside = false }: { glyph: IdleGlyph; beside?: boolean }) {
  const Icon = iconForName(glyph.icon) ?? Puzzle;
  return (
    <span data-idle-glyph="" aria-hidden="true" className={beside ? "flex h-5 items-center gap-0.5" : "flex flex-col items-center gap-0.5"}>
      <Icon className={beside ? "w-4 h-4" : "w-[18px] h-[18px]"} />
      <span className="text-[0.625rem] font-semibold leading-none tabular-nums">{glyph.text}</span>
    </span>
  );
}
