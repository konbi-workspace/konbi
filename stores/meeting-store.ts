import { create } from 'zustand';

/** konbi: the one meeting open in this tab (components/meetings/meeting-window.tsx). */
export interface Meeting {
  /** Where the frame goes; may carry the person's token. */
  url: string;
  /** The address to give others. */
  invite: string;
  title: string;
  /** A plugin page with a list of this width: the meeting leaves it in sight. */
  beside?: { frame: string; width: number };
  /** The words of the window's buttons, from the plugin that opened it. */
  labels: { copy: string; copied: string; minimize: string; expand: string; leave: string };
}

export const useMeetingStore = create<{
  meeting: Meeting | null;
  minimized: boolean;
  open: (meeting: Meeting) => void;
  setMinimized: (minimized: boolean) => void;
  leave: () => void;
}>((set) => ({
  meeting: null,
  minimized: false,
  // Asked again for the meeting already open: bring it back, don't join twice.
  open: (meeting) => set((s) => ({ meeting: s.meeting?.invite === meeting.invite ? s.meeting : meeting, minimized: false })),
  setMinimized: (minimized) => set({ minimized }),
  leave: () => set({ meeting: null, minimized: false }),
}));
