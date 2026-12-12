"use client";

// konbi: a plugin's idle glyph (lib/plugin-sandbox/idle-glyph.ts): its icon over its text.
import { useSyncExternalStore } from "react";
import { iconForName, Puzzle } from "@/components/icons";
import { idleGlyph, subscribeIdleGlyph, type IdleGlyph } from "@/lib/plugin-sandbox/idle-glyph";

export function useIdleGlyph(): IdleGlyph | null {
  return useSyncExternalStore(subscribeIdleGlyph, idleGlyph, () => null);
}

export function IdleGlyphFace({ glyph }: { glyph: IdleGlyph }) {
  const Icon = iconForName(glyph.icon) ?? Puzzle;
  return (
    <span data-idle-glyph="" aria-hidden="true" className="flex flex-col items-center gap-0.5">
      <Icon className="w-[18px] h-[18px]" />
      <span className="text-[0.625rem] font-semibold leading-none tabular-nums">{glyph.text}</span>
    </span>
  );
}
