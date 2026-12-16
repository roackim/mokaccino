/**
 * A sandbox's access, read as rows (FOUNDATIONAL_DECISIONS.md, 2026-12-15,
 * "Sandboxes, redesigned"): its runtime flags, `base_args` (in place of
 * moka's own, `defaultBaseArgs`) then `run_args` (added last), read into
 * what they mean, by group (folders, devices, ports, who it runs as, the
 * environment, limits, the rest). Each row knows where it is written, so a
 * change is made there and nowhere else; a row added goes to `run_args`;
 * a change to one of moka's own writes them out as `base_args`. Pure: the
 * core and the window use it.
 */
import type { SandboxEntry, SandboxType } from './config'

const CONTAINER = (type: SandboxType) => type === 'podman' || type === 'docker'

/**
 * moka's own flags for a sandbox of `type` (`sandbox.default_base_args`):
 * what a sandbox with no `base_args` runs with. Host variables as `$NAME`.
 */
export function defaultBaseArgs(type: SandboxType): string[] {
  if (CONTAINER(type))
    return ['-w', '/workspace', '--read-only', '--tmpfs', '/tmp', '--cap-drop=all', '--security-opt', 'no-new-privileges']
  return [
    '--die-with-parent',
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--unshare-cgroup-try',
    '--clearenv',
    '--setenv',
    'HOME',
    '/tmp',
    '--setenv',
    'TMPDIR',
    '/tmp',
    '--setenv',
    'PATH',
    '/usr/local/bin:/usr/bin:/bin',
    '--setenv',
    'TERM',
    '$TERM',
    '--setenv',
    'LANG',
    '$LANG',
    '--setenv',
    'LC_ALL',
    '$LC_ALL',
    '--ro-bind',
    '/usr',
    '/usr',
    '--ro-bind',
    '/lib',
    '/lib',
    '--ro-bind',
    '/lib64',
    '/lib64',
    '--ro-bind',
    '/bin',
    '/bin',
    '--ro-bind',
    '/etc',
    '/etc',
    '--tmpfs',
    '/tmp',
    '--proc',
    '/proc',
    '--dev',
    '/dev',
  ]
}

type AccessGroup = 'folders' | 'devices' | 'ports' | 'user' | 'env' | 'limits' | 'other'

/** One flag (and its values), as it is written and what it means. */
export interface AccessRow {
  group: AccessGroup
  /** Where it is written: moka's own or the sandbox's `base_args` (`base`), or `run_args`. */
  source: 'base' | 'run'
  /** Its first argument's place in that list. */
  at: number
  /** Its arguments, as written. */
  args: string[]
  /** A folder: inside, from the host (none: in memory), and how. */
  folder?: { inside: string; from: string; mode: 'read-only' | 'read-write' | 'scratch' }
  /** A variable: its name and value (`$NAME`: the host's own). */
  variable?: { name: string; value: string }
  /** Shown as one line (a device, a port, a limit, any other flag). */
  text: string
}

/** A flag's name and its value when written `--flag=value`. */
function split(arg: string): [string, string | undefined] {
  const eq = arg.startsWith('--') ? arg.indexOf('=') : -1
  return eq > 0 ? [arg.slice(0, eq), arg.slice(eq + 1)] : [arg, undefined]
}

/** How many values each flag takes, per runtime (the rest take none, or one when the next is not a flag). */
const CONTAINER_VALUES: Record<string, number> = {
  '-v': 1,
  '--volume': 1,
  '--mount': 1,
  '--tmpfs': 1,
  '-e': 1,
  '--env': 1,
  '--env-file': 1,
  '-p': 1,
  '--publish': 1,
  '--device': 1,
  '--gpus': 1,
  '-u': 1,
  '--user': 1,
  '--userns': 1,
  '--group-add': 1,
  '-m': 1,
  '--memory': 1,
  '--memory-swap': 1,
  '--cpus': 1,
  '--pids-limit': 1,
  '--shm-size': 1,
  '--ulimit': 1,
  '-w': 1,
  '--workdir': 1,
  '--security-opt': 1,
  '--cap-add': 1,
  '--cap-drop': 1,
  '--network': 1,
  '--net': 1,
  '--hostname': 1,
  '--name': 1,
  '--label': 1,
  '--entrypoint': 1,
  '--ipc': 1,
  '--pid': 1,
  '--cgroupns': 1,
  '--add-host': 1,
  '--dns': 1,
}
const BUBBLEWRAP_VALUES: Record<string, number> = {
  '--bind': 2,
  '--ro-bind': 2,
  '--bind-try': 2,
  '--ro-bind-try': 2,
  '--dev-bind': 2,
  '--dev-bind-try': 2,
  '--symlink': 2,
  '--setenv': 2,
  '--tmpfs': 1,
  '--proc': 1,
  '--dev': 1,
  '--dir': 1,
  '--unsetenv': 1,
  '--chdir': 1,
  '--uid': 1,
  '--gid': 1,
  '--hostname': 1,
  '--remount-ro': 1,
  '--perms': 1,
  '--size': 1,
  '--chmod': 2,
}

