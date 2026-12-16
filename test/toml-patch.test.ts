/** A TOML file's top-level keys changed in place, its comments kept. */
import { parse } from 'smol-toml'
import { describe, expect, it } from 'vitest'
import { patchToml, tomlValue } from '../src/core/toml-patch'

const data = (text: string) => parse(text) as Record<string, unknown>

describe('patchToml', () => {
  it('replaces a value where it stands, comments and all kept', () => {
    const text = '## header\ntype = "podman"   # mine\nnetwork = false\n# run_args = ["-v", "/x:/x"]\n'
    const patched = patchToml(text, { ...data(text), network: true })
    expect(patched).toBe('## header\ntype = "podman"   # mine\nnetwork = true\n# run_args = ["-v", "/x:/x"]\n')
  })

  it('replaces a multi-line list, with comments inside it', () => {
    const text = 'type = "podman"\nrun_args = [\n  "--device", "/dev/kfd", # amd\n  # "--gpus", "all",\n]\nimage = "x"\n'
    const patched = patchToml(text, { ...data(text), run_args: ['--device', '/dev/kfd', '--device', '/dev/dri'] })!
    expect(data(patched)['run_args']).toEqual(['--device', '/dev/kfd', '--device', '/dev/dri'])
    expect(patched).toContain('  "--device", "/dev/kfd",\n  "--device", "/dev/dri",\n]\nimage = "x"\n')
  })

  it('adds a key after the last top-level one, before a table', () => {
    const text = 'type = "bubblewrap"\n\n[extra]\nx = 1\n'
    const patched = patchToml(text, { ...data(text), description: 'mine' })!
    expect(patched).toBe('type = "bubblewrap"\ndescription = "mine"\n\n[extra]\nx = 1\n')
  })

  it('removes a key gone, its line only', () => {
    const text = 'type = "podman"\ninstructions = """\nGPUs here.\n"""\nnetwork = true\n'
    const patched = patchToml(text, { type: 'podman', network: true })
    expect(patched).toBe('type = "podman"\nnetwork = true\n')
  })

  it('reads strings that hold what looks like the end', () => {
    const text = `type = "podman"\ndescription = 'a # b ] c'\nbase_args = ["-e", "A=\\"]\\""]\n`
    const patched = patchToml(text, { ...data(text), network: true })!
    expect(data(patched)).toEqual({ ...data(text), network: true })
  })

  it('gives up on what it cannot do in place: a key in a table, a quoted key, a broken file', () => {
    expect(patchToml('type = "podman"\n[t]\nx = 1\n', { type: 'podman', t: { x: 2 } })).toBeUndefined()
    expect(patchToml('"type" = "podman"\n', { type: 'docker' })).toBeUndefined()
    expect(patchToml('type = \n', { type: 'docker' })).toBeUndefined()
  })

  it('leaves the text as it is when nothing changes', () => {
    const text = '# x\ntype = "podman"\n'
    expect(patchToml(text, data(text))).toBe(text)
  })
})

describe('tomlValue', () => {
  it('writes a long list of flags one flag a line', () => {
    expect(tomlValue(['-v', '/a:/a:ro', '--read-only', '--tmpfs', '/tmp'])).toBe(
      '[\n  "-v", "/a:/a:ro",\n  "--read-only",\n  "--tmpfs", "/tmp",\n]',
    )
    expect(tomlValue(['a', 'b'])).toBe('[ "a", "b" ]')
    expect(tomlValue(true)).toBe('true')
  })
})
