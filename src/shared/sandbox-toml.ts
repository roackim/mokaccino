/**
 * A sandbox and its file's keys, both ways: the core writes and reads the
 * files with it, the settings' raw view edits the same draft as the form.
 */
import { parse, stringify } from 'smol-toml'
import { SANDBOX_TYPES, type SandboxEntry, type SandboxType } from './config'

/** The keys the form shows; any other is kept as it is (`rest`). */
export const SANDBOX_SHOWN = new Set(['type', 'description', 'image', 'dockerfile', 'network', 'run_args', 'base_args', 'instructions'])

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === 'string')

/** A sandbox's keys as its file holds them: only what applies to its type, nothing empty. */
export function sandboxData(sandbox: SandboxEntry): Record<string, unknown> {
  const container = sandbox.type !== 'bubblewrap'
  return {
    type: sandbox.type,
    ...(sandbox.description && { description: sandbox.description }),
    ...(container && sandbox.image && { image: sandbox.image }),
    ...(container && sandbox.dockerfile && { dockerfile: sandbox.dockerfile }),
    network: sandbox.network,
    ...(sandbox.run_args.length && { run_args: sandbox.run_args }),
    ...(sandbox.base_args && { base_args: sandbox.base_args }),
    ...(sandbox.instructions && { instructions: sandbox.instructions }),
    ...sandbox.rest,
  }
}

/** The keys of a sandbox file as TOML (what the raw view shows, what is written under the header). */
export const sandboxKeysText = (sandbox: SandboxEntry): string => stringify(sandboxData(sandbox)) + '\n'

/**
 * A sandbox file's keys read into `base` (its name, scope, project and
 * build file are not in the keys). Throws, saying why (and on which line
 * when TOML says), when it is not TOML or not a sandbox.
 */
function sandboxFromKeys(data: Record<string, unknown>, base: Pick<SandboxEntry, 'name' | 'scope' | 'project' | 'build'>): SandboxEntry {
  const type = data['type']
  if (!SANDBOX_TYPES.includes(type as SandboxType)) throw new Error(`type is ${SANDBOX_TYPES.join(', ')}`)
  if (data['network'] !== undefined && typeof data['network'] !== 'boolean') throw new Error('network is true or false')
  if (data['run_args'] !== undefined && !strings(data['run_args'])) throw new Error('run_args is a list of strings')
  if (data['base_args'] !== undefined && !strings(data['base_args'])) throw new Error('base_args is a list of strings')
  for (const key of ['description', 'image', 'dockerfile', 'instructions'])
    if (data[key] !== undefined && typeof data[key] !== 'string') throw new Error(`${key} is a string`)
  const rest: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data)) if (!SANDBOX_SHOWN.has(key)) rest[key] = value
  return {
    name: base.name,
    scope: base.scope,
    ...(base.project && { project: base.project }),
    type: type as SandboxType,
    description: (data['description'] as string | undefined) ?? '',
    network: data['network'] === true,
    image: (data['image'] as string | undefined) ?? '',
    dockerfile: (data['dockerfile'] as string | undefined) ?? '',
    run_args: (data['run_args'] as string[] | undefined) ?? [],
    ...(data['base_args'] !== undefined && { base_args: data['base_args'] as string[] }),
    instructions: (data['instructions'] as string | undefined) ?? '',
    rest,
    ...(base.build !== undefined && { build: base.build }),
  }
}

/** `text` (a sandbox file) read into `base`; throws as `sandboxFromKeys`, or with TOML's own message. */
export function sandboxFromText(text: string, base: Pick<SandboxEntry, 'name' | 'scope' | 'project' | 'build'>): SandboxEntry {
  let data: Record<string, unknown>
  try {
    data = parse(text) as Record<string, unknown>
  } catch (error) {
    throw new Error(String((error as Error).message ?? error).split('\n')[0], { cause: error })
  }
  return sandboxFromKeys(data, base)
}
