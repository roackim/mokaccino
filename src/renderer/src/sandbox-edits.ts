/**
 * A sandbox saved alone (its file's comments kept), the others as on
 * disk: a copy (Duplicate) made as a draft, then saved; a removal. Its
 * files are edited as files, in their tabs.
 */
import { createSignal } from 'solid-js'
import { createStore, unwrap } from 'solid-js/store'
import type { SandboxEntry } from '../../shared'
import { BUILD_FILE_NAMES, buildStarter, isContainer } from '../../core/sandbox-view'
import { clone, entryFile, freeName, load, revert, saved, saveValue } from './moka-config'

interface Edit {
  /** The sandbox as on disk when the editing began; null: a new one. */
  origin: SandboxEntry | null
  entry: SandboxEntry
  busy?: boolean
  error?: string
}

const [edits, setEdits] = createStore<Record<string, Edit>>({})
const [count, setCount] = createSignal(0)

/** A saved sandbox's id: its file in moka's config (`sandboxes/box.toml`). */
export const sandboxId = (entry: SandboxEntry): string => entryFile('sandboxes', entry)

/** The sandbox as on disk, by id; none: gone, or a new one. */
const savedSandbox = (id: string): SandboxEntry | undefined => saved.sandboxes?.find((one) => sandboxId(one) === id)

/** A sandbox by id: its draft (a copy being saved), else as on disk. */
export const sandboxDraft = (id: string): SandboxEntry | undefined => edits[id]?.entry ?? savedSandbox(id)

/** A sandbox as its file says, its build file aside (edited in its own tab). */
const keys = (entry: SandboxEntry): string => JSON.stringify({ ...entry, build: undefined })

/** Its changes differ from what it was. */
export const sandboxDirty = (id: string): boolean => {
  const edit = edits[id]
  // Read whole (not unwrapped): any field changed, this is asked again.
  return !!edit && (!edit.origin || keys(edit.entry) !== keys(edit.origin) || (edit.origin.build === undefined && edit.entry.build !== undefined))
}

/** A new sandbox, not saved yet: its id (`new:<n>`). */
export function newSandbox(entry: SandboxEntry): string {
  const id = `new:${count() + 1}`
  setCount(count() + 1)
  setEdits(id, { origin: null, entry: clone(entry) })
  return id
}

/**
 * Saves the sandbox alone: the others as on disk. Its id once saved (the
 * name may have changed, a new one has its file now), or why not.
 */
export async function saveSandbox(id: string, onSaved: () => void): Promise<{ id?: string; error?: string }> {
  const edit = edits[id]
  if (!edit) return { id }
  setEdits(id, { busy: true, error: undefined })
  const entry = clone(edit.entry)
  /** The sandboxes as on disk, this one as edited (its build file as on disk, unless it had none). */
  const composed = () => {
    const list = clone(saved.sandboxes ?? [])
    const at = edit.origin ? list.findIndex((one) => sandboxId(one) === sandboxId(edit.origin!)) : -1
    if (at >= 0) list[at] = { ...entry, build: edit.origin?.build === undefined ? entry.build : list[at]!.build }
    else list.push(entry)
    return list
  }
  let error = await saveValue('sandboxes', composed(), onSaved)
  // Another sandbox's file changed meanwhile (a save of another tab, the agent): read again, then once more,
  // the others as they are now (this one's own change on disk is said in its tab, before Save).
  if (error && /changed on disk/.test(error)) {
    // The part's drafts are not this page's (each sandbox has its own): as read, so that reading takes the disk's.
    revert('sandboxes')
    await load(true)
    error = await saveValue('sandboxes', composed(), onSaved)
  }
  if (error) {
    setEdits(id, { busy: false, error })
    return { error }
  }
  setEdits(id, undefined!)
  return { id: sandboxId(entry) }
}

/** Removes the sandbox (its file set aside as `.removed`), the others as on disk. */
export async function removeSandbox(id: string, onSaved: () => void): Promise<string | undefined> {
  const list = clone(saved.sandboxes ?? []).filter((one) => sandboxId(one) !== id)
  const error = await saveValue('sandboxes', list, onSaved)
  if (!error) setEdits(id, undefined!)
  return error
}

// -- new ones and copies ----------------------------------------------------

/** A copy under a free name (`name`, else `<name>-copy`); a container gets its own image and build file (the same text). */
export function duplicate(sandbox: SandboxEntry, name?: string): SandboxEntry {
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
