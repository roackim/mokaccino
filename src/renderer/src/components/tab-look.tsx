/**
 * How a tab shows in its row (its label, icon and color, a state) and the
 * buttons of the shown one: a chat by its title and state, a file or a
 * diff by its name, each kind in its color.
 */
import { BookOpen, Code, FileImage, FileText, GitCommitHorizontal, GitCompareArrows, MessageSquare, RefreshCw, Shield, SquareTerminal, UserCog } from 'lucide-solid'
import { Show, type JSX } from 'solid-js'
import { ACCENTS, WORKTREE, type SessionInfo } from '../../../shared'
import type { Tab } from '../layout'
import { sandboxDraft } from '../sandbox-edits'
import { baseName, fileShape } from '../views'
import type { TabLook } from './Group'
import { sessionState } from './SessionRow'
import { shortHash } from './HistoryPanel'

/**
 * The tabs' icons, by kind (a chat in its role's color first): the
 * accents' hues, so each kind reads at a glance. A diff in `attention`, as a
 * changed file in the tree.
 */
const TAB_COLORS = {
  chat: ACCENTS.orange,
  markdown: ACCENTS.blue,
  text: ACCENTS.teal,
  image: ACCENTS.violet,
  // The window's tokens (styles.css): a PDF red as a failure, a diff yellow as what waits.
  pdf: 'var(--color-failed)',
  diff: 'var(--color-attention)',
  roles: ACCENTS.blue,
  sandboxes: ACCENTS.green,
  terminal: 'var(--color-text)',
} as const

/** What the app knows of a tab beyond the tab itself. */
export interface TabFacts {
  /** A chat's session, when the window has it. */
  session?: SessionInfo
  /** A chat out of reach: its title, kept. */
  awayTitle?: string
  /** A chat's role color. */
  roleColor?: string
  /** The project's folder, where a terminal runs. */
  where?: string
  /** A file with unsaved changes. */
  dirty?: boolean
  /** A bash call's command, and whether it still runs. */
  command?: string
  running?: boolean
}

/** How a tab shows: a chat by its title and state, a file or a diff by its name. */
export function tabLookOf(tab: Tab, facts: TabFacts): TabLook {
  if (tab.kind === 'chat') {
    const session = facts.session
    const state = session ? sessionState(session) : 'none'
    const label = session?.setup ? 'Sandbox setup' : session?.title || facts.awayTitle || 'New session'
    return {
      label,
      title: label,
      icon: MessageSquare,
      tone: state === 'running' ? 'text-doing' : state === 'attention' ? 'text-attention' : undefined,
      // Its role's color, as its input's outline; else mokaccino's.
      color: facts.roleColor || TAB_COLORS.chat,
    }
  }
  if (tab.kind === 'config') return { label: 'Roles', title: "moka's roles", icon: UserCog, color: TAB_COLORS.roles }
  if (tab.kind === 'sandbox') {
    const name = sandboxDraft(tab.id)?.name || tab.id.split('/').pop()!.replace(/\.toml$/, '')
    return { label: name, title: `The sandbox ${name}`, icon: Shield, color: TAB_COLORS.sandboxes }
  }
  if (tab.kind === 'terminal') {
    const label = tab.title ?? (tab.n > 1 ? `Terminal ${tab.n}` : 'Terminal')
    const where = tab.sandbox ? `the sandbox ${tab.sandbox}` : (facts.where ?? 'the project')
    return { label, title: `${label}, in ${where}`, icon: tab.sandbox ? Shield : SquareTerminal, color: tab.sandbox ? TAB_COLORS.sandboxes : TAB_COLORS.terminal }
  }
  if (tab.kind === 'output') {
    const command = facts.command ?? 'bash'
    return {
      label: command.length > 40 ? `${command.slice(0, 40)}…` : command,
      title: `$ ${command}`,
      icon: SquareTerminal,
      tone: facts.running ? 'text-doing' : undefined,
      color: TAB_COLORS.terminal,
    }
  }
  if (tab.kind === 'commit') {
    const label = tab.hash === WORKTREE ? 'Uncommitted' : shortHash(tab.hash)
    return { label, title: tab.hash === WORKTREE ? 'The changes not committed yet' : `Commit ${tab.hash}`, icon: GitCommitHorizontal, color: TAB_COLORS.diff }
  }
  if (tab.kind === 'compare') {
    const label = `${shortHash(tab.base)} → ${shortHash(tab.compared)}`
    return { label, title: `${tab.compared} compared with ${tab.base}`, icon: GitCompareArrows, color: TAB_COLORS.diff }
  }
  const shape = fileShape(tab.path)
  return {
    label: baseName(tab.path),
    title: tab.path,
    icon: shape === 'image' ? FileImage : FileText,
    color: TAB_COLORS[shape],
    dirty: !!facts.dirty,
  }
}

/** The shown tab's buttons, at the end of its row: a file's or a diff's (none for the others). */
export function TabActions(props: {
  tab: Tab
  /** A Markdown file shown as its source. */
  source: boolean
  onSource: () => void
  onAgain: () => void
  onOpenFile: (path: string) => void
}) {
  const path = () =>
    props.tab.kind === 'file' ? props.tab.path : props.tab.kind === 'commit' || props.tab.kind === 'compare' ? (props.tab.path ?? '') : undefined
  const file = () => path() ?? ''
  return (
    <Show when={path() !== undefined}>
      <>
        <Show when={props.tab.kind === 'file' && fileShape(file()) === 'markdown'}>
          <RowButton title={props.source ? 'Show it rendered' : 'Show its source'} onClick={() => props.onSource()}>
            {props.source ? <BookOpen size={14} /> : <Code size={14} />}
          </RowButton>
        </Show>
        <Show when={props.tab.kind !== 'file' && file()}>
          <RowButton title="Open the file" onClick={() => props.onOpenFile(file())}>
            <FileText size={14} />
          </RowButton>
        </Show>
        <RowButton title="Read it again" onClick={() => props.onAgain()}>
          <RefreshCw size={13} />
        </RowButton>
      </>
    </Show>
  )
}

/** A small icon button in a tab row. */
function RowButton(props: { title: string; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      class="flex h-7 w-7 items-center justify-center rounded-ui hover:bg-hover hover:text-text"
      title={props.title}
      aria-label={props.title}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  )
}
