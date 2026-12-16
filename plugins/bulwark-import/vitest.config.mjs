import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@plugin-host/ui': fileURLToPath(new URL('./test/ui-stub.js', import.meta.url)) } },
});
