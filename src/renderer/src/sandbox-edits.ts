/** Sandbox files duplicated or removed beside the others, their comments kept. Files are edited in their tabs. */
import { unwrap } from 'solid-js/store'
import type { SandboxEntry } from '../../shared'
import { BUILD_FILE_NAMES, buildStarter, isContainer } from '../../shared/sandbox-view'
import { clone, entryFile, freeName, load, revert, saved, saveValue } from './moka-config'

/** A saved sandbox's id: its file in moka's config (`sandboxes/box.toml`). */
export const sandboxId = (entry: SandboxEntry): string => entryFile('sandboxes', entry)

/** A sandbox as on disk, by id; none: gone. */
export const sandboxDraft = (id: string): SandboxEntry | undefined => saved.sandboxes?.find((one) => sandboxId(one) === id)

/** Removes the sandbox (its file set aside as `.removed`), the others as on disk. */
export async function removeSandbox(id: string, onSaved: () => void): Promise<string | undefined> {
  const list = clone(saved.sandboxes ?? []).filter((one) => sandboxId(one) !== id)
  return saveValue('sandboxes', list, onSaved)
}

/** A copy under a free name (`name`, else `<name>-copy`); a container gets its own image and build file (the same text). */
function duplicate(sandbox: SandboxEntry, name?: string): SandboxEntry {
  const free = name ?? freeName(`${sandbox.name}-copy`, (saved.sandboxes ?? []).map((one) => one.name))
  const copy: SandboxEntry = { ...clone(unwrap(sandbox)), name: free, scope: 'global' }
  delete copy.project
  if (isContainer(copy.type) && copy.dockerfile) {
    copy.image = `moka-${free}`
    copy.dockerfile = `${free}.${BUILD_FILE_NAMES[copy.type]}`
    copy.build ??= buildStarter(free)
  }
  return copy
}

/** Duplicates a sandbox under a free name and saves it beside the others, retrying once if disk changed meanwhile. */
export async function duplicateSandbox(sandbox: SandboxEntry, onSaved: () => void): Promise<{ id?: string; error?: string }> {
  const entry = duplicate(sandbox)
  const composed = () => [...clone(saved.sandboxes ?? []), entry]
  let error = await saveValue('sandboxes', composed(), onSaved)
  if (error && /changed on disk/.test(error)) {
    revert('sandboxes')
    await load(true)
    error = await saveValue('sandboxes', composed(), onSaved)
  }
  return error ? { error } : { id: sandboxId(entry) }
}
