/**
 * mokaccino's own files (its state, its settings, moka's config) written
 * all or nothing: beside the file under a name no other write shares, then
 * renamed over it. Two writes of one file at once each end whole, the last
 * one wins. A project's files have their own (project-files.ts `saveFile`:
 * mode, owner, links kept).
 */
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, open, rename, rm, stat, type FileHandle } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Writes `data` as `path` (its folder made); `backup`: the file as it was kept as `<path>.bak`. */
export async function writeAtomic(
  path: string,
  data: string | Uint8Array,
  options: { backup?: boolean; mode?: number } = {},
): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  if (options.backup) await copyFile(path, `${path}.bak`).catch(() => undefined)
  const existing = await stat(path).catch(() => undefined)
  const mode = options.mode ?? (existing ? existing.mode & 0o7777 : undefined)
  // `.tmp` last: the config watcher leaves such names out.
  const temporary = `${path}.${randomUUID().slice(0, 8)}.tmp`
  let handle: FileHandle | undefined
  try {
    handle = await open(temporary, 'wx', mode)
    await handle.writeFile(data)
    if (mode !== undefined) await handle.chmod(mode)
    await handle.sync()
    await handle.close()
    handle = undefined
    await rename(temporary, path)
  } catch (error) {
    await handle?.close().catch(() => undefined)
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  }
}
