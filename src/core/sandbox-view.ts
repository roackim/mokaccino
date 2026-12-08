/**
 * What a sandbox does, read from its file: the command moka runs and, in
 * plain words, what the tools inside see (files, network, environment,
 * limits). For Settings › Sandboxes. Pure (no Node): the window uses it.
 *
 * It mirrors moka's `sandbox.build_argv` (vendor/moka, `moka_code/sandbox.py`):
 * moka's own launcher is the truth, this is its picture. Keep them in step
 * when the submodule moves.
 */
import type { SandboxEntry, SandboxType } from './events'

/** moka's image when a container sandbox names none (`sandbox.DEFAULT_IMAGE`). */
export const DEFAULT_IMAGE = 'python:3.12-slim'
/** The host folders bubblewrap shows, read-only, when they exist (`_bubblewrap_argv`). */
export const BUBBLEWRAP_SYSTEM = ['/usr', '/lib', '/lib64', '/bin', '/etc'] as const
/** The host variables bubblewrap keeps; every other one is cleared. */
export const BUBBLEWRAP_KEPT = ['TERM', 'LANG', 'LC_ALL'] as const
/** The build file's name per container runtime (`CONTAINERFILE_NAMES`). */
export const BUILD_FILE_NAMES: Record<'podman' | 'docker', string> = { podman: 'Containerfile', docker: 'Dockerfile' }

export function isContainer(type: SandboxType): type is 'podman' | 'docker' {
  return type === 'podman' || type === 'docker'
}

/** Where the project and moka's worker are, as placeholders in a shown command. */
const WORKSPACE = '<project>'
const WORKER = '<moka>/worker.py'

/**
 * The command moka runs a session's tools with, as `build_argv` makes it.
 * bubblewrap binds each system folder only if it exists on the machine:
 * all are shown.
 */
export function sandboxCommand(entry: Pick<SandboxEntry, 'type' | 'image' | 'network' | 'run_args'>): string[] {
  if (isContainer(entry.type)) {
    return [
      entry.type, 'run', '-i', '--rm',
      '-w', '/workspace',
      '--read-only',
      '--tmpfs', '/tmp',
      '--cap-drop=all',
      '--security-opt', 'no-new-privileges',
      ...(entry.network ? [] : ['--network=none']),
      ...entry.run_args,
      '-v', `${WORKSPACE}:/workspace:Z`,
      '-v', `${WORKER}:/opt/worker.py:ro`,
      entry.image || DEFAULT_IMAGE,
      'python3', '/opt/worker.py',
    ]
  }
  return [
    'bwrap',
    '--die-with-parent',
    '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try',
    '--clearenv',
    '--setenv', 'HOME', '/tmp',
    '--setenv', 'TMPDIR', '/tmp',
    '--setenv', 'PATH', '/usr/local/bin:/usr/bin:/bin',
    ...BUBBLEWRAP_KEPT.flatMap((name) => ['--setenv', name, `$${name}`]),
    ...(entry.network ? [] : ['--unshare-net']),
    ...BUBBLEWRAP_SYSTEM.flatMap((path) => ['--ro-bind', path, path]),
    '--dir', '/opt',
    '--ro-bind', WORKER, '/opt/worker.py',
    '--bind', WORKSPACE, '/workspace',
    '--tmpfs', '/tmp',
    '--proc', '/proc',
    '--dev', '/dev',
    '--chdir', '/workspace',
    ...entry.run_args,
    '--', '/usr/bin/python3', '/opt/worker.py',
  ]
}

