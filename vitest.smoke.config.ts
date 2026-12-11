import { defineConfig } from 'vitest/config'

// The app headless (test/smoke): one Electron at a time; `npm run smoke` builds it first.
export default defineConfig({
  test: {
    include: ['test/smoke/**/*.smoke.ts'],
    environment: 'node',
    testTimeout: 90_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    globalSetup: ['test/global-setup.ts'],
  },
})
