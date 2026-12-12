import { defineConfig } from 'vitest/config'

// The app headless (test/smoke): a file a worker, a few Electrons at once (more
// starve each other: waits time out); `npm run smoke` builds it first.
export default defineConfig({
  test: {
    include: ['test/smoke/**/*.smoke.ts'],
    environment: 'node',
    testTimeout: 90_000,
    hookTimeout: 30_000,
    maxWorkers: 3,
    globalSetup: ['test/global-setup.ts'],
  },
})
