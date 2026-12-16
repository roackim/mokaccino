/**
 * The project's tabs, as VS Code's editor groups (workspace.todo): a tab is
 * a tab (a chat, a file, a file against the last commit); groups side by
 * side, each with its tabs and the one shown; one group has the focus and
 * gets what opens. One layout per project. Plain functions: each returns a
 * new layout.
 *
 * A tab opens as a preview (FOUNDATIONAL_DECISIONS.md, 2026-12-12): one per
 * group, replaced by the next preview opened there, kept once used.
 */

export type Tab =
  | { kind: 'chat'; id: string }
  /** A file of the project; `place` moka: of mokaccino's moka config (a sandbox's, `sandboxes/gpu.toml`). */
  | { kind: 'file'; path: string; place?: 'moka' }
  /**
   * A commit against its first parent (`hash` WORKTREE: the uncommitted
   * changes, HEAD against the files on disk); `path`: the file shown.
   */
  | { kind: 'commit'; hash: string; path?: string }
  /** Two states compared: `base` the reference (FOUNDATIONAL_DECISIONS.md, 2026-12-12); `path`: the file shown. */
  | { kind: 'compare'; base: string; compared: string; path?: string }
  /** moka's roles, edited as in the settings. */
  | { kind: 'config'; page: 'roles' }
  /** One sandbox, edited (`sandbox-edits.ts`): its file in moka's config, or `new:<n>` before it is saved. */
  /**
   * A terminal (the core's id), its number in the project ("Terminal 2"),
   * the sandbox it runs in; `title`: what it does (a sandbox's build).
   */
  | { kind: 'terminal'; id: string; n: number; sandbox?: string; title?: string }
  /** A bash call's output, read only (`session`'s call `call`); not kept across restarts. */
  | { kind: 'output'; session: string; call: string }

export interface Group {
  tabs: Tab[]
  /** The key of the tab shown. */
  active?: string
  /** Its share of the width (the groups' sizes are weights). */
  size: number
  /** The key of its preview tab: the next preview opened in the group takes its place. */
  preview?: string
}

export interface Layout {
  groups: Group[]
  /** The group with the focus: what opens goes there. */
  focused: number
}

/** At most this many groups side by side. */
export const MAX_GROUPS = 4

export const tabKey = (tab: Tab): string =>
  tab.kind === 'chat' || tab.kind === 'terminal'
    ? `${tab.kind}:${tab.id}`
    : tab.kind === 'config'
      ? `config:${tab.page}`
      : tab.kind === 'commit'
        ? `commit:${tab.hash}`
        : tab.kind === 'compare'
          ? `compare:${tab.base}..${tab.compared}`
          : tab.kind === 'output'
            ? `output:${tab.session}:${tab.call}`
            : tab.place === 'moka'
              ? `moka:${tab.path}`
              : `file:${tab.path}`

export const emptyLayout = (): Layout => ({ groups: [{ tabs: [], size: 1 }], focused: 0 })

/** Where a tab is: its group and place, or undefined. */
export function findTab(layout: Layout, key: string): { group: number; index: number } | undefined {
  for (const [group, one] of layout.groups.entries()) {
    const index = one.tabs.findIndex((tab) => tabKey(tab) === key)
    if (index >= 0) return { group, index }
  }
  return undefined
}

/** The tab a group shows. */
export function shownTab(group: Group | undefined): Tab | undefined {
  return group?.tabs.find((tab) => tabKey(tab) === group.active) ?? group?.tabs[0]
}

const copy = (layout: Layout): Layout => ({
  focused: layout.focused,
  groups: layout.groups.map((group) => ({ ...group, tabs: [...group.tabs] })),
})

/** How a tab opens: as a preview or kept; `held`: a preview that may not be replaced (unsaved, running). */
export interface Opening {
  preview?: boolean
  held?: (key: string) => boolean
}

/**
 * Opens `tab`: shown where it already is (that group gets the focus; opened
 * kept, a preview there is kept), else added after the shown tab of the
 * focused group (or of `group`). As a preview, it takes the place of the
 * group's preview, unless that one is `held`: then that one is kept.
 */
