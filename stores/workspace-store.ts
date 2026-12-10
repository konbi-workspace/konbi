// konbi: the rail's side, kept in this browser for the screens that belong to neither.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Workspace } from '@/lib/workspaces';

interface WorkspaceState {
  side: Workspace;
  show: (side: Workspace) => void;
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist((set) => ({ side: 'core', show: (side) => set({ side }) }), { name: 'konbi-workspace' }),
);
