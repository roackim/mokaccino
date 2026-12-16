/** A sandbox as its file's keys: the core writes the files with it. */
import type { SandboxEntry } from './config'

/** The keys the form shows; any other is kept as it is (`rest`). */
export const SANDBOX_SHOWN = new Set(['type', 'description', 'image', 'dockerfile', 'network', 'run_args', 'base_args', 'instructions'])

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