export function openTab(layout: Layout, tab: Tab, group = layout.focused, how: Opening = {}): Layout {
  const next = copy(layout)
  const key = tabKey(tab)
  const found = findTab(next, key)
  if (found) {
    const there = next.groups[found.group]!
    // The same tab, perhaps another file shown in it (a comparison's).
    there.tabs[found.index] = tab
    there.active = key
    if (!how.preview && there.preview === key) there.preview = undefined
    next.focused = found.group
    return next
  }
  const target = next.groups[Math.min(group, next.groups.length - 1)]!
  const old = target.preview
  const replaced = how.preview && old !== undefined && !how.held?.(old) ? target.tabs.findIndex((one) => tabKey(one) === old) : -1
  if (replaced >= 0) target.tabs[replaced] = tab
  else {
    const at = target.tabs.findIndex((one) => tabKey(one) === target.active)
    target.tabs.splice(at < 0 ? target.tabs.length : at + 1, 0, tab)
  }
  target.active = key
  // A held preview not replaced is kept: the group has one preview, the new one.
  if (how.preview) target.preview = key
  next.focused = next.groups.indexOf(target)
  return next
}

/** Puts `tab` in the place of `key` (a comparison swapped, another file shown in it): shown, kept as it was. */
export function replaceTab(layout: Layout, key: string, tab: Tab): Layout {
  const found = findTab(layout, key)
  if (!found) return layout
  const next = copy(layout)
  const group = next.groups[found.group]!
  const other = findTab(next, tabKey(tab))
  // Already open elsewhere: that one is shown, this one goes.
  if (other && tabKey(tab) !== key) return showTab(closeTab(next, key), tabKey(tab))
  group.tabs[found.index] = tab
  if (group.active === key) group.active = tabKey(tab)
  if (group.preview === key) group.preview = tabKey(tab)
  return next
}

/** Keeps `key` if it is its group's preview (it was used). */
export function keepTab(layout: Layout, key: string): Layout {
  const found = findTab(layout, key)
  if (!found || layout.groups[found.group]!.preview !== key) return layout
  const next = copy(layout)
  next.groups[found.group]!.preview = undefined
  return next
}

/** Whether `key` is its group's preview. */
export const isPreview = (layout: Layout | undefined, key: string): boolean =>
  !!layout?.groups.some((group) => group.preview === key)

/** Shows `key` in its group, which gets the focus. */
export function showTab(layout: Layout, key: string): Layout {
  const found = findTab(layout, key)
  if (!found) return layout
  const next = copy(layout)
  next.groups[found.group]!.active = key
  next.focused = found.group
  return next
}

export function focusGroup(layout: Layout, group: number): Layout {
  if (group === layout.focused || !layout.groups[group]) return layout
  return { ...copy(layout), focused: group }
}

/** Closes `key`: its neighbor is shown; an emptied group goes (never the last one). */
export function closeTab(layout: Layout, key: string): Layout {
  const found = findTab(layout, key)
  if (!found) return layout
  const next = copy(layout)
  const group = next.groups[found.group]!
  group.tabs.splice(found.index, 1)
  if (group.preview === key) group.preview = undefined
  if (group.active === key) {
    const neighbor = group.tabs[Math.min(found.index, group.tabs.length - 1)]
    group.active = neighbor ? tabKey(neighbor) : undefined
  }
  return dropEmpty(next, found.group)
}

/** Closes every tab `drop` says (a deleted chat). */
export function closeWhere(layout: Layout, drop: (tab: Tab) => boolean): Layout {
  let next = layout
  for (const group of layout.groups) for (const tab of group.tabs) if (drop(tab)) next = closeTab(next, tabKey(tab))
  return next
}

/** `path` is `item` or inside it (a folder). */
export const within = (path: string, item: string): boolean => path === item || path.startsWith(`${item}/`)

/** The files' tabs at or under `from` follow it to `to` (a rename, a move in the file tree). */
export function movePaths(layout: Layout, from: string, to: string): Layout {
  const next = copy(layout)
  for (const group of next.groups) {
    group.tabs = group.tabs.map((tab) => {
      if (tab.kind !== 'file' || tab.place || !within(tab.path, from)) return tab
      const moved = { ...tab, path: to + tab.path.slice(from.length) }
      if (group.active === tabKey(tab)) group.active = tabKey(moved)
      if (group.preview === tabKey(tab)) group.preview = tabKey(moved)
      return moved
    })
  }
  return next
}

function dropEmpty(layout: Layout, group: number): Layout {
  if (layout.groups[group]!.tabs.length || layout.groups.length === 1) return layout
  const size = layout.groups[group]!.size
  layout.groups.splice(group, 1)
  // Its width goes to the group that takes its place.
  const heir = layout.groups[Math.min(group, layout.groups.length - 1)]!
  heir.size += size
  // The focus stays on its group; the emptied one's goes to its heir.
  if (layout.focused > group) layout.focused--
  else if (layout.focused === group) layout.focused = layout.groups.indexOf(heir)
  return layout
}

/**
 * Moves `key` into group `to` (at `index`, else after its shown tab), or
 * into a new group beside it (`side`). The tab is shown and its group
 * focused; the group it left goes if it is empty. A dragged tab is used:
 * kept.
 */
