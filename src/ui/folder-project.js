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

export function projectButton({ api, project, compact }) {
  const t = api.i18n.t;
  const go = async (path) => {
    try { await api.ui.openAppPage('projects', 'projects', path); }
    catch { api.toast.error(t('project.unavailable')); }
  };
  const button = (label, path) => h('span', { key: 'project', 'data-testid': 'folder-project', 'data-state': project.state },
    h(ToolbarButton, { icon: 'layout-kanban', label, compact, onClick: () => void go(path) }));
  if (project?.state === 'free') return button(t('project.create'), createPath(project.path));
  if (project?.project) return button(t('project.open', { name: short(project.project.name) }), `p/${project.project.slug}`);
  return null;
}
