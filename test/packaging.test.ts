import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('the .deb', () => {
  it('carries every file the moka bundle is made of', () => {
    // What scripts/bundle-moka.sh writes at the bundle's top (the launcher, the door, the relay…).
    const script = readFileSync('scripts/bundle-moka.sh', 'utf8')
    const made = [...script.matchAll(/(?:cat > |cp \S+ )"\$out\/([a-z-]+)"/g)].map((match) => match[1]!)
    expect(made).toEqual(expect.arrayContaining(['moka', 'start', 'terminal']))
    // What electron-builder.yml lets into the package from it.
    const filter = /from: build\/moka[\s\S]*?filter: \[([^\]]*)\]/.exec(readFileSync('electron-builder.yml', 'utf8'))![1]!
    const kept = [...filter.matchAll(/'([^']+)'/g)].map((match) => match[1]!)
    for (const name of made) expect(kept, `${name} is left out of the .deb`).toContain(name)
  })

  it('ships only the electron-vite outputs, not broad out/** leftovers', () => {
    const config = readFileSync('electron-builder.yml', 'utf8')
    const block = /^files:\n([\s\S]*?)(?=^\S)/m.exec(config)![1]!
    const files = [...block.matchAll(/^\s*-\s+['"]?([^'"\s]+)['"]?/gm)].map((match) => match[1]!)
    expect(files).toEqual(expect.arrayContaining(['out/main/**', 'out/preload/**', 'out/renderer/**']))
    expect(files).not.toContain('out/**')
  })
})
