'use client';

import { useId, useMemo, useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronRight } from '@/components/icons';
import { get as getActivePlugin, offersForSlot, subscribe } from '@/lib/plugin-sandbox/registry';
import { sectionTitle, subscribeSectionTitles } from '@/lib/plugin-sandbox/section-titles';
import { PluginIframeSlot } from './plugin-iframe-slot';
import { readFolded, writeFolded, useFoldedFromAccount } from '@/lib/folded-menus';

const STORAGE_PREFIX = 'plugin-sidebar-section-collapsed:';

// konbi: kept with the account too (lib/folded-menus); '0' rather than nothing once
// unfolded, so the unfolding reaches the other devices.
function readCollapsed(pluginId: string): boolean {
  return readFolded(STORAGE_PREFIX + pluginId) === '1';
}

function writeCollapsed(pluginId: string, collapsed: boolean): void {
  writeFolded(STORAGE_PREFIX + pluginId, collapsed ? '1' : '0');
}

function PluginSidebarSection({ pluginId, extraProps }: { pluginId: string; extraProps: Record<string, unknown> }) {
  const [collapsed, setCollapsed] = useState(() => readCollapsed(pluginId));
  const bodyId = useId();
  const title = useSyncExternalStore(subscribeSectionTitles, () => sectionTitle(pluginId), () => undefined);
  const name = title || getActivePlugin(pluginId)?.plugin.name || pluginId;
  const hasActions = !!getActivePlugin(pluginId)?.slotOffers.some((o) => o.name === 'sidebar-section-actions');

  const toggle = () => {
    setCollapsed(!collapsed);
    writeCollapsed(pluginId, !collapsed);
  };
  useFoldedFromAccount(STORAGE_PREFIX + pluginId, (v) => setCollapsed(v === '1'));

  return (
    <div data-plugin-sidebar-section={pluginId}>
      {/* A separate action slot keeps buttons aligned with the host-owned
          heading. Never put interactive controls inside the collapse button. */}
      <div className="flex w-full items-end pb-1 pt-5 px-3 min-w-0">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          className="group flex flex-1 min-w-0 items-center select-none rounded-sm hover:bg-muted/40 transition-colors"
        >
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
          )}
          <span className="ms-1.5 text-sm font-semibold text-foreground truncate">{name}</span>
        </button>
        {hasActions && !collapsed && (
          <div data-plugin-sidebar-actions={pluginId} className="ms-auto shrink-0 ps-1 flex items-center">
            <PluginIframeSlot pluginId={pluginId} slot="sidebar-section-actions" />
          </div>
        )}
      </div>
      {/* A collapsed section has no iframe at all, so it costs nothing. */}
      <div id={bodyId} hidden={collapsed}>
        {!collapsed && <PluginIframeSlot pluginId={pluginId} slot="sidebar-section" extraProps={extraProps} />}
      </div>
    </div>
  );
}

/**
 * The `sidebar-section` slot: one collapsible section per plugin in the mail
 * sidebar, below the folders and tags. The header carries the title the plugin
 * set (api.ui.setSectionTitle), or its name;
 * whether it is folded is remembered per plugin in this browser.
 */
export function PluginSidebarSections({ mailboxId }: { mailboxId: string | null }) {
  const getSnapshot = () => offersForSlot('sidebar-section');
  const offers = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const extraProps = useMemo(() => ({ mailboxId }), [mailboxId]);

  if (offers.length === 0) return null;

  return (
    <div data-plugin-slot="sidebar-section">
      {offers.map((offer) => (
        <PluginSidebarSection key={offer.pluginId} pluginId={offer.pluginId} extraProps={extraProps} />
      ))}
    </div>
  );
}
