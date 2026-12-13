import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The UI kit the sandbox gives plugins at run time; tests get a stand-in.
export default defineConfig({
  resolve: { alias: { '@plugin-host/ui': fileURLToPath(new URL('./test/support/ui-kit.js', import.meta.url)) } },
  test: { include: ['test/**/*.test.js'] },
});