export function moveTab(layout: Layout, key: string, to: number, side: 'left' | 'right' | 'center', index?: number): Layout {
  const found = findTab(layout, key)
  if (!found || !layout.groups[to]) return layout
  const next = copy(layout)
  const from = next.groups[found.group]!
  const [tab] = from.tabs.splice(found.index, 1)
  if (from.preview === key) from.preview = undefined
  if (from.active === key) {
    const neighbor = from.tabs[Math.min(found.index, from.tabs.length - 1)]
    from.active = neighbor ? tabKey(neighbor) : undefined
  }
  let target: Group
  if (side === 'center' || next.groups.length >= MAX_GROUPS) {
    target = next.groups[to]!
    // Dropped on a tab: in its place (within a group, as VS Code: dragged right, after it; left, before it).
    // Else after the shown tab, or last.
    const shown = target.tabs.findIndex((one) => tabKey(one) === target.active)
    const at = index ?? (shown < 0 ? target.tabs.length : shown + 1)
    target.tabs.splice(Math.max(0, Math.min(at, target.tabs.length)), 0, tab!)
  } else {
    // A new group, half of the one it splits.
    const split = next.groups[to]!
    split.size /= 2
    target = { tabs: [tab!], size: split.size }
    next.groups.splice(side === 'left' ? to : to + 1, 0, target)
  }
  target.active = key
  const emptied = next.groups.indexOf(from)
  next.focused = next.groups.indexOf(target)
  if (!from.tabs.length && next.groups.length > 1) {
    dropEmpty(next, emptied)
    next.focused = next.groups.indexOf(target)
  }
  return next
}

/** Moves the edge between groups `left` and `left + 1` by `share` of their sum (a weight). */
export function resizeGroups(layout: Layout, left: number, share: number): Layout {
  const a = layout.groups[left]
  const b = layout.groups[left + 1]
  if (!a || !b) return layout
  const next = copy(layout)
  const total = a.size + b.size
  const size = Math.min(total * 0.85, Math.max(total * 0.15, a.size + share * total))
  next.groups[left]!.size = size
  next.groups[left + 1]!.size = total - size
  return next
}

/** Every chat open in the layout, by group order. */
export function openChats(layout: Layout | undefined): string[] {
  return (layout?.groups ?? []).flatMap((group) => group.tabs.flatMap((tab) => (tab.kind === 'chat' ? [tab.id] : [])))
}

/** A layout read back from storage: anything malformed dropped. */
export function readLayout(value: unknown): Layout | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { groups, focused } = value as Partial<Layout>
  if (!Array.isArray(groups)) return undefined
  const kept = groups
    .map((group) => ({
      tabs: (Array.isArray(group?.tabs) ? group.tabs : []).filter(
        (tab: Tab) =>
          (tab?.kind === 'chat' && typeof tab.id === 'string') ||
          (tab?.kind === 'file' && typeof tab.path === 'string' && (tab.place === undefined || tab.place === 'moka')) ||
          (tab?.kind === 'commit' && typeof tab.hash === 'string' && (tab.path === undefined || typeof tab.path === 'string')) ||
          (tab?.kind === 'compare' && typeof tab.base === 'string' && typeof tab.compared === 'string' && (tab.path === undefined || typeof tab.path === 'string')) ||
          (tab?.kind === 'config' && tab.page === 'roles') ||
          (tab?.kind === 'terminal' && typeof tab.id === 'string' && typeof tab.n === 'number'),
      ),
      active: typeof group?.active === 'string' ? group.active : undefined,
      size: typeof group?.size === 'number' && group.size > 0 ? group.size : 1,
      preview: typeof group?.preview === 'string' ? group.preview : undefined,
    }))
    .map((group) => (group.tabs.some((tab: Tab) => tabKey(tab) === group.preview) ? group : { ...group, preview: undefined }))
    .filter((group) => group.tabs.length)
  if (!kept.length) return undefined
  return { groups: kept, focused: Math.min(Math.max(0, Number(focused) || 0), kept.length - 1) }
}

/** The terminals' ids in a layout. */
export const terminalIds = (layout: Layout | undefined): string[] =>
  (layout?.groups ?? []).flatMap((group) => group.tabs.flatMap((tab) => (tab.kind === 'terminal' ? [tab.id] : [])))

/** The number for a new terminal of the layout: one more than its highest. */
export const nextTerminal = (layout: Layout | undefined): number =>
  Math.max(0, ...(layout?.groups ?? []).flatMap((group) => group.tabs.flatMap((tab) => (tab.kind === 'terminal' ? [tab.n] : [])))) + 1
