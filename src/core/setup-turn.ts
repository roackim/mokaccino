/**
 * A sandbox setup turn, followed (core.ts begins and ends it): the
 * sandboxes as the turn starts and as it ends, what it added, changed or
 * removed (the sandboxes it is about), and on a remote host the files it
 * changed there, brought back to this machine's config.
 */
import { rename } from 'node:fs/promises'
import { join } from 'node:path'
import type { ConfigProblem, SandboxChange, SetupInfo } from '../shared'
import { logged } from './log'
import type { Moka } from './moka'
import { writeConfigFile } from './moka-files'

/** The sandboxes moka lists for a project (its rows, by name), and the global sandboxes folder's files. */
export interface SandboxState {
  rows: Map<string, Record<string, unknown>>
  files: Record<string, string>
}

/** The sandboxes where `moka` runs, for the project at `root`. */
export async function sandboxState(moka: Moka, root: string): Promise<SandboxState> {
  // The files first: listing may send a host the config again (a save meanwhile), over what the turn wrote there.
  const files = await moka.sandboxFiles()
  const { items } = await moka.list(['sandboxes'], root)
  const rows = new Map<string, Record<string, unknown>>()
  for (const item of items) {
    const row = item as Record<string, unknown>
    if (typeof row['name'] === 'string') rows.set(row['name'], row)
  }
  // A backup is not a change of its own.
  for (const name of Object.keys(files)) if (/\.(bak|removed)$/.test(name)) delete files[name]
  return { rows, files }
}

/** What a turn did: the files it changed (`touched`), and the sandboxes whose file or row changed. */
export function turnChanges(before: SandboxState, after: SandboxState): { touched: string[]; changed: string[] } {
  const touched = Object.keys({ ...before.files, ...after.files }).filter((file) => before.files[file] !== after.files[file])
  const owner = (file: string) => file.split('.')[0]!
  const changed = [
    ...new Set([
      ...touched.map(owner),
      ...[...new Set([...before.rows.keys(), ...after.rows.keys()])].filter(
        (name) => JSON.stringify(before.rows.get(name)) !== JSON.stringify(after.rows.get(name)),
      ),
    ]),
  ].filter(Boolean)
  return { touched, changed }
}

/**
 * The changed sandboxes, in the setup's changes (one row each, the latest
 * kept): as moka lists it now, with what `moka check` finds in its file;
 * a file moka does not load; or removed.
 */
export function recordChanges(
  setup: SetupInfo,
  changed: string[],
  before: SandboxState,
  after: SandboxState,
  host: string,
  problems: ConfigProblem[],
): void {
  const found = (name: string) => problems.filter((problem) => problem.file === `sandboxes/${name}.toml`).map((problem) => problem.message)
  for (const name of changed) {
    const row = after.rows.get(name)
    const file = after.files[`${name}.toml`] !== undefined
    let change: SandboxChange | undefined
    if (row) {
      const image = typeof row['image'] === 'string' && row['image']
      change = {
        name,
        type: typeof row['type'] === 'string' ? row['type'] : undefined,
        description: typeof row['description'] === 'string' ? row['description'] : null,
        built: image ? row['image_present'] === true : null,
        host,
        problems: found(name),
      }
    } else if (file) {
      // A file moka does not load.
      const why = found(name)
      change = { name, host, problems: why.length ? why : ['moka does not load this sandbox'] }
    } else if (before.rows.has(name) || before.files[`${name}.toml`] !== undefined || setup.changes.some((known) => known.name === name)) {
      change = { name, removed: true, host, problems: [] }
    }
    if (!change) continue
    const at = setup.changes.findIndex((known) => known.name === name)
    if (at >= 0) setup.changes[at] = change
    else setup.changes.push(change)
  }
}

/**
 * The sandbox files a remote setup turn changed on its host, written in
 * this machine's config `folder` (the one mokaccino sends everywhere); one
 * gone there is set aside here (`.removed`). Only what the turn touched:
 * the rest of this machine's config may be newer than the host's copy.
 */
export async function pullSandboxes(folder: string, touched: string[], files: Record<string, string>): Promise<void> {
  for (const name of touched) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) continue
    const text = files[name]
    if (text !== undefined) await writeConfigFile(folder, `sandboxes/${name}`, text)
    else await rename(join(folder, 'sandboxes', name), join(folder, 'sandboxes', `${name}.removed`)).catch(logged('set a sandbox aside'))
  }
}
