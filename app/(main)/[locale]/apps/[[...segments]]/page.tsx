import { generateLiteSegmentParams } from "@/lib/lite-static-params";

// Pages plugins add with api.ui.setPages: /apps/<pluginId>/<pageId>[/<path>].
// Anything after the page id reaches the plugin's `app-page` slot as `path`.
// A catch-all rather than [pluginId]/[pageId] so the static Lite export can
// prerender the bare route; plugins never run in Lite, so it only ever shows
// the "not available" note there (lib/lite-static-params.ts).
export const generateStaticParams = generateLiteSegmentParams;

// The page itself is drawn by ../layout.tsx (PluginPagesHost), which stays
// mounted while the path below the plugin's page changes; this route only
// exists so Next.js matches the URLs.
export default function PluginPageRoute() {
  return null;
}
