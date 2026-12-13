import { describe, expect, it } from 'vitest'
import { accessArgs, defaultBaseArgs, readAccess } from '../src/shared'

describe('sandbox access', () => {
  it("reads moka's own flags into folders, variables and the rest, and writes them back the same", () => {
    for (const type of ['bubblewrap', 'podman', 'docker'] as const) {
      const args = defaultBaseArgs(type)
      expect(accessArgs(type, readAccess(type, args))).toEqual(
        // Written in parts: the rest first, then the variables, then the folders.
        accessArgs(type, readAccess(type, accessArgs(type, readAccess(type, args)))),
      )
    }
    const bwrap = readAccess('bubblewrap', defaultBaseArgs('bubblewrap'))
    expect(bwrap.clearEnv).toBe(true)
    expect(bwrap.paths).toContainEqual({ from: '/usr', inside: '/usr', mode: 'read-only' })
    expect(bwrap.paths).toContainEqual({ from: '', inside: '/tmp', mode: 'scratch' })
    expect(bwrap.env).toContainEqual({ name: 'TERM', value: '$TERM' })
    expect(bwrap.other).toContain('--die-with-parent')
  })

  it('reads and writes a container’s volumes and variables; a row not filled in writes nothing', () => {
    const access = readAccess('podman', ['--memory', '4g', '-v', '/data:/data:ro', '-v', '/out:/out', '--env', 'A=1'])
    expect(access.paths).toEqual([
      { from: '/data', inside: '/data', mode: 'read-only' },
      { from: '/out', inside: '/out', mode: 'read-write' },
    ])
    expect(access.env).toEqual([{ name: 'A', value: '1' }])
    expect(access.other).toEqual(['--memory', '4g'])
    access.paths.push({ from: '', inside: '', mode: 'read-only' })
    expect(accessArgs('podman', access)).toEqual(['--memory', '4g', '--env', 'A=1', '-v', '/data:/data:ro', '-v', '/out:/out'])
    expect(accessArgs('bubblewrap', { paths: [{ from: '/opt/x', inside: '/x', mode: 'read-write' }], env: [], clearEnv: true, other: [] })).toEqual(['--clearenv', '--bind', '/opt/x', '/x'])
  })
})
