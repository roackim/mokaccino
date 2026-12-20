/**
 * mokaccino's own moka config folder (FOUNDATIONAL_DECISIONS.md, moka's
 * config): every moka mokaccino starts reads it (`MOKA_CONFIG_DIR`). moka
 * creates what is missing itself; the user's own moka config is only read,
 * once, to import it.
 */
import { cp, mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** What is imported from the user's moka config: the forms' files, and the sandboxes as they are. */
const IMPORTED = ['servers.toml', 'context.toml', 'mcp.toml', 'roles', 'sandboxes', 'projects'] as const

/** `<config home>/mokaccino/moka`. */
export function mokaConfigDir(configHome: string): string {
  return join(configHome, 'mokaccino', 'moka')
}

/** The user's own moka config: `MOKA_CONFIG_DIR` as mokaccino was started with it, else `~/.config/moka`. */
export function userMokaConfigDir(env: NodeJS.ProcessEnv): string {
  return env['MOKA_CONFIG_DIR'] || join(env['XDG_CONFIG_HOME'] || join(homedir(), '.config'), 'moka')
}

/**
 * `ready`: the folder exists. `offer`: it does not, and the user has a moka
 * config to import (asked once). `fresh`: neither; moka fills it.
 */
export type MokaSetup = 'ready' | 'offer' | 'fresh'

export async function mokaSetup(folder: string, source: string): Promise<MokaSetup> {
  if (await exists(folder)) return 'ready'
  return (await exists(source)) && source !== folder ? 'offer' : 'fresh'
}

/**
 * Copies the imported files from `source` into a new `folder` (built aside,
 * then renamed: the folder exists only once complete). What `source` lacks is
 * left to moka.
 */
export async function importMokaConfig(source: string, folder: string): Promise<void> {
  await mkdir(dirname(folder), { recursive: true })
  const building = await mkdtemp(`${folder}.import-`)
  try {
    for (const name of IMPORTED) {
      if (await exists(join(source, name))) {
        await cp(join(source, name), join(building, name), { recursive: true, dereference: true })
      }
    }
    await rename(building, folder)
  } catch (error) {
    await rm(building, { recursive: true, force: true })
    throw error
  }
}

/** An empty folder: moka fills it with its defaults when it first runs. */
export async function freshMokaConfig(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true, mode: 0o700 })
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}
