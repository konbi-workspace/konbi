"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { MicOff, Pin, PinOff, SignalLow } from "@/components/icons";
import { Avatar } from "@/components/ui/avatar";
import { IconButton } from "@/components/ui/icon-button";
import { setExpanded, useCallStore } from "@/lib/calls/controller";
import type { CallPerson, CallSnapshot, CallVideo } from "@/lib/calls/types";
import { cn } from "@/lib/utils";
import { Video } from "./video";

export interface Tile {
  key: string;
  person: CallPerson;
  video: CallVideo | null;
  screen: boolean;
}

/** Shared screens first, then people with a camera, then the others. */
export function callTiles(snapshot: CallSnapshot): Tile[] {
  const byId = new Map(snapshot.people.map((p) => [p.id, p]));
  const screens: Tile[] = [];
  for (const video of snapshot.videos) {
    const person = byId.get(video.personId);
    if (person && video.source === "screen") screens.push({ key: video.key, person, video, screen: true });
  }
  const people = snapshot.people.map((person): Tile => ({
    key: person.id,
    person,
    video: snapshot.videos.find((v) => v.personId === person.id && v.source === "camera") ?? null,
    screen: false,
  }));
  return [...screens, ...people.filter((t) => t.video), ...people.filter((t) => !t.video)];
}

/** The tile shown large: the one chosen, else another's shared screen, else none. */
export function featuredTile(tiles: Tile[], pinned: string | null): Tile | null {
  if (tiles.length < 2) return null;
  return tiles.find((t) => t.key === pinned) ?? tiles.find((t) => t.screen && !t.person.self) ?? null;
}

const columns = (n: number) => (n <= 1 ? "grid-cols-1" : n <= 4 ? "grid-cols-1 sm:grid-cols-2" : n <= 9 ? "grid-cols-2 lg:grid-cols-3" : "grid-cols-2 lg:grid-cols-4");

function TileView({ tile, small = false, pinned, onPin }: { tile: Tile; small?: boolean; pinned: boolean; onPin: (() => void) | null }) {
  const t = useTranslations("calls");
  const { person, video, screen } = tile;
  const name = screen
    ? (person.self ? t("your_screen") : t("screen_of", { name: person.name }))
    : person.self ? t("you_named", { name: person.name }) : person.name;
  const weak = person.quality === "poor" || person.quality === "lost";
  return (
    <li
      data-testid="call-tile"
      data-person={person.name}
      data-kind={screen ? "screen" : video ? "camera" : "voice"}
      className={cn(
        "group relative flex min-h-0 items-center justify-center overflow-hidden rounded-lg border bg-muted",
        person.speaking && !screen ? "border-primary ring-2 ring-primary" : "border-border",
        small && "aspect-video h-full shrink-0",
      )}
    >
      {video ? (
        // One's own shared screen would show itself inside itself.
        screen && person.self ? <span className="px-3 text-center text-sm text-muted-foreground">{t("sharing_screen")}</span>
          : <Video track={video.track} label={name} fit={screen ? "contain" : "cover"} mirrored={person.self && !screen} />
      ) : (
        <Avatar name={person.name} size={small ? "md" : "lg"} className={cn(!small && "scale-150")} disableImages disableFavicon />
      )}
      <div className="absolute bottom-1.5 start-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1.5 rounded-md bg-background/85 px-2 py-0.5 text-xs text-foreground">
        {!screen && !person.microphone && <MicOff className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={t("muted")} />}
        <span className="truncate">{name}</span>
        {weak && <SignalLow className="h-3.5 w-3.5 shrink-0 text-warning" aria-label={t(person.quality === "lost" ? "lost_connection" : "poor_connection")} />}
      </div>
      {onPin && (
        <IconButton
          size="icon-sm"
          label={t(pinned ? "unpin" : "pin", { name })}
          onClick={onPin}
          className="absolute end-1.5 top-1.5 bg-background/85 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
        >
          {pinned ? <PinOff /> : <Pin />}
        </IconButton>
      )}
    </li>
  );
}

/** Where the app's rail ends: the rail stays in reach beside the call. */
function useRail(shown: boolean): { insetInlineStart: number } {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!shown) return;
    const measure = () => {
      const rail = document.querySelector("[data-window-rail]")?.getBoundingClientRect();
      if (!rail || rail.width === 0 || rail.width > 120) { setWidth(0); return; }
      setWidth(document.documentElement.dir === "rtl" ? window.innerWidth - rail.left : rail.right);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [shown]);
  return { insetInlineStart: width };
}

export function CallStage() {
  const t = useTranslations("calls");
  const title = useCallStore((s) => s.call?.title);
  const snapshot = useCallStore((s) => s.snapshot);
  const expanded = useCallStore((s) => s.expanded);
  const [pinned, setPinned] = useState<string | null>(null);
  const shown = !!title && !!snapshot && expanded;
  const rail = useRail(shown);
  const pathname = usePathname();

  // Going to another page shows it.
  const [at, setAt] = useState(pathname);
  useEffect(() => {
    if (pathname === at) return;
    setAt(pathname);
    if (useCallStore.getState().expanded) setExpanded(false);
  }, [pathname, at]);

  useEffect(() => {
    if (!shown) return;
    const onKey = (event: KeyboardEvent) => {
      // A dialog above answers its own Escape.
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector('[role="dialog"][aria-modal="true"]')) setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown]);

  if (!shown) return null;
  const tiles = callTiles(snapshot);
  const featured = featuredTile(tiles, pinned);
  const others = featured ? tiles.filter((tile) => tile.key !== featured.key) : tiles;
  const view = (tile: Tile, small = false) => (
    <TileView
      key={tile.key}
      tile={tile}
      small={small}
      pinned={pinned === tile.key}
      onPin={tiles.length > 1 ? () => setPinned(pinned === tile.key ? null : tile.key) : null}
    />
  );

  return (
    <div
      role="dialog"
      aria-label={title}
      data-testid="call-stage"
      style={rail}
      className="fixed end-0 bottom-[var(--bottom-controls-height,0px)] top-[var(--app-top-inset)] z-[45] flex flex-col gap-2 bg-background p-2 sm:p-3"
    >
      {snapshot.undecryptable && (
        <p role="alert" className="shrink-0 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{t("not_decrypted")}</p>
      )}
      {featured ? (
        <>
          <ul className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1">{view(featured)}</ul>
          <ul className="flex h-24 shrink-0 gap-2 overflow-x-auto sm:h-32">{others.map((tile) => view(tile, true))}</ul>
        </>
      ) : (
        <ul className={cn("grid min-h-0 flex-1 auto-rows-fr gap-2 overflow-y-auto", columns(tiles.length))}>{tiles.map((tile) => view(tile))}</ul>
      )}
    </div>
  );
}
