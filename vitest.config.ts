import { defineConfig } from 'vitest/config'

// Tests run the core in plain Node, without Electron.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 30_000, hookTimeout: 30_000, globalSetup: ['test/global-setup.ts'] },
})
