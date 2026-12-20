import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// The UI kit the sandbox gives plugins at run time; tests get a stand-in.
export default defineConfig({
  // One React for the plugin and for the photo editor it shares (plugins/shared is outside this
  // folder: left alone it would find the webmail's copy, and two Reacts break hooks).
  resolve: { alias: {
    '@plugin-host/ui': fileURLToPath(new URL('./test-utils/ui-kit.mjs', import.meta.url)),
    'react-dom': fileURLToPath(new URL('./node_modules/react-dom', import.meta.url)),
    react: fileURLToPath(new URL('./node_modules/react', import.meta.url)),
  } },
  test: { include: ['test/**/*.test.{js,mjs}', 'shared/photo-editor/test/**/*.test.mjs'], environment: 'node' },
});
