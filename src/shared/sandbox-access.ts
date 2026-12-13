/**
 * A sandbox's access, edited as parts (FOUNDATIONAL_DECISIONS.md,
 * 2026-12-13, "Sandboxes: what the tools see, editable"): the folders the
 * tools see and how, their environment, the other flags. It is moka's
 * `base_args` (in place of moka's own flags), read into parts and written
 * back; moka still adds the worker, the workspace and the network switch.
 * Pure: the core and the window use it.
 */
import type { SandboxType } from './config'

/** A folder the tools see: from the host (read-only or read-write), or a scratch one (memory, emptied each start). */
export interface AccessPath {
  /** On the host; '' for a scratch folder. */
  from: string
  /** Inside the sandbox. */
  inside: string
  mode: 'read-only' | 'read-write' | 'scratch'
}

interface AccessVariable {
  name: string
  /** `$NAME`: the host's own. */
  value: string
}

export interface Access {
  paths: AccessPath[]
  env: AccessVariable[]
  /** bubblewrap: the host's variables cleared first (`--clearenv`). */
  clearEnv: boolean
  /** Every other flag, in order, one argument each (isolation, limits…). */
  other: string[]
}

const CONTAINER = (type: SandboxType) => type === 'podman' || type === 'docker'

/**
 * moka's own flags for a sandbox of `type` (`sandbox.default_base_args`):
 * what a sandbox with no `base_args` runs with. Host variables as `$NAME`.
 */
export function defaultBaseArgs(type: SandboxType): string[] {
  if (CONTAINER(type)) return ['-w', '/workspace', '--read-only', '--tmpfs', '/tmp', '--cap-drop=all', '--security-opt', 'no-new-privileges']
  return [
    '--die-with-parent',
    '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try',
    '--clearenv',
    '--setenv', 'HOME', '/tmp',
    '--setenv', 'TMPDIR', '/tmp',
    '--setenv', 'PATH', '/usr/local/bin:/usr/bin:/bin',
    '--setenv', 'TERM', '$TERM',
    '--setenv', 'LANG', '$LANG',
    '--setenv', 'LC_ALL', '$LC_ALL',
    '--ro-bind', '/usr', '/usr',
    '--ro-bind', '/lib', '/lib',
    '--ro-bind', '/lib64', '/lib64',
    '--ro-bind', '/bin', '/bin',
    '--ro-bind', '/etc', '/etc',
    '--tmpfs', '/tmp',
    '--proc', '/proc',
    '--dev', '/dev',
  ]
}

/** `args` (a sandbox's `base_args`, or moka's own) read into parts; what is not a folder or a variable stays as it is, in order. */
export function readAccess(type: SandboxType, args: string[]): Access {
  const access: Access = { paths: [], env: [], clearEnv: false, other: [] }
  for (let at = 0; at < args.length; at++) {
    const arg = args[at]!
    const next = args[at + 1]
    const after = args[at + 2]
    if (CONTAINER(type)) {
      if ((arg === '-v' || arg === '--volume') && next !== undefined) {
        const [from, inside, flags] = next.split(':')
        if (from && inside) {
          access.paths.push({ from, inside, mode: flags?.split(',').includes('ro') ? 'read-only' : 'read-write' })
          at++
          continue
        }
      }
      if (arg === '--tmpfs' && next !== undefined) {
        access.paths.push({ from: '', inside: next, mode: 'scratch' })
        at++
        continue
      }
      if ((arg === '-e' || arg === '--env') && next !== undefined && next.includes('=')) {
        access.env.push({ name: next.slice(0, next.indexOf('=')), value: next.slice(next.indexOf('=') + 1) })
        at++
        continue
      }
    } else {
      if ((arg === '--ro-bind' || arg === '--bind') && next !== undefined && after !== undefined) {
        access.paths.push({ from: next, inside: after, mode: arg === '--bind' ? 'read-write' : 'read-only' })
        at += 2
        continue
      }
      if (arg === '--tmpfs' && next !== undefined) {
        access.paths.push({ from: '', inside: next, mode: 'scratch' })
        at++
        continue
      }
      if (arg === '--setenv' && next !== undefined && after !== undefined) {
        access.env.push({ name: next, value: after })
        at += 2
        continue
      }
      if (arg === '--clearenv') {
        access.clearEnv = true
        continue
      }
    }
    access.other.push(arg)
  }
  return access
}

/** The parts written back as `base_args`: the other flags first, then the environment, then the folders. */
export function accessArgs(type: SandboxType, access: Access): string[] {
  const kept = (one: AccessPath) => one.inside.trim() && (one.mode === 'scratch' || one.from.trim())
  if (CONTAINER(type)) {
    return [
      ...access.other,
      ...access.env.filter((one) => one.name.trim()).flatMap((one) => ['--env', `${one.name.trim()}=${one.value}`]),
      ...access.paths.filter(kept).flatMap((one) =>
        one.mode === 'scratch' ? ['--tmpfs', one.inside.trim()] : ['-v', `${one.from.trim()}:${one.inside.trim()}${one.mode === 'read-only' ? ':ro' : ''}`],
      ),
    ]
  }
  return [
    ...access.other,
    ...(access.clearEnv ? ['--clearenv'] : []),
    ...access.env.filter((one) => one.name.trim()).flatMap((one) => ['--setenv', one.name.trim(), one.value]),
    ...access.paths.filter(kept).flatMap((one) =>
      one.mode === 'scratch' ? ['--tmpfs', one.inside.trim()] : [one.mode === 'read-only' ? '--ro-bind' : '--bind', one.from.trim(), one.inside.trim()],
    ),
  ]
}
