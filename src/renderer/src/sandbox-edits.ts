/**
 * Each sandbox's unsaved changes, by sandbox (FOUNDATIONAL_DECISIONS.md,
 * 2026-12-13, "Sandboxes: one list, one editor"): a sandbox's tab edits
 * its own copy and saves it alone, as a server on the Servers page; the
 * others stay as on disk. Module state: a tab closed and opened again
 * finds its changes.
 */
import { batch, createSignal } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import type { SandboxEntry } from '../../shared'
import { clone, entryFile, load, revert, saved, saveValue } from './moka-config'

interface Edit {
  /** The sandbox as on disk when the editing began; null: a new one. */
  origin: SandboxEntry | null
  entry: SandboxEntry
  busy?: boolean
  error?: string
  /** Why it cannot be saved now (its file, typed, does not read). */
  held?: string
}

const [edits, setEdits] = createStore<Record<string, Edit>>({})
const [count, setCount] = createSignal(0)

/** A saved sandbox's id: its file in moka's config (`sandboxes/box.toml`). */
export const sandboxId = (entry: SandboxEntry): string => entryFile('sandboxes', entry)

/** The sandbox as on disk, by id; none: gone, or a new one. */
export const savedSandbox = (id: string): SandboxEntry | undefined => saved.sandboxes?.find((one) => sandboxId(one) === id)

/** What the tab shows: its changes, else the sandbox as on disk. */
export const sandboxDraft = (id: string): SandboxEntry | undefined => edits[id]?.entry ?? savedSandbox(id)

/** A change to the sandbox `id`, kept until saved or reverted. */
export function editSandbox(id: string, change: Partial<SandboxEntry> | SandboxEntry, whole = false): void {
  // One change, seen once: the copy made and the change in it (else a view sees the copy alone, then the change).
  batch(() => editInBatch(id, change, whole))
}

function editInBatch(id: string, change: Partial<SandboxEntry> | SandboxEntry, whole: boolean): void {
  if (!edits[id]) {
    const now = savedSandbox(id)
    if (!now) return
    setEdits(id, { origin: clone(now), entry: clone(now) })
  }
  if (whole) setEdits(id, 'entry', reconcile(clone(change as SandboxEntry)))
  else setEdits(id, 'entry', change)
  setEdits(id, 'error', undefined)
}

/** Its changes differ from what it was. */
export const sandboxDirty = (id: string): boolean => {
  const edit = edits[id]
  // Read whole (not unwrapped): any field changed, this is asked again.
  return !!edit && (!edit.origin || JSON.stringify(edit.entry) !== JSON.stringify(edit.origin))
}

/** Changed on disk under its changes (the agent, a hand edit). */
export const sandboxStale = (id: string): boolean => {
  const edit = edits[id]
  if (!edit?.origin || !sandboxDirty(id)) return false
  const now = savedSandbox(id)
  return !now || JSON.stringify(now) !== JSON.stringify(edit.origin)
}

export const sandboxBusy = (id: string): boolean => !!edits[id]?.busy
export const sandboxError = (id: string): string | undefined => edits[id]?.error
export const sandboxHeld = (id: string): string | undefined => edits[id]?.held

/** `reason` keeps it from being saved (its file, typed, does not read); undefined: no longer. */
export function holdSandbox(id: string, reason: string | undefined): void {
  if (edits[id]) setEdits(id, 'held', reason)
}

/** A new sandbox, not saved yet: its id (`new:<n>`). */
export function newSandbox(entry: SandboxEntry): string {
  const id = `new:${count() + 1}`
  setCount(count() + 1)
  setEdits(id, { origin: null, entry: clone(entry) })
  return id
}

/** Its changes dropped: as on disk again. */
export function revertSandbox(id: string): void {
  setEdits(id, undefined!)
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
  /** The sandboxes as on disk, this one as edited. */
  const composed = () => {
    const list = clone(saved.sandboxes ?? [])
    const at = edit.origin ? list.findIndex((one) => sandboxId(one) === sandboxId(edit.origin!)) : -1
    if (at >= 0) list[at] = entry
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
