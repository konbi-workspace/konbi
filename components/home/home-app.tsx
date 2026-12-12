"use client";

// konbi: the Home page: every app, then the person's widgets.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, Eye, EyeOff, GripVertical, Maximize2, Minimize2, Pencil, Puzzle, iconForName } from "@/components/icons";
import { AppMain, SkipLink } from "@/components/layout/app-landmarks";
import { NavigationRail } from "@/components/layout/navigation-rail";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { buildSettingsPath } from "@/lib/deep-links";
import { useIsMobile } from "@/hooks/use-media-query";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { redirectToLogin, saveRedirectAfterLogin, useAuthStore } from "@/stores/auth-store";
import { useSettingsStore } from "@/stores/settings-store";
import { homeLayoutOf, orderWidgets } from "@/lib/home/layout";
import { allHomeWidgets, noHomeWidgets, refreshHomeWidgets, subscribeHomeWidgets } from "@/lib/plugin-sandbox/home-widgets";
import { pagePath } from "@/lib/plugin-sandbox/pages";
import { cn } from "@/lib/utils";
import { useHomeApps } from "./use-home-apps";
import { useBuiltInWidgets, type WidgetView } from "./use-built-in-widgets";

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

function Widget({ view, wide, hidden, editing, onWide, onHidden }: {
  view: WidgetView; wide: boolean; hidden: boolean; editing: boolean; onWide: () => void; onHidden: () => void;
}) {
  const t = useTranslations("home");
  const router = useRouter();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: view.id, disabled: !editing });
  const Icon = view.icon;
  const tool = "rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-label={view.title}
      data-home-widget={view.id}
      className={cn("rounded-xl border border-border bg-card min-w-0", wide && "sm:col-span-2", hidden && "opacity-50", isDragging && "relative z-10 shadow-lg")}
    >
      <header className="flex items-center gap-2 px-4 py-2 min-h-12">
        {editing && (
          <button ref={setActivatorNodeRef} type="button" className={cn(tool, "-ms-2 cursor-grab touch-none")} aria-label={t("move", { name: view.title })} {...attributes} {...listeners}>
            <GripVertical className="w-4 h-4" />
          </button>
        )}
        <Icon className="w-4 h-4 text-primary shrink-0" />
        <h2 className="text-sm font-semibold truncate flex-1">{view.title}</h2>
        {editing && (
          <>
            <button type="button" className={cn(tool, "max-sm:hidden")} onClick={onWide} aria-label={t(wide ? "narrower" : "wider", { name: view.title })}>
              {wide ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button type="button" className={tool} onClick={onHidden} aria-label={t(hidden ? "show" : "hide", { name: view.title })}>
              {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </>
        )}
      </header>
      {view.rows.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground">{view.loading ? t("loading") : view.empty || t("nothing")}</p>
      ) : (
        <ul className="pb-2">
          {view.rows.map((row, i) => (
            <li key={i}>
              <button type="button" disabled={editing} onClick={() => router.push(row.href as never)} className="w-full text-start px-4 py-1.5 min-h-11 hover:bg-muted/60 disabled:hover:bg-transparent">
                <span className="block text-sm truncate">{row.title}</span>
                {row.subtitle && <span className="block text-xs text-muted-foreground truncate">{row.subtitle}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function HomeApp() {
  const t = useTranslations("home");
  const locale = useLocale();
  const tShell = useTranslations("shell");
  const isMobile = useIsMobile();
  const signedIn = useSignedIn();
  useDocumentTitle(t("title"));
  const apps = useHomeApps();
  const builtIn = useBuiltInWidgets(signedIn, locale);
  const fromApps = useSyncExternalStore(subscribeHomeWidgets, allHomeWidgets, noHomeWidgets);
  const stored = useSettingsStore((s) => s.homeLayout);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const layout = homeLayoutOf(stored);
  const [editing, setEditing] = useState(false);

  // Plugins may start after the page: ask again as they appear.
  useEffect(() => { if (signedIn) refreshHomeWidgets(); }, [signedIn, apps.length]);

  const views = useMemo<WidgetView[]>(() => [
    ...builtIn,
    ...fromApps.map((w): WidgetView => ({
      id: `app:${w.pluginId}`,
      title: w.title,
      icon: (w.icon ? iconForName(w.icon) : null) ?? Puzzle,
      empty: w.empty,
      rows: w.rows.map((r) => ({ title: r.title, subtitle: r.subtitle, // Without a page, the plugin's panel in Settings.
        href: w.pageId ? pagePath(w.pluginId, w.pageId, r.path ? r.path.replace(/^\/+/, "").split("/") : []) : buildSettingsPath(`plugin:${w.pluginId}`) })),
    })),
  ], [builtIn, fromApps]);
  const order = orderWidgets(layout.widgets, views.map((v) => v.id));

  const save = useCallback((widgets: typeof order) => {
    // What isn't there yet (a plugin still starting) keeps its place in the stored list.
    const current = homeLayoutOf(useSettingsStore.getState().homeLayout);
    const absent = current.widgets.filter((c) => !widgets.some((w) => w.id === c.id));
    updateSetting("homeLayout", { ...current, widgets: [...widgets, ...absent] });
  }, [updateSetting]);
  const change = (id: string, patch: { wide?: boolean; hidden?: boolean }) => save(order.map((w) => (w.id === id ? { ...w, ...patch } : w)));

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const dragged = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = order.findIndex((w) => w.id === active.id), to = order.findIndex((w) => w.id === over.id);
    if (from >= 0 && to >= 0) save(arrayMove(order, from, to));
  };

  if (!signedIn) return <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">{t("loading")}</div>;
  const shown = order.filter((w) => editing || !w.hidden);

  return (
    <div className="flex h-dvh bg-background pt-[var(--app-top-inset)]">
      <SkipLink>{tShell("skip_to_content")}</SkipLink>
      {!isMobile && (
        <div className="w-14 bg-secondary flex flex-col flex-shrink-0 border-e border-border">
          <NavigationRail collapsed />
        </div>
      )}
      <div className="flex flex-col flex-1 min-w-0">
        <AppMain className="flex-1 min-h-0 overflow-y-auto">
          <div className="mx-auto w-full max-w-5xl px-4 py-5">
            <div className="flex items-center gap-3 mb-4">
              <h1 className="text-xl font-semibold flex-1">{t("title")}</h1>
              <Button variant={editing ? "default" : "outline"} size="sm" onClick={() => setEditing((e) => !e)} aria-pressed={editing}>
                {editing ? <Check className="w-4 h-4 me-2" /> : <Pencil className="w-4 h-4 me-2" />}
                {t(editing ? "done" : "edit")}
              </Button>
            </div>
            <nav aria-label={t("apps")} className="grid grid-cols-4 sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2 mb-6">
              {apps.map((app) => (
                <Link key={app.id} href={app.href as never} data-home-app={app.id} className="flex flex-col items-center gap-1.5 rounded-xl p-2 hover:bg-muted min-w-0">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><app.icon className="w-6 h-6" /></span>
                  <span className="text-xs font-medium truncate max-w-full">{app.title}</span>
                </Link>
              ))}
            </nav>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dragged}>
              <SortableContext items={shown.map((w) => w.id)} strategy={rectSortingStrategy}>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 items-start">
                  {shown.map((w) => {
                    const view = views.find((v) => v.id === w.id)!;
                    return <Widget key={w.id} view={view} wide={w.wide} hidden={w.hidden} editing={editing} onWide={() => change(w.id, { wide: !w.wide })} onHidden={() => change(w.id, { hidden: !w.hidden })} />;
                  })}
                </div>
              </SortableContext>
            </DndContext>
          </div>
        </AppMain>
        {isMobile && <NavigationRail orientation="horizontal" />}
      </div>
    </div>
  );
}
