import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC transform emits `emitDecoratorMetadata`, which Vite's default transformer does not — needed
// for NestJS DI and @nestjs/mongoose schema decorators in integration tests. Disable esbuild/oxc
// so SWC is the sole transformer.
export default defineConfig({
  esbuild: false,
  oxc: false,
  plugins: [swc.vite()],
  test: {
    globals: false,
    environment: 'node',
    include: ['src/**/*.{spec,test}.ts'],
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
