/**
 * moka's config as the settings edit it (FOUNDATIONAL_DECISIONS.md): read
 * once, each part (servers, roles, context, MCP, sandboxes) edited as a
 * draft, kept while the pages change, saved over what was read only, then
 * checked by moka. Module state: the pages and panels share it.
 */
import { createSignal } from 'solid-js'
import { createStore, reconcile, unwrap } from 'solid-js/store'
import { CHANGED_ON_DISK, type ConfigProblem, type MokaConfig, type MokaParts, type RoleEntry, type SandboxEntry } from '../../shared'
import { api } from './api'
import { errorText } from './notices'

export type MokaPart = keyof MokaParts

/** Where a page opens on: an entry, by name (and project, for a project's own). */
/** Which role or sandbox to unfold: its name, and its project when it is a project's own. */
export interface ConfigFocus {
  name: string
  project?: string
}

const [loaded, setLoaded] = createSignal<MokaConfig>()
const [saved, setSaved] = createStore<Partial<MokaParts>>({})
const [drafts, setDrafts] = createStore<Partial<MokaParts>>({})
/** For the other moka pages (Sandboxes): the config as read, and the drafts. */
export { drafts, loaded, saved, setDrafts, stale, status, unreadable }
const [problems, setProblems] = createSignal<ConfigProblem[]>([])
const [status, setStatus] = createStore<Partial<Record<MokaPart, { busy?: boolean; error?: string; done?: boolean }>>>({})
let loading: Promise<void> | undefined
/** Per part: the files changed on disk under unsaved changes (the agent, a hand edit). */
const [stale, setStale] = createStore<Partial<Record<MokaPart, boolean>>>({})
/**
 * Per part: what keeps it from being saved (a raw file being typed that is
 * not TOML yet), by where it is typed; none: it can be saved.
 */
const [holds, setHolds] = createStore<Partial<Record<MokaPart, Record<string, string | undefined>>>>({})

/** `reason` keeps `part` from being saved (undefined: no longer), said by `where`. */
export function holdSave(part: MokaPart, where: string, reason: string | undefined): void {
  setHolds(part, (now) => ({ ...now, [where]: reason }))
}

/** Why `part` cannot be saved now, if anything keeps it. */
export const held = (part: MokaPart): string | undefined => Object.values(holds[part] ?? {}).find(Boolean)

/** Why moka's config could not be read (a page says so, rather than "Reading…" for ever). */
const [unreadable, setUnreadable] = createSignal<string>()

/** A deep copy, as plain data (a store's proxy unwrapped; `undefined` fields dropped, as saving does). */
export const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(unwrap(value))) as T

const PARTS: MokaPart[] = ['servers', 'roles', 'context', 'mcp', 'sandboxes']

/**
 * Reads moka's config (once; again with `force`, as when it changes on
 * disk). A part with no unsaved change takes what is read; one with
 * changes keeps them, and what it was read as (its save is refused over
 * other changes), and is marked `stale` when the files differ.
 */
export function load(force = false): Promise<void> {
  if (loading && !force) return loading
  loading = api.mokaConfig().then(
    (config) => {
      setUnreadable(undefined)
      setLoaded(config)
      const parts: MokaParts = {
        servers: config.servers,
        roles: config.roles,
        context: config.context.values,
        mcp: config.mcp,
        sandboxes: config.sandboxes,
      }
      for (const part of PARTS) {
        if (mokaDirty(part)) {
          if (JSON.stringify(parts[part]) !== JSON.stringify(saved[part])) setStale(part, true)
          continue
        }
        setSaved(part, reconcile(clone(parts[part])) as never)
        setDrafts(part, reconcile(clone(parts[part])) as never)
        setStale(part, false)
      }
      setProblems(config.problems)
    },
    (error: unknown) => {
      // Not kept: the next page or change reads again.
      loading = undefined
      setUnreadable(errorText(error))
    },
  )
  return loading
}

// Changed on disk (a save, the agent of a setup session, a hand edit): read again, once read at all.
api.onMokaChanged(() => {
  if (loading) void load(true)
})

export function mokaDirty(part: MokaPart): boolean {
  return drafts[part] !== undefined && JSON.stringify(drafts[part]) !== JSON.stringify(saved[part])
}

/** Which file each part is: moka's problems are found by it. */
export const FILES: Record<MokaPart, (file: string) => boolean> = {
  servers: (file) => file === 'servers.toml',
  roles: (file) => /^(projects\/[^/]+\/)?roles\//.test(file),
  context: (file) => file === 'context.toml',
  mcp: (file) => file === 'mcp.toml',
  sandboxes: (file) => /^(projects\/[^/]+\/)?sandboxes\//.test(file),
}

