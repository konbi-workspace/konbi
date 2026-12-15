// The open folder's project (SPEC F17): a button to make one from it, or to open the one
// it belongs to. The Projects app does both; Drive only asks and links there.
import { createElement as h, useEffect, useState } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { createPath, projectsClient } from '../lib/projects.js';

/** What the server says about `folder` (null: nothing to show, or not asked yet). */
export function useFolderProject(api, folder, reloadKey) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    if (!folder || folder === '/') return undefined;
    let live = true;
    (async () => {
      const service = await projectsClient(api);
      const state = service ? await service.folderState(folder) : null;
      if (live) setFound({ folder, state });
    })().catch(() => { if (live) setFound(null); });
    return () => { live = false; };
  }, [folder, reloadKey]);
  return found && found.folder === folder ? found.state : null;
}

const short = (name, max = 24) => (name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name);

/** What the folder's project offers: {label, open()}, or null. */
export function projectAction({ api, project }) {
  const t = api.i18n.t;
  const go = async (path) => {
    try { await api.ui.openAppPage('projects', 'projects', path); }
    catch { api.toast.error(t('project.unavailable')); }
  };
  const action = (label, path) => ({ label, open: () => void go(path) });
  if (project?.state === 'free') return action(t('project.create'), createPath(project.path));
  if (project?.project) return action(t('project.open', { name: short(project.project.name) }), `p/${project.project.slug}`);
  return null;
}

export function projectButton({ api, project, compact }) {
  const action = projectAction({ api, project });
  return action ? h('span', { key: 'project', 'data-testid': 'folder-project', 'data-state': project.state },
    h(ToolbarButton, { icon: 'layout-kanban', label: action.label, compact, onClick: action.open })) : null;
}