/** The flags of `args`, each with its values (`--flag=value` is one). */
function flags(type: SandboxType, args: string[]): { at: number; args: string[] }[] {
  const values = CONTAINER(type) ? CONTAINER_VALUES : BUBBLEWRAP_VALUES
  const found: { at: number; args: string[] }[] = []
  for (let at = 0; at < args.length;) {
    const [name, inline] = split(args[at]!)
    let count = inline !== undefined ? 0 : values[name]
    // One not known: its value is the next argument, unless that is a flag.
    if (count === undefined) count = name.startsWith('-') && args[at + 1] !== undefined && !args[at + 1]!.startsWith('-') ? 1 : 0
    const taken = args.slice(at, at + 1 + count)
    found.push({ at, args: taken })
    at += taken.length
  }
  return found
}

const DEVICE = /^\/dev\//

/** What one flag means: its group, and its parts. */
function read(type: SandboxType, args: string[]): Omit<AccessRow, 'source' | 'at' | 'args'> {
  const [name, inline] = split(args[0]!)
  const value = inline ?? args[1]
  const text = args.join(' ')
  if (CONTAINER(type)) {
    if ((name === '-v' || name === '--volume') && value) {
      const [from, inside, options] = value.split(':')
      if (from && inside) {
        const mode = options?.split(',').includes('ro') ? 'read-only' : 'read-write'
        if (DEVICE.test(from)) return { group: 'devices', text: from === inside ? from : `${from} → ${inside}` }
        return { group: 'folders', folder: { inside, from, mode }, text }
      }
    }
    if (name === '--tmpfs' && value) return { group: 'folders', folder: { inside: value.split(':')[0]!, from: '', mode: 'scratch' }, text }
    if ((name === '-e' || name === '--env') && value) {
      const eq = value.indexOf('=')
      return {
        group: 'env',
        variable: eq > 0 ? { name: value.slice(0, eq), value: value.slice(eq + 1) } : { name: value, value: `$${value}` },
        text,
      }
    }
    if (name === '--device' && value) {
      const [from, inside] = value.split(':')
      return { group: 'devices', text: inside && inside !== from ? `${from} → ${inside}` : from! }
    }
    if (name === '--gpus' && value) return { group: 'devices', text: `GPUs: ${value}` }
    if ((name === '-p' || name === '--publish') && value) return { group: 'ports', text: portText(value) }
    if (['-u', '--user', '--userns', '--group-add'].includes(name)) return { group: 'user', text }
    if (['-m', '--memory', '--memory-swap', '--cpus', '--pids-limit', '--shm-size', '--ulimit'].includes(name))
      return { group: 'limits', text }
    return { group: 'other', text }
  }
  if (['--bind', '--ro-bind', '--bind-try', '--ro-bind-try'].includes(name) && args.length === 3) {
    return {
      group: 'folders',
      folder: { inside: args[2]!, from: args[1]!, mode: name.startsWith('--ro-') ? 'read-only' : 'read-write' },
      text,
    }
  }
  if ((name === '--dev-bind' || name === '--dev-bind-try') && args.length === 3)
    return { group: 'devices', text: args[1] === args[2] ? args[1]! : `${args[1]} → ${args[2]}` }
  if (name === '--tmpfs' && value) return { group: 'folders', folder: { inside: value, from: '', mode: 'scratch' }, text }
  if (name === '--setenv' && args.length === 3) return { group: 'env', variable: { name: args[1]!, value: args[2]! }, text }
  if (name === '--clearenv' || name === '--unsetenv') return { group: 'env', text }
  if (name === '--uid' || name === '--gid') return { group: 'user', text }
  return { group: 'other', text }
}