export function mokaProblems(part: MokaPart): ConfigProblem[] {
  return problems().filter((problem) => problem.file !== null && FILES[part](problem.file))
}

/** moka's problems that belong to no form (sandboxes, other files, none). */
export function otherProblems(): ConfigProblem[] {
  return problems().filter((problem) => problem.file === null || !Object.values(FILES).some((is) => is(problem.file!)))
}

/** Saves a part; refused when its files changed since read, unless `over` (the user's choice). */
export async function save(part: MokaPart, onSaved: () => void, over = false): Promise<void> {
  setStatus(part, reconcile({ busy: true }))
  try {
    const value = clone(unwrap(drafts[part]))
    const base = over || saved[part] === undefined ? undefined : JSON.stringify(saved[part])
    const { problems: found, part: now } = await api.saveMoka(part, value as never, base)
    // What is on disk now: the base of the next save; the form too, unless typed into meanwhile.
    if (JSON.stringify(drafts[part]) === JSON.stringify(value)) setDrafts(part, reconcile(clone(now)) as never)
    setSaved(part, reconcile(clone(now)) as never)
    setStale(part, false)
    setProblems(found)
    // The sandbox files as now written (the File view), without touching the other parts' drafts.
    if (part === 'sandboxes') {
      const read = await api.mokaConfig().catch(() => undefined)
      if (read) setLoaded((config) => config && { ...config, sandboxFiles: read.sandboxFiles, unread: read.unread })
    }
    setStatus(part, reconcile({ done: true }))
    onSaved()
  } catch (failure) {
    const why = errorText(failure)
    if (why === CHANGED_ON_DISK) setStale(part, true)
    setStatus(part, reconcile(why === CHANGED_ON_DISK ? {} : { error: why }))
  }
}

/**
 * Saves `value` as the whole part: one entry changed over what was read (a
 * server saved alone), the rest as on disk. The drafts take it once saved,
 * and are left as they were if not. Why it failed, or nothing.
 */
export async function saveValue<P extends MokaPart>(part: P, value: MokaParts[P], onSaved: () => void): Promise<string | undefined> {
  const before = clone(drafts[part])
  setDrafts(part, reconcile(clone(value)) as never)
  await save(part, onSaved)
  if (status[part]?.done) return undefined
  setDrafts(part, reconcile(before) as never)
  if (!stale[part]) return status[part]?.error ?? 'Not saved.'
  // Changed on disk meanwhile: read again (nothing else is unsaved), then the user saves once more.
  setStale(part, false)
  void load(true)
  return 'The file changed on disk: read again. Save once more to write yours over it.'
}

/**
 * Copies a role or a sandbox into a project (`projects/<key>/`): same name,
 * so it replaces the global one there, until renamed. Saved at once when
 * the part has no unsaved change; else added to the drafts, for the user's
 * save. A copy already there is left as it is. Its name and project, to open it.
 */
export async function copyToProject(
  part: 'roles' | 'sandboxes',
  entry: RoleEntry | SandboxEntry,
  project: { path: string; host: string },
  onSaved: () => void,
): Promise<ConfigFocus> {
  const key = await api.mokaProject(project.path, project.host, true)
  const focus = { name: entry.name, project: key }
  const list = (drafts[part] ?? []) as (RoleEntry | SandboxEntry)[]
  if (list.some((one) => one.name === entry.name && one.project === key)) return focus
  const copy = { ...clone(unwrap(entry)), scope: 'local' as const, project: key }
  const dirty = mokaDirty(part)
  setDrafts(part, list.length, copy as never)
  if (!dirty) await save(part, onSaved)
  return focus
}

/** The unsaved changes dropped; stale, what is on disk now is read. */
export function revert(part: MokaPart): void {
  setDrafts(part, reconcile(clone(saved[part])) as never)
  setStatus(part, reconcile({}))
  if (stale[part]) void load(true)
}

/** A free name: `base`, else `base-2`… */
export function freeName(base: string, taken: string[]): string {
  let name = base
  for (let n = 2; taken.includes(name); n++) name = `${base}-${n}`
  return name
}

/** A role's or a sandbox's file in moka's config folder: its project's own (`scope` local) or global. */
export function entryFile(part: 'roles' | 'sandboxes', entry: { name: string; scope?: string; project?: string }): string {
  return entry.scope === 'local' ? `projects/${entry.project}/${part}/${entry.name}.toml` : `${part}/${entry.name}.toml`
}
