import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    // package.json `imports` maps #app/ to dist/, which may be missing or stale in tests
    alias: [
      {
        find: /^#app\//,
        replacement: fileURLToPath(new URL('src/', import.meta.url)),
      },
    ],
  },
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/helpers/setup.ts'],
    // keep logs out of the repository and test errors out of Sentry
    env: {
      LOG_DIR: path.join(os.tmpdir(), 'twitter-rss-test-logs'),
      SENTRY_DSN: '',
    },
    // process.chdir() is not available in worker threads
    pool: 'forks',
    testTimeout: 30_000,
    // the application logs every step; show them only for failing tests
    silent: 'passed-only',
    unstubEnvs: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // main.ts is exercised by the subprocess smoke test; model/ holds types only
      exclude: ['src/main.ts', 'src/model/**'],
      reporter: ['text', 'text-summary'],
      thresholds: { lines: 80, branches: 70 },
    },
  },
})
