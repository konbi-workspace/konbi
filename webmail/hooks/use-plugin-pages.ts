"use client";

import { useMemo, useSyncExternalStore } from 'react';
import { allPages, pagePath, resolvePage, subscribePages, type RegisteredPage } from '@/lib/plugin-sandbox/pages';
import { resumePaths, subscribeResumePaths } from '@/lib/plugin-sandbox/kept-pages';
import { usePluginStore } from '@/stores/plugin-store';

/**
 * Pages plugins registered with api.ui.setPages, in install order. Plugins
 * activate in parallel, so pages are sorted by the installed list rather than
 * by when each plugin called setPages.
 */
export function usePluginPages(): RegisteredPage[] {
  const all = useEveryPluginPage();
  return useMemo(() => all.filter((p) => !p.calendar && !p.admin), [all]);          // konbi
}

/** konbi: the pages of Home's Administration section. */
export function useAdminPages(): RegisteredPage[] {
  const all = useEveryPluginPage();
  return useMemo(() => all.filter((p) => p.admin), [all]);
}

/** konbi: the pages that belong inside the calendar. */
export function useCalendarPages(): RegisteredPage[] {
  const all = useEveryPluginPage();
  return useMemo(() => all.filter((p) => p.calendar), [all]);
}

function useEveryPluginPage(): RegisteredPage[] {
  const pages = useSyncExternalStore(subscribePages, allPages, allPages);
  const plugins = usePluginStore((s) => s.plugins);
  // konbi: a new list when a kept page was left elsewhere, so links to it follow.
  const resume = useSyncExternalStore(subscribeResumePaths, resumePaths, resumePaths);
  return useMemo(() => {
    void resume;
    return sortByInstallOrder(pages, plugins.map((p) => p.id));
  }, [pages, plugins, resume]);
}

export function sortByInstallOrder(pages: RegisteredPage[], order: string[]): RegisteredPage[] {
  const rank = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  return pages.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p.pluginId) - rank(b.p.pluginId) || a.i - b.i).map((x) => x.p);
}

/**
 * The in-app route of a plugin page: /apps/<pluginId>[/<pageId>] (pagePath), with the
 * path where a page kept out of sight was left (konbi).
 */
export function pluginPageHref(page: Pick<RegisteredPage, 'pluginId' | 'id'>): string {
  const left = resumePaths().get(`${page.pluginId}/${page.id}`);
  return pagePath(page.pluginId, page.id, left ? left.split('/') : []);
}

/** Whether `pathname` (locale already stripped) shows this page. */
export function isPluginPageActive(pathname: string, page: Pick<RegisteredPage, 'pluginId' | 'id'>): boolean {
  const [root, ...segments] = pathname.split('/').filter(Boolean);
  if (root !== 'apps') return false;
  const shown = resolvePage(segments);
  return shown.pluginId === page.pluginId && shown.pageId === page.id;
}
