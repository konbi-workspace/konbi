"use client";

// Keeps a plugin's page mounted while its own path changes (konbi patch), and, for a
// page that asks (keepAlive), while the user is in another app.
// The page under [[...segments]] is re-created by Next.js for every new
// path, which rebuilt the plugin's frame on each api.ui.openPage: the plugin
// started over (config, secrets, its own data) at every click. Living in the
// localized layout, above every route, PluginPageApp stays mounted; the new path
// reaches the frame as the `path` prop, and the frame is only replaced when
// the plugin or page changes (its key).
import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { PluginPageApp } from "@/components/plugins/plugin-page-app";
import { useRouter } from "@/i18n/navigation";
import { allPages, findPage, pagePath, resolvePage, subscribePages } from "@/lib/plugin-sandbox/pages";
import { locales } from "@/i18n/routing";

function decodeOnce(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The segments after `/apps/` in a pathname (with or without a locale). */
export function appSegments(pathname: string): string[] {
  const parts = pathname.split("/").filter(Boolean);
  const at = parts.indexOf("apps");
  return at < 0 ? [] : parts.slice(at + 1).map(decodeOnce);
}

/** Whether the pathname is a plugin page's (`/apps/...`, with or without a locale). */
export function isAppsPath(pathname: string): boolean {
  const [first, second] = pathname.split("/").filter(Boolean);
  return first === "apps" || (second === "apps" && (locales as readonly string[]).includes(first));
}

/** The shorter route of these segments, when the address used a longer one (konbi). */
export function shorterAppPath(segments: string[]): string | null {
  const { pluginId, pageId, path } = resolvePage(segments);
  if (!findPage(pluginId, pageId)) return null;
  const short = pagePath(pluginId, pageId, path);
  return short.split("/").length - 2 < segments.length ? short : null;
}

export function PluginPagesHost() {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const pages = useSyncExternalStore(subscribePages, allPages, allPages);
  // /apps/projects/projects/... (an old bookmark) becomes /apps/projects/... once
  // the plugin has registered its page; the frame stays.
  const onApps = isAppsPath(pathname);
  useEffect(() => {
    if (!onApps) return;
    const short = shorterAppPath(appSegments(pathname));
    if (short) router.replace(`${short}${window.location.search}${window.location.hash}`);
  }, [onApps, pathname, pages, router]);
  return <PluginPageApp linkSegments={onApps ? appSegments(pathname) : []} away={!onApps} />;
}
