import { create } from 'zustand';

/** konbi: the YouTube video playing in this tab (components/meetings/video-window.tsx), opened by a plugin page. */
export const useVideoStore = create<{
  video: { id: string; title: string; close: string } | null;
  play: (video: { id: string; title: string; close: string }) => void;
  stop: () => void;
}>((set) => ({
  video: null,
  play: (video) => set({ video }),
  stop: () => set({ video: null }),
}));
