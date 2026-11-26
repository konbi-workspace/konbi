import { PluginPagesHost } from "./plugin-pages-host";

// Plugin pages render here, above the [[...segments]] route, so moving within
// a plugin's page keeps its frame (see plugin-pages-host.tsx).
export default function PluginPagesLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PluginPagesHost />
      {children}
    </>
  );
}