/** A published port, as `127.0.0.1:8100 → 8100`. */
function portText(spec: string): string {
  const parts = spec.split(':')
  const inside = parts.pop()!
  return parts.length ? `${parts.join(':')} → ${inside}` : `${inside} (any port)`
}

/** The flags it runs with: moka's own or its `base_args`, then its `run_args`, each read. */
export function accessRows(sandbox: Pick<SandboxEntry, 'type' | 'base_args' | 'run_args'>): AccessRow[] {
  const base = sandbox.base_args ?? defaultBaseArgs(sandbox.type)
  const rows = (source: 'base' | 'run', list: string[]) =>
    flags(sandbox.type, list).map(({ at, args }) => ({ source, at, args, ...read(sandbox.type, args) }))
  return [...rows('base', base), ...rows('run', sandbox.run_args)]
}

/** The list a row is in, as it is now. */
const listOf = (sandbox: Pick<SandboxEntry, 'type' | 'base_args' | 'run_args'>, source: 'base' | 'run') =>
  source === 'run' ? [...sandbox.run_args] : [...(sandbox.base_args ?? defaultBaseArgs(sandbox.type))]

/** The change that writes `list` back where it came from (moka's own again: no `base_args`). */
function written(sandbox: Pick<SandboxEntry, 'type'>, source: 'base' | 'run', list: string[]): Partial<SandboxEntry> {
  if (source === 'run') return { run_args: list }
  const same = JSON.stringify(list) === JSON.stringify(defaultBaseArgs(sandbox.type))
  return { base_args: same ? undefined : list }
}

/** A row's flag in place of what it was (none: it goes). */
export function replaceRow(
  sandbox: Pick<SandboxEntry, 'type' | 'base_args' | 'run_args'>,
  row: Pick<AccessRow, 'source' | 'at' | 'args'>,
  args: string[] = [],
): Partial<SandboxEntry> {
  const list = listOf(sandbox, row.source)
  // Only if it is still there as it was read.
  if (JSON.stringify(list.slice(row.at, row.at + row.args.length)) !== JSON.stringify(row.args)) return {}
  list.splice(row.at, row.args.length, ...args)
  return written(sandbox, row.source, list)
}

/** A flag added: last, in `run_args`. */
export const addRow = (sandbox: Pick<SandboxEntry, 'run_args'>, args: string[]): Partial<SandboxEntry> => ({
  run_args: [...sandbox.run_args, ...args],
})

/** The flag that shows a host folder (`from`, none: one in memory) at `inside`. */
export function folderArgs(
  type: SandboxType,
  folder: { from: string; inside: string; mode: 'read-only' | 'read-write' | 'scratch' },
): string[] {
  const inside = folder.inside.trim() || folder.from.trim()
  if (folder.mode === 'scratch') return ['--tmpfs', inside]
  if (CONTAINER(type)) return ['-v', `${folder.from.trim()}:${inside}${folder.mode === 'read-only' ? ':ro' : ''}`]
  return [folder.mode === 'read-only' ? '--ro-bind' : '--bind', folder.from.trim(), inside]
}

/** The flag that sets a variable. */
export const variableArgs = (type: SandboxType, name: string, value: string): string[] =>
  CONTAINER(type) ? ['--env', `${name.trim()}=${value}`] : ['--setenv', name.trim(), value]

/** The flag that passes a device through (`/dev/kfd`). */
export const deviceArgs = (type: SandboxType, device: string): string[] =>
  CONTAINER(type) ? ['--device', device.trim()] : ['--dev-bind', device.trim(), device.trim()]

/** The flag that publishes a port: `8100` on this machine only (`127.0.0.1:8100:8100`), else as written. */
export function portArgs(spec: string): string[] {
  const port = spec.trim()
  return ['-p', /^\d+$/.test(port) ? `127.0.0.1:${port}:${port}` : port]
}

/** A flag typed as one line: its arguments, split on spaces (quotes keep one together). */
export function typedArgs(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((match) => match[1] ?? match[2] ?? match[3]!)
}
