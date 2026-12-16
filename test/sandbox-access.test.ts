/** A sandbox's flags read as rows, by group, and each change written where the flag is. */
import { describe, expect, it } from 'vitest'
import { accessRows, addRow, defaultBaseArgs, deviceArgs, folderArgs, portArgs, replaceRow, typedArgs, variableArgs } from '../src/shared'
import type { SandboxEntry } from '../src/shared'

const gpu: Pick<SandboxEntry, 'type' | 'base_args' | 'run_args'> = {
  type: 'podman',
  run_args: [
    '--userns=keep-id',
    '--group-add',
    'keep-groups',
    '-v',
    '/data/mesher:/data/mesher',
    '-v',
    '/opt/rocm:/opt/rocm:ro',
    '--device',
    '/dev/kfd',
    '-v',
    '/dev/dri:/dev/dri',
    '-p',
    '127.0.0.1:8100:8100',
    '--env',
    'HF_HOME=/data/hf',
    '--shm-size',
    '4g',
    '--cgroupns=host',
  ],
}

describe('access rows', () => {
  it('read moka own flags, then the run_args, each in its group', () => {
    const rows = accessRows(gpu)
    const of = (group: string) => rows.filter((row) => row.group === group)
    expect(of('folders').map((row) => [row.source, row.folder])).toEqual([
      ['base', { inside: '/tmp', from: '', mode: 'scratch' }],
      ['run', { inside: '/data/mesher', from: '/data/mesher', mode: 'read-write' }],
      ['run', { inside: '/opt/rocm', from: '/opt/rocm', mode: 'read-only' }],
    ])
    expect(of('devices').map((row) => row.text)).toEqual(['/dev/kfd', '/dev/dri'])
    expect(of('ports').map((row) => row.text)).toEqual(['127.0.0.1:8100 → 8100'])
    expect(of('user').map((row) => row.text)).toEqual(['--userns=keep-id', '--group-add keep-groups'])
    expect(of('env').map((row) => row.variable)).toEqual([{ name: 'HF_HOME', value: '/data/hf' }])
    expect(of('limits').map((row) => row.text)).toEqual(['--shm-size 4g'])
    expect(of('other').map((row) => [row.source, row.text])).toEqual([
      ['base', '-w /workspace'],
      ['base', '--read-only'],
      ['base', '--cap-drop=all'],
      ['base', '--security-opt no-new-privileges'],
      ['run', '--cgroupns=host'],
    ])
  })

  it("read bubblewrap's binds, variables and devices", () => {
    const rows = accessRows({ type: 'bubblewrap', run_args: ['--bind', '/data', '/data', '--dev-bind', '/dev/dri', '/dev/dri'] })
    expect(rows.find((row) => row.folder?.inside === '/usr')).toMatchObject({ source: 'base', folder: { from: '/usr', mode: 'read-only' } })
    expect(rows.find((row) => row.variable?.name === 'TERM')?.variable).toEqual({ name: 'TERM', value: '$TERM' })
    expect(rows.filter((row) => row.source === 'run').map((row) => [row.group, row.text])).toEqual([
      ['folders', '--bind /data /data'],
      ['devices', '/dev/dri'],
    ])
  })

  it('change a row where it is written: run_args, or base_args written out', () => {
    const rows = accessRows(gpu)
    const rocm = rows.find((row) => row.folder?.inside === '/opt/rocm')!
    const change = replaceRow(gpu, rocm, folderArgs('podman', { ...rocm.folder!, mode: 'read-write' }))
    expect(change.run_args?.slice(3, 7)).toEqual(['-v', '/data/mesher:/data/mesher', '-v', '/opt/rocm:/opt/rocm'])
    // One of moka's own removed: its own written out, less that one.
    const readOnly = rows.find((row) => row.text === '--read-only')!
    expect(replaceRow(gpu, readOnly)).toEqual({ base_args: defaultBaseArgs('podman').filter((arg) => arg !== '--read-only') })
    // Back to moka's own: no base_args.
    const changed = { ...gpu, base_args: defaultBaseArgs('podman').filter((arg) => arg !== '--read-only') }
    const back = replaceRow(changed, { source: 'base', at: 2, args: [] }, ['--read-only'])
    expect(back).toEqual({ base_args: undefined })
    // Gone meanwhile: nothing changes.
    expect(replaceRow(gpu, { ...rocm, args: ['-v', '/elsewhere:/x'] })).toEqual({})
  })

  it('make the flags a row is added as', () => {
    expect(addRow({ run_args: ['-x'] }, portArgs('8100'))).toEqual({ run_args: ['-x', '-p', '127.0.0.1:8100:8100'] })
    expect(folderArgs('bubblewrap', { from: '/a', inside: '', mode: 'read-only' })).toEqual(['--ro-bind', '/a', '/a'])
    expect(folderArgs('docker', { from: '/a', inside: '/b', mode: 'read-only' })).toEqual(['-v', '/a:/b:ro'])
    expect(variableArgs('podman', 'A', '$A')).toEqual(['--env', 'A=$A'])
    expect(deviceArgs('bubblewrap', '/dev/kfd')).toEqual(['--dev-bind', '/dev/kfd', '/dev/kfd'])
    expect(typedArgs(`--memory 4g --label "a b"`)).toEqual(['--memory', '4g', '--label', 'a b'])
  })
})