/** A command as one line for a shell (quoted where needed). */
export function shellLine(argv: string[]): string {
  return argv.map((arg) => (/^[\w@%+=:,./<>$-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`)).join(' ')
}

/** The command that builds a container sandbox's image (`build_command`); none without one. */
export function buildCommand(
  entry: Pick<SandboxEntry, 'type' | 'image' | 'dockerfile'>,
  folder: string,
): string[] | undefined {
  if (!isContainer(entry.type) || !entry.image || !entry.dockerfile) return undefined
  const file = entry.dockerfile.startsWith('/') ? entry.dockerfile : `${folder}/${entry.dockerfile}`
  return [entry.type, 'build', '-t', entry.image, '-f', file, file.slice(0, file.lastIndexOf('/')) || '/']
}

/** A folder the tools see. */
export interface SeenPath {
  /** Where, inside. */
  path: string
  /** What it is, outside (a host path, or how it is made). */
  from: string
  access: 'read-write' | 'read-only' | 'scratch'
  /** moka's own, or one the sandbox adds. */
  added?: boolean
}

/** A sandbox in plain words. */
export interface SandboxPicture {
  /** Where the tools run. */
  runs: string
  files: SeenPath[]
  network: { on: boolean; how: string }
  /** The variables: what is kept from where, and what the sandbox sets. */
  environment: { base: string; set: { name: string; value?: string }[]; unset: string[] }
  limits: { what: string; value: string }[]
  /** How the tools are kept in. */
  isolation: string[]
  /** run_args this picture does not read: shown as they are. */
  other: string[][]
}

/** What a sandbox file means for the tools inside. */
export function sandboxPicture(entry: Pick<SandboxEntry, 'type' | 'image' | 'network' | 'run_args'>): SandboxPicture {
  return isContainer(entry.type) ? containerPicture(entry) : bubblewrapPicture(entry)
}

function containerPicture(entry: Pick<SandboxEntry, 'type' | 'image' | 'network' | 'run_args'>): SandboxPicture {
  const image = entry.image || DEFAULT_IMAGE
  const picture: SandboxPicture = {
    runs: `A ${entry.type} container from the image ${image}${entry.image ? '' : " (moka's default)"}.`,
    files: [
      { path: '/workspace', from: 'the project folder', access: 'read-write' },
      { path: '/', from: `the image ${image}`, access: 'read-only' },
      { path: '/tmp', from: 'memory, emptied each start', access: 'scratch' },
      { path: '/opt/worker.py', from: "moka's worker, which runs the tools", access: 'read-only' },
    ],
    network: entry.network
      ? { on: true, how: `${entry.type}'s default network: the internet and the host's network are reachable.` }
      : { on: false, how: 'No network at all (--network=none).' },
    environment: { base: "The image's own variables; nothing from the host.", set: [], unset: [] },
    limits: [],
    isolation: [
      'Every Linux capability dropped (--cap-drop=all)',
      'No new privileges (setuid binaries cannot raise them)',
      "Its own process tree: the host's processes are not visible",
    ],
    other: [],
  }
  const args = entry.run_args
  for (let at = 0; at < args.length; at++) {
    const [flag, inline] = split(args[at]!)
    const value = (): string => inline ?? args[++at] ?? ''
    switch (flag) {
      case '-v':
      case '--volume': {
        const [source = '', target = source, options = ''] = value().split(':')
        const named = !source.startsWith('/') && !source.startsWith('.') && !source.startsWith('~')
        picture.files.push({
          path: target,
          from: named ? `the ${entry.type} volume ${source}` : source,
          access: options.split(',').includes('ro') ? 'read-only' : 'read-write',
          added: true,
        })
        break
      }
      case '--mount': {
        const fields = Object.fromEntries(value().split(',').map((part) => [part.split('=')[0]!, part.split('=')[1] ?? 'true']))
        picture.files.push({
          path: fields['target'] ?? fields['destination'] ?? fields['dst'] ?? '?',
          from: fields['source'] ?? fields['src'] ?? fields['type'] ?? '?',
          access: fields['readonly'] === 'true' || fields['ro'] === 'true' ? 'read-only' : 'read-write',
          added: true,
        })
        break
      }
      case '--tmpfs':
        picture.files.push({ path: value().split(':')[0]!, from: 'memory, emptied each start', access: 'scratch', added: true })
        break
      case '-e':
      case '--env': {
        const pair = value()
        const equals = pair.indexOf('=')
        picture.environment.set.push(
          equals < 0 ? { name: pair } : { name: pair.slice(0, equals), value: pair.slice(equals + 1) },
        )
        break
      }
      case '--network':
      case '--net': {
        const mode = value()
        picture.network = mode === 'none'
          ? { on: false, how: 'No network at all.' }
          : { on: true, how: `--network ${mode}${mode === 'host' ? ": the host's own network, every port of it" : ''}.` }
        break
      }
      case '-m':
      case '--memory':
        picture.limits.push({ what: 'Memory', value: value() })
        break
      case '--cpus':
        picture.limits.push({ what: 'CPUs', value: value() })
        break
      case '--pids-limit':
        picture.limits.push({ what: 'Processes', value: value() })
        break
      case '-u':
      case '--user':
        picture.isolation.push(`Runs as user ${value()}`)
        break
      case '--userns': {
        const mode = value()
        picture.isolation.push(
          mode === 'keep-id'
            ? 'Your own user id inside (--userns=keep-id): files it writes in the project are yours'
            : `User namespace: ${mode}`,
        )
        break
      }
      case '--privileged':
        picture.isolation.push('Privileged: most of the isolation above is lifted')
        break
      case '--cap-add':
        picture.isolation.push(`Capability given back: ${value()}`)
        break
      case '--device': {
        const [source = '?', target = source] = value().split(':')
        picture.files.push({ path: target, from: `the device ${source}`, access: 'read-write', added: true })
        break
      }
      default:
        picture.other.push(unknown(args, at, inline))
        at += picture.other.at(-1)!.length - 1
    }
  }
  return picture
}

function bubblewrapPicture(entry: Pick<SandboxEntry, 'type' | 'image' | 'network' | 'run_args'>): SandboxPicture {
  const picture: SandboxPicture = {
    runs: "bubblewrap on this machine's own programs: no image, nothing to build.",
    files: [
      { path: '/workspace', from: 'the project folder', access: 'read-write' },
      ...BUBBLEWRAP_SYSTEM.map((path): SeenPath => ({ path, from: `the host's ${path}`, access: 'read-only' })),
      { path: '/tmp', from: 'memory, emptied each start (also HOME)', access: 'scratch' },
      { path: '/proc, /dev', from: 'its own, minimal', access: 'scratch' },
      { path: '/opt/worker.py', from: "moka's worker, which runs the tools", access: 'read-only' },
    ],
    network: entry.network
      ? { on: true, how: "The host's network, shared." }
      : { on: false, how: 'No network at all (--unshare-net).' },
    environment: {
      base: `Cleared: only ${BUBBLEWRAP_KEPT.join(', ')} come from the host; HOME and TMPDIR are /tmp, PATH the system's.`,
      set: [],
      unset: [],
    },
    limits: [],
    isolation: [
      "Its own process tree, IPC and host name: the host's processes are not visible",
      'Ends with moka (--die-with-parent)',
      "The rest of the host's files are not there at all (your home, /opt, /var…)",
    ],
    other: [],
  }
  const args = entry.run_args
  for (let at = 0; at < args.length; at++) {
    const flag = args[at]!
    const take = (count: number): string[] => {
      const values = args.slice(at + 1, at + 1 + count)
      at += count
      return values
    }
    switch (flag) {
      case '--bind':
      case '--bind-try':
      case '--ro-bind':
      case '--ro-bind-try':
      case '--dev-bind':
      case '--dev-bind-try': {
        const [source = '?', target = '?'] = take(2)
        picture.files.push({
          path: target,
          from: source + (flag.endsWith('-try') ? ' (if it exists)' : ''),
          access: flag.startsWith('--ro') ? 'read-only' : 'read-write',
          added: true,
        })
        break
      }
      case '--tmpfs':
        picture.files.push({ path: take(1)[0] ?? '?', from: 'memory, emptied each start', access: 'scratch', added: true })
        break
      case '--setenv': {
        const [name = '?', value = ''] = take(2)
        picture.environment.set.push({ name, value })
        break
      }
      case '--unsetenv':
        picture.environment.unset.push(take(1)[0] ?? '?')
        break
      case '--share-net':
        picture.network = { on: true, how: "The host's network, shared (--share-net)." }
        break
      case '--unshare-user':
      case '--unshare-user-try':
        picture.isolation.push('Its own user namespace')
        break
      default:
        picture.other.push(unknown(args, at))
        at += picture.other.at(-1)!.length - 1
    }
  }
  return picture
}

/** `--flag=value` as its flag and value. */
function split(arg: string): [string, string | undefined] {
  const equals = arg.indexOf('=')
  return arg.startsWith('--') && equals > 0 ? [arg.slice(0, equals), arg.slice(equals + 1)] : [arg, undefined]
}

/** An argument this picture does not read, with the values that seem to go with it. */
function unknown(args: string[], at: number, inline?: string): string[] {
  const group = [args[at]!]
  if (inline !== undefined || !args[at]!.startsWith('-')) return group
  while (at + group.length < args.length && !args[at + group.length]!.startsWith('-')) group.push(args[at + group.length]!)
  return group
}

/**
 * A new container sandbox's build file (moka's `containerfile_starter`,
 * without its slash commands): moka's default base, which has python3.
 */
export function buildStarter(name: string): string {
  return `# The image of the sandbox ${name}. Saving it does not build the image:
# build it with the command in Settings › Sandboxes, or ask the agent.
FROM ${DEFAULT_IMAGE}
# Other bases lack python3, which moka runs its worker with: install it too.
# FROM debian:stable-slim
# RUN apt-get update && apt-get install -y --no-install-recommends python3 \\
#     && rm -rf /var/lib/apt/lists/*

# The project's tools, for example:
# RUN apt-get update && apt-get install -y --no-install-recommends git make
# RUN pip install --no-cache-dir uv

WORKDIR /workspace
`
}
