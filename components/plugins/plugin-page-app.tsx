"use client";

import { lazyComponent } from "@/lib/lazy-component";
import { calendarPageSegment } from "@/components/calendar/calendar-plugin-page";
import { useRouter } from "@/i18n/navigation";

import { useEffect, useState, useSyncExternalStore, Fragment } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Puzzle } from "@/components/icons";
import { useAuthStore, redirectToLogin, saveRedirectAfterLogin } from "@/stores/auth-store";
import { useEmailStore } from "@/stores/email-store";
import { usePluginStore } from "@/stores/plugin-store";
import { NavigationRail } from "@/components/layout/navigation-rail";
import { PhoneAppHeader } from "@/components/layout/phone-header-actions";
import { IconButton } from "@/components/ui/icon-button";
import { ArrowLeft, Menu, iconForName } from "@/components/icons";
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { phoneHeader, pressPhoneHeader, pressPhoneMenu, subscribePhoneHeader } from "@/lib/plugin-sandbox/phone-header";
import { InlineAppView } from "@/components/layout/inline-app-view";
import { MvTopBar } from "@/components/layout/mv-top-bar";
import { MvSidePanel } from "@/components/layout/mv-side-panel";
import { AppTopBannerSlot } from "@/components/plugins/app-top-banner-slot";
import { PluginIframeSlot } from "@/components/plugins/plugin-iframe-slot";
import { PluginSidePanel } from "@/components/plugins/plugin-side-panels";
import { useSidebarApps } from "@/hooks/use-sidebar-apps";
import { useIsEmbedded } from "@/hooks/use-is-embedded";
import { useIsMobile } from "@/hooks/use-media-query";
import { useMountainViewShell } from "@/hooks/use-mountain-view-shell";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { allPages, findPage, resolvePage, subscribePages } from "@/lib/plugin-sandbox/pages";
import { miniPlayer } from "@/lib/plugin-sandbox/mini-player";
import { nextFrames, setResumePaths, type PageFrame, type ShownPage } from "@/lib/plugin-sandbox/kept-pages";
import { offersForSlot, subscribe as subscribeSlots } from "@/lib/plugin-sandbox/registry";
import { cn } from "@/lib/utils";
import { PluginPageSkeleton, PluginPageSkeletonBody } from "@/components/boot-skeleton/plugin-page-skeleton";
import { useSkeletonLabels } from "@/components/boot-skeleton/use-skeleton-labels";

const SidebarAppsModal = lazyComponent(() => import("@/components/layout/sidebar-apps-modal").then((m) => m.SidebarAppsModal));

export interface PluginPageAppProps {
  /** Path segments after `/apps`: `[pluginId, ...]`, read by resolvePage. */
  linkSegments?: string[];
  /** konbi: the user is in another app. Only pages kept loaded stay, out of sight. */
  away?: boolean;
}

const offered = () => offersForSlot("app-page").map((o) => `${o.pluginId}:${o.fill ? 1 : 0}`).join(",");

/** konbi: the frames to hold: the page on screen, and those kept loaded (kept-pages.ts). */
function usePageFrames(segments: string[] | null): { frames: PageFrame[]; currentKey: string | null } {
  useSyncExternalStore(subscribePages, allPages, allPages);
  useSyncExternalStore(subscribeSlots, offered, () => "");
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const account = useAuthStore((s) => s.activeAccountId) ?? "";
  const offer = (pluginId: string) => offersForSlot("app-page").find((o) => o.pluginId === pluginId);

  let current: ShownPage | null = null;
  if (segments && isAuthenticated) {
    const { pluginId, pageId, path } = resolvePage(segments);
    const page = findPage(pluginId, pageId);
    const slot = offer(pluginId);
    if (page && slot) {
      current = { key: `${account}/${pluginId}/${pageId}`, pluginId, pageId, path: path.join("/"), fill: !!slot.fill, keep: page.keepAlive === true };
    }
  }
  const [frames, setFrames] = useState<PageFrame[]>([]);
  const next = nextFrames(frames, current, (f) => {
    if (!isAuthenticated || f.key !== `${account}/${f.pluginId}/${f.pageId}` || !offer(f.pluginId)) return null;
    const page = findPage(f.pluginId, f.pageId);
    return page ? { keep: page.keepAlive === true } : null;
  }, miniPlayer()?.pluginId);
  if (next !== frames) setFrames(next);
  const currentKey = current?.key ?? null;
  useEffect(() => { setResumePaths(next.filter((f) => f.keep && f.key !== currentKey)); }, [next, currentKey]);
  useEffect(() => () => setResumePaths([]), []);
  return { frames: next, currentKey };
}

/** Only drawn while the page is on screen: the title belongs to the app in view. */
function PageTitle({ title }: { title: string | null }) {
  useDocumentTitle(title);
  return null;
}

