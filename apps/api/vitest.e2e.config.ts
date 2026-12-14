import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

export default defineConfig({
  // NestJS DI relies on emitted decorator metadata, which esbuild does not
  // produce — SWC does.
  plugins: [
    swc.vite({
      jsc: {
        target: 'es2022',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['test/e2e/**/*.e2e.ts'],
    globals: true,
    hookTimeout: 60_000,
    testTimeout: 30_000,
    fileParallelism: false,
    // Reset the working DB from the seeded template before each file, so files
    // are isolated and cannot bleed state into one another's assertions.
    setupFiles: ['./test/e2e/reset-db.ts'],
  },
});
