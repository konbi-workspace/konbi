import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const ui = fileURLToPath(new URL('./test/ui-stub.js', import.meta.url));
export default defineConfig({ resolve: { alias: { '@plugin-host/ui': ui } }, test: { environment: 'jsdom' } });
