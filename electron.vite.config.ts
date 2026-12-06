import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import solid from 'vite-plugin-solid'
import tailwindcss from '@tailwindcss/vite'
import { contentSecurityPolicy } from './src/main/csp'

/** Puts the CSP into index.html: strict in builds, Vite's needs added in dev. */
function csp(): Plugin {
  return {
    name: 'mokaccino-csp',
    transformIndexHtml(html, ctx) {
      const policy = contentSecurityPolicy(ctx.server ? 'development' : 'production')
      return html.replace('%CSP%', policy)
    },
  }
}

export default defineConfig({
  // The main process bundles its one dependency: the package ships no node_modules (electron-builder.yml).
  main: { build: { externalizeDeps: false } },
  preload: {
    build: {
      // A sandboxed preload cannot be an ES module.
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: { rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') } },
    plugins: [solid(), tailwindcss(), csp()],
  },
})
