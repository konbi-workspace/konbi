"use client";

// konbi: a plugin's idle glyph (lib/plugin-sandbox/idle-glyph.ts): its icon and its text,
// taking turns. Without motion for those who ask for none: it still changes, without fading.
import { useEffect, useState, useSyncExternalStore } from "react";
import { iconForName, Puzzle } from "@/components/icons";
import { idleGlyph, subscribeIdleGlyph, type IdleGlyph } from "@/lib/plugin-sandbox/idle-glyph";

const TURN_MS = 4000;

export function useIdleGlyph(): IdleGlyph | null {
  return useSyncExternalStore(subscribeIdleGlyph, idleGlyph, () => null);
}

export function IdleGlyphFace({ glyph, iconClassName }: { glyph: IdleGlyph; iconClassName: string }) {
  const [asText, setAsText] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setAsText((v) => !v), TURN_MS);
    return () => clearInterval(timer);
  }, []);
  const Icon = iconForName(glyph.icon) ?? Puzzle;
  return (
    <span data-idle-glyph="" aria-hidden="true" className="grid place-items-center">
      {asText
        ? <span className="text-xs font-semibold tabular-nums">{glyph.text}</span>
        : <Icon className={iconClassName} />}
    </span>
  );
}
