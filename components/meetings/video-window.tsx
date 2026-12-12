"use client";

import { useVideoStore } from "@/stores/video-store";

/**
 * konbi: a video of YouTube's privacy-enhanced player, in a small window of the app itself. A plugin page
 * cannot frame it: its own frame is sandboxed, and a frame inside it inherits that, which stops the player.
 */
export function VideoWindow() {
  const video = useVideoStore((s) => s.video);
  const stop = useVideoStore((s) => s.stop);
  if (!video) return null;
  return (
    <div
      data-testid="video-window"
      className="fixed bottom-16 end-2 z-50 w-[min(420px,calc(100vw-1rem))] overflow-hidden rounded-lg border border-border bg-black shadow-xl lg:bottom-4 lg:end-4"
    >
      <div className="flex items-center gap-2 bg-background px-3 py-1.5 text-sm">
        <span className="min-w-0 flex-1 truncate">{video.title}</span>
        <button type="button" onClick={stop} aria-label={video.close} title={video.close} className="rounded px-1.5 text-lg leading-none text-muted-foreground hover:bg-muted">×</button>
      </div>
      <iframe
        key={video.id}
        title={video.title}
        src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`}
        allow="autoplay; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-full border-0"
      />
    </div>
  );
}
