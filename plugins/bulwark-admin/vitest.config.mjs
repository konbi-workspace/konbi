import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// The webmail gives plugins its UI kit; tests use plain stand-ins.
export default defineConfig({ resolve: { alias: { '@plugin-host/ui': fileURLToPath(new URL('./test/ui-stub.mjs', import.meta.url)) } } });