/**
 * A page a plugin added with api.ui.setPages, at /apps/<pluginId>[/<pageId>].
 * The app's own frame (navigation rail, or Mountain View's top bar, and the
 * phone navigation) stays around it; the plugin's `app-page` slot fills the
 * content area and gets the rest of the path as `path`.
 */
export function PluginPageApp({ linkSegments = [], away = false }: PluginPageAppProps) {
  const { frames, currentKey } = usePageFrames(away ? null : linkSegments);
  if (away && frames.length === 0) return null;
  return <PluginPageShell linkSegments={away ? [] : linkSegments} away={away} frames={frames} currentKey={currentKey} />;
}

function PluginPageShell({ linkSegments, away, frames, currentKey }: Required<PluginPageAppProps> & { frames: PageFrame[]; currentKey: string | null }) {
  const t = useTranslations("plugin_pages");
  const skeleton = useSkeletonLabels();
  // Which page the address names depends on the pages registered so far.
  useSyncExternalStore(subscribePages, allPages, allPages);
  const { pluginId, pageId } = resolvePage(linkSegments);

  const { isAuthenticated, logout, checkAuth, isLoading: authLoading } = useAuthStore();
  const [initialCheckDone, setInitialCheckDone] = useState(
    () => useAuthStore.getState().isAuthenticated && !!useAuthStore.getState().client,
  );
  const { quota, isPushConnected } = useEmailStore();
  const { showAppsModal, inlineApp, handleManageApps, handleInlineApp, closeInlineApp, closeAppsModal } = useSidebarApps();
  const isMobile = useIsMobile();
  const isEmbedded = useIsEmbedded();
  const mvShell = useMountainViewShell(isEmbedded);
  const pluginsReady = usePluginStore((s) => s.initialized);

  const page = useSyncExternalStore(
    subscribePages,
    () => findPage(pluginId, pageId),
    () => null,
  );

  // konbi: what the page wants in the phone header, in place of a header of its own.
  const header = useSyncExternalStore(subscribePhoneHeader, () => phoneHeader(pluginId ?? ""), () => null);

  const router = useRouter();
  // konbi: a page that lives in the calendar has its address there (/calendar/weather).
  const inCalendar = !away && !isEmbedded && page?.calendar ? calendarPageSegment(page) : null;
  useEffect(() => { if (inCalendar) router.replace(`/calendar/${inCalendar}`); }, [inCalendar, router]);

  useEffect(() => {
    if (away) return;
    const state = useAuthStore.getState();
    if (state.isAuthenticated && state.client) {
      setInitialCheckDone(true);
      return;
    }
    checkAuth().finally(() => setInitialCheckDone(true));
  }, [away, checkAuth]);

  useEffect(() => {
    if (!away && initialCheckDone && !isAuthenticated && !authLoading) {
      saveRedirectAfterLogin();
      redirectToLogin();
    }
  }, [away, initialCheckDone, isAuthenticated, authLoading]);

  // Opened straight from a link or a reload: the plugins have not been
  // started yet on this page load (mail and settings do the same).
  useEffect(() => {
    if (!away && isAuthenticated) void usePluginStore.getState().initializePlugins();
  }, [away, isAuthenticated]);

  // Until the session is restored: the page skeleton the server drew.
  if (!isAuthenticated) {
    return isEmbedded
      ? <PluginPageSkeletonBody embedded />
      : <PluginPageSkeleton label={skeleton.label} labels={skeleton.labels} />;
  }

  // What to draw where the page has no frame of its own.
  let notice: React.ReactNode = null;
  if (away || currentKey) {
    notice = null;
  } else if (!pluginsReady) {
    // The plugins are starting: the same empty area the page skeleton drew,
    // so nothing moves before the page (or the "not available" note) arrives.
    notice = (
      <div className="flex flex-1 min-h-0" role="status" data-plugin-page-loading="">
        <span className="sr-only">{t("loading")}</span>
      </div>
    );
  } else {
    notice = (
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="max-w-sm text-center space-y-3">
          <Puzzle className="w-10 h-10 text-muted-foreground mx-auto" />
          <p className="text-sm font-medium text-foreground">{t("not_available_title")}</p>
          <p className="text-xs text-muted-foreground">{t("not_available_description")}</p>
          <Link href="/" className="inline-block text-sm text-primary hover:underline underline-offset-2">
            {t("back_to_mail")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col overflow-hidden pt-[var(--app-top-inset)]", mvShell ? "bg-[var(--mv-canvas)]" : "bg-background", isEmbedded ? "h-full" : "h-dvh", away && "invisible fixed inset-0 -z-10 pointer-events-none")} data-plugin-pages-away={away ? "" : undefined}>
      {!away && <PageTitle title={page?.title ?? null} />}
      {!away && <AppTopBannerSlot />}
      {!away && mvShell && (
        <MvTopBar
          showMenuButton={false}
          onManageApps={handleManageApps}
          onInlineApp={handleInlineApp}
          onCloseInlineApp={closeInlineApp}
          activeAppId={inlineApp?.id ?? null}
        />
      )}
      <div className="flex flex-1 min-h-0 overflow-hidden">
      <div data-mv-card={mvShell ? "" : undefined} className={cn("flex flex-1 min-w-0 min-h-0 overflow-hidden", mvShell && "mb-4 mx-4")}>
        {!away && !isMobile && !isEmbedded && !mvShell && (
          <div className="w-14 bg-secondary flex flex-col flex-shrink-0" style={{ borderRight: "1px solid rgba(128, 128, 128, 0.3)" }}>
            <NavigationRail
              collapsed
              quota={quota}
              isPushConnected={isPushConnected}
              onLogout={logout}
              onManageApps={handleManageApps}
              onInlineApp={handleInlineApp}
              onCloseInlineApp={closeInlineApp}
              activeAppId={inlineApp?.id ?? null}
            />
          </div>
        )}
        <div className="flex flex-col flex-1 min-w-0">
          {!away && !isEmbedded && (
            <PhoneAppHeader
              title={header?.title ?? page?.title ?? ""}
              note={header?.note}
              scroll={header?.scroll}
              leading={header && header.lead !== "none" ? (
                <IconButton size="icon-lg" className="-ms-2" label={header.lead === "back" ? t("back") : page?.title ?? ""} title="" onClick={() => (header.lead === "back" ? pressPhoneHeader(pluginId!, "back") : pressPhoneMenu(pluginId!))}>
                  {header.lead === "back" ? <ArrowLeft /> : <Menu />}
                </IconButton>
              ) : undefined}
              trailing={header?.buttons.length ? header.buttons.map((button) => {
                const Icon = iconForName(button.icon) ?? Puzzle;
                return (
                  <IconButton key={button.id} size="icon-lg" label={button.label} title="" onClick={() => pressPhoneHeader(pluginId!, button.id)}>
                    <Icon />
                  </IconButton>
                );
              }) : undefined}
              menuItems={header?.items.length ? (close) => header.items.map((item) => (
                <Fragment key={item.id}>
                  {item.separated && <ContextMenuSeparator />}
                  <ContextMenuItem
                    icon={iconForName(item.icon) ?? Puzzle}
                    label={item.label}
                    destructive={item.danger}
                    onClick={() => { close(); pressPhoneHeader(pluginId!, item.id); }}
                  />
                </Fragment>
              )) : undefined}
              below="md"
            />
          )}
          {/* The window's controls sit over the top end of the page where it
              has them (desktop app, installed app): this row, there only, holds
              them, so the plugin's frame starts below them, as Settings does. */}
          {!away && !isEmbedded && !isMobile && !mvShell && !inlineApp && (
            <div data-window-only="" data-plugin-page-row="" aria-hidden="true" className="h-14 box-content shrink-0 items-center border-b border-border px-6 text-sm font-semibold">
              <span className="truncate">{page?.title ?? ""}</span>
            </div>
          )}
          {!away && inlineApp && <InlineAppView app={inlineApp} onClose={closeInlineApp} />}
          <div className={cn("relative flex flex-col flex-1 min-h-0", inlineApp && "hidden")}>
            {frames.map((f) => (
              // konbi: out of sight is invisible, never display:none. The frame keeps its
              // size, so the plugin doesn't lay itself out again (or close a side pane).
              <div
                key={f.key}
                className={cn(
                  f.fill ? "flex flex-col overflow-hidden" : "overflow-y-auto",
                  f.key === currentKey ? "flex-1 min-h-0" : "invisible absolute inset-0 -z-10",
                )}
                data-plugin-page={`${f.pluginId}/${f.pageId}`}
              >
                <PluginIframeSlot
                  pluginId={f.pluginId}
                  slot="app-page"
                  extraProps={{ pageId: f.pageId, path: f.path, ...(f.keep ? { active: f.key === currentKey } : {}), ...(header && f.key === currentKey ? { menuTick: header.menu, headerPress: header.press } : {}) }}
                  fill={f.fill}
                />
              </div>
            ))}
            {notice}
          </div>
          {!away && isMobile && !isEmbedded && (
            <NavigationRail
              orientation="horizontal"
              onManageApps={handleManageApps}
              onInlineApp={handleInlineApp}
              onCloseInlineApp={closeInlineApp}
              activeAppId={inlineApp?.id ?? null}
            />
          )}
        </div>
      </div>
      {/* The plugins' panels beside the page (the side-panel slot), as
          beside the mail: the page narrows by the panel's width. One open
          state with the mail's, and api.ui.openPanel('side-panel') answered
          here too. */}
      {!away && mvShell && !inlineApp && <MvSidePanel pluginsOnly />}
      {!away && !mvShell && !isMobile && !isEmbedded && !inlineApp && <PluginSidePanel />}
      </div>
      {!away && showAppsModal && <SidebarAppsModal isOpen onClose={closeAppsModal} />}
    </div>
  );
}
