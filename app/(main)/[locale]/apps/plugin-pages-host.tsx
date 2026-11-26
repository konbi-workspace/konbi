"use client";

// Keeps a plugin's page mounted while its own path changes (konbi patch).
// The page under [[...segments]] is re-created by Next.js for every new
// path, which rebuilt the plugin's frame on each api.ui.openPage: the plugin
// started over (config, secrets, its own data) at every click. Living in the
// layout above the catch-all, PluginPageApp stays mounted; the new path
// reaches the frame as the `path` prop, and the frame is only replaced when
// the plugin or page changes (its key).
import { usePathname } from "next/navigation";
import { PluginPageApp } from "@/components/plugins/plugin-page-app";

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

export function PluginPagesHost() {
  const pathname = usePathname() ?? "";
  return <PluginPageApp linkSegments={appSegments(pathname)} />;
}
