"use client";

import { useEffect, useRef } from "react";
import type { CallVideoTrack } from "@/lib/calls/types";
import { cn } from "@/lib/utils";

/** A call's picture. The sound comes by other elements, so these are muted. */
export function Video({ track, label, fit = "cover", mirrored = false, className }: {
  track: CallVideoTrack;
  label: string;
  fit?: "cover" | "contain";
  mirrored?: boolean;
  className?: string;
}) {
  const element = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = element.current;
    if (!video) return;
    track.attach(video);
    return () => { track.detach(video); };
  }, [track]);
  return (
    <video
      ref={element}
      aria-label={label}
      autoPlay
      playsInline
      muted
      className={cn("h-full w-full", fit === "cover" ? "object-cover" : "object-contain", mirrored && "-scale-x-100", className)}
    />
  );
}
