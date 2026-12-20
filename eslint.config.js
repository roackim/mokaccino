import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import solid from 'eslint-plugin-solid/configs/typescript'
import globals from 'globals'

/** Imports that would break a layer's boundary (design_base.md, Architecture). */
const noElectron = { name: 'electron', message: 'The core is plain Node: no Electron imports.' }
const nodeOnly = {
  patterns: [{ group: ['node:*'], message: 'The window has no Node: ask the core through the preload API.' }],
  paths: [{ name: 'electron', message: 'The window has no Electron: use the preload API.' }],
}

export default tseslint.config(
  { ignores: ['out/', 'dist/', 'node_modules/', 'build/', 'vendor/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/core/**', 'src/main/**', 'src/preload/**', 'test/**', 'scripts/**', '*.config.ts', '*.config.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/core/**'],
    rules: { 'no-restricted-imports': ['error', { paths: [noElectron] }] },
  },
  {
    // Shared by every side, the window too: neither Node nor Electron.
    files: ['src/shared/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ group: ['node:*'], message: 'Shared with the window: no Node.' }], paths: [noElectron] }] },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    ...solid,
    languageOptions: { ...solid.languageOptions, globals: globals.browser },
    rules: { ...solid.rules, 'no-restricted-imports': ['error', nodeOnly] },
  },
)
