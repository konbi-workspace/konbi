"use client";

// konbi: the Home page: every app.
const TILE = "flex flex-col items-center gap-1.5 rounded-xl p-2 hover:bg-muted min-w-0";
const TILE_ICON = "flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary";
import { lazyComponent } from "@/lib/lazy-component";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AppMain, SkipLink } from "@/components/layout/app-landmarks";
import { NavigationRail } from "@/components/layout/navigation-rail";
import { InlineAppView } from "@/components/layout/inline-app-view";
import { useSidebarApps } from "@/hooks/use-sidebar-apps";
import { useEmailStore } from "@/stores/email-store";
import { Link } from "@/i18n/navigation";
import { useIsMobile } from "@/hooks/use-media-query";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useManagedSidebarApps } from "@/hooks/use-resolved-sidebar-apps";
import { Globe, iconForName } from "@/components/icons";
import { redirectToLogin, saveRedirectAfterLogin, useAuthStore } from "@/stores/auth-store";
import { useHomeApps } from "./use-home-apps";
import { pluginPageHref, useAdminPages } from "@/hooks/use-plugin-pages";
import { ExternalLink, Puzzle } from "@/components/icons";

const SidebarAppsModal = lazyComponent(() => import("@/components/layout/sidebar-apps-modal").then((m) => m.SidebarAppsModal));

function useSignedIn(): boolean {
  const { client, isAuthenticated, checkAuth, isLoading } = useAuthStore();
  const [checked, setChecked] = useState(() => useAuthStore.getState().isAuthenticated && !!useAuthStore.getState().client);
  useEffect(() => {
    const state = useAuthStore.getState();
    if (state.isAuthenticated && state.client) { setChecked(true); return; }
    void checkAuth().finally(() => setChecked(true));
  }, [checkAuth]);
  useEffect(() => {
    if (checked && !isAuthenticated && !isLoading) { saveRedirectAfterLogin(); redirectToLogin(); }
  }, [checked, isAuthenticated, isLoading]);
  return isAuthenticated && !!client;
}

export function HomeApp() {
  const t = useTranslations("home");
  const tShell = useTranslations("shell");
  const isMobile = useIsMobile();
  const signedIn = useSignedIn();
  useDocumentTitle(t("title"));
  const apps = useHomeApps();
  // The operator's apps kept off the bar (Grist) are opened from here.
  const own = useManagedSidebarApps().filter((app) => app.homeOnly);
  // Administration: pages plugins give the server's administrators only (a console elsewhere opens in a tab).
  const adminPages = useAdminPages();
  // The rail's account, storage and sign out, as on every other page.
  const logout = useAuthStore((s) => s.logout);
  const { quota, isPushConnected } = useEmailStore();
  const { showAppsModal, inlineApp, handleManageApps, handleInlineApp, closeInlineApp, closeAppsModal } = useSidebarApps();
  const rail = { onManageApps: handleManageApps, onInlineApp: handleInlineApp, onCloseInlineApp: closeInlineApp, activeAppId: inlineApp?.id ?? null };

  if (!signedIn) return <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground" aria-busy="true" />;

  return (
    <div className="flex h-dvh bg-background pt-[var(--app-top-inset)]">
      <SkipLink>{tShell("skip_to_content")}</SkipLink>
      {!isMobile && (
        <div className="w-14 bg-secondary flex flex-col flex-shrink-0 border-e border-border">
          <NavigationRail collapsed quota={quota} isPushConnected={isPushConnected} onLogout={logout} {...rail} />
        </div>
      )}
      <div className="flex flex-col flex-1 min-w-0">
        {inlineApp && <InlineAppView app={inlineApp} onClose={closeInlineApp} className="flex-1" />}
        <AppMain className={inlineApp ? "hidden" : "flex-1 min-h-0 overflow-y-auto"}>
          <div className="mx-auto w-full max-w-5xl px-4 py-5">
            <h1 className="text-xl font-semibold mb-4">{t("title")}</h1>
            <nav aria-label={t("apps")} className="grid grid-cols-4 sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
              {apps.map((app) => {
                const tile = (
                  <Link key={app.id} href={app.href as never} data-home-app={app.id} className={TILE}>
                    <span className={TILE_ICON}><app.icon className="w-6 h-6" /></span>
                    <span className="text-xs font-medium truncate max-w-full">{app.title}</span>
                  </Link>
                );
                if (app.id !== "settings") return tile;
                // Settings stays last.
                return [
                  ...own.map((o) => {
                    const Icon = iconForName(o.icon) ?? Globe;
                    return (
                      <button key={o.id} type="button" data-home-app={o.id} className={TILE}
                        onClick={() => (o.openMode === "tab" ? window.open(o.url, "_blank", "noopener,noreferrer") : handleInlineApp(o.id, o.url, o.name))}>
                        <span className={TILE_ICON}><Icon className="w-6 h-6" /></span>
                        <span className="text-xs font-medium truncate max-w-full">{o.name}</span>
                      </button>
                    );
                  }),
                  tile,
                ];
              })}
            </nav>
            {adminPages.length > 0 && (
              <>
                <h2 className="text-sm font-semibold text-muted-foreground mt-8 mb-3">{t("admin")}</h2>
                <nav aria-label={t("admin")} className="grid grid-cols-4 sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
                  {adminPages.map((page) => {
                    const Icon = iconForName(page.icon ?? "") ?? Puzzle;
                    const key = `${page.pluginId}/${page.id}`;
                    const inner = (
                      <>
                        <span className={`${TILE_ICON} relative`}>
                          <Icon className="w-6 h-6" />
                          {page.link && <ExternalLink aria-hidden className="absolute -bottom-0.5 -end-0.5 w-3.5 h-3.5 rounded-full bg-background p-px text-muted-foreground" />}
                        </span>
                        <span className="text-xs font-medium truncate max-w-full">{page.title}</span>
                      </>
                    );
                    return page.link
                      ? <a key={key} href={page.link} target="_blank" rel="noopener noreferrer" data-home-admin={key} className={TILE}>{inner}</a>
                      : <Link key={key} href={pluginPageHref(page) as never} data-home-admin={key} className={TILE}>{inner}</Link>;
                  })}
                </nav>
              </>
            )}
          </div>
        </AppMain>
        {isMobile && <NavigationRail orientation="horizontal" {...rail} />}
      </div>
      {showAppsModal && <SidebarAppsModal isOpen onClose={closeAppsModal} />}
    </div>
  );
}
