import { FileText, MessageSquare, RefreshCw } from 'lucide-solid'
import { createResource, For, Match, Show, Switch, type JSX } from 'solid-js'
import { addedDiff, decodeText, type SessionEdit } from '../views'
import { Diff } from './Diff'

/** A file against the last commit: git's diff, or the whole file when git does not know it yet. */
export function GitDiffView(props: { session: string; path: string; refresh: number; onOpenFile: () => void }) {
  const [diff, { refetch }] = createResource(
    () => ({ session: props.session, path: props.path, refresh: props.refresh }),
    async ({ session, path }) => {
      const diff = await window.mokaccino.diff(session, path)
      if (diff !== '') return diff
      // Untracked (or unchanged): the file whole, as added, when it is there.
      const file = await window.mokaccino.bytes(session, path).catch(() => undefined)
      const text = file?.data === undefined ? null : decodeText(file.data)
      return text ? addedDiff(path, text) : ''
    },
  )
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <Header path={props.path} what="against the last commit">
        <IconButton title="Open the file" onClick={props.onOpenFile}>
          <FileText size={13} />
        </IconButton>
        <IconButton title="Read it again" onClick={() => void refetch()}>
          <RefreshCw size={13} />
        </IconButton>
      </Header>
      <div class="min-h-0 flex-1 overflow-auto p-2">
        <Switch>
          <Match when={diff.error as Error | undefined}>{(error) => <Note>Cannot read it: {error().message}</Note>}</Match>
          <Match when={diff.loading && !diff.latest}>
            <Note>Reading…</Note>
          </Match>
          <Match when={diff() === null}>
            <Note>No repository here, or no commit yet.</Note>
          </Match>
          <Match when={diff() === ''}>
            <Note>No change since the last commit.</Note>
          </Match>
          <Match when={diff()}>{(text) => <Diff diff={text()} />}</Match>
        </Switch>
      </div>
    </div>
  )
}

/** What this session's edits did to a file, one diff per edit, each with its line in the chat. */
export function EditsView(props: { path: string; edits: SessionEdit[]; onJump: (call: string) => void; onOpenFile: () => void }) {
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <Header path={props.path} what="this session's edits">
        <IconButton title="Open the file" onClick={props.onOpenFile}>
          <FileText size={13} />
        </IconButton>
      </Header>
      <div class="min-h-0 flex-1 overflow-auto p-2">
        <Show when={props.edits.length} fallback={<Note>This session has not changed it.</Note>}>
          <For each={props.edits}>
            {(edit, index) => (
              <div class="mb-3">
                <div class="flex h-7 items-center gap-2 px-1 text-small whitespace-nowrap text-muted">
                  <span class="min-w-0 truncate">
                    {edit.name === 'write' ? 'Written' : 'Edit'} {index() + 1} of {props.edits.length}
                  </span>
                  <span class="flex-1" />
                  <button type="button" class="flex shrink-0 items-center gap-1 rounded-ui px-1.5 hover:bg-hover hover:text-text" onClick={() => props.onJump(edit.call)}>
                    <MessageSquare size={12} />
                    Show in the chat
                  </button>
                </div>
                <Show
                  when={edit.diff || (edit.content !== undefined && addedDiff(props.path, edit.content))}
                  fallback={<Note>Written whole: no diff kept.</Note>}
                >
                  {(diff) => <Diff diff={diff()} />}
                </Show>
              </div>
            )}
          </For>
        </Show>
      </div>
    </div>
  )
}

function Header(props: { path: string; what: string; children: JSX.Element }) {
  return (
    <div class="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3 text-small text-muted">
      <span class="min-w-0 truncate font-mono" title={props.path}>
        {props.path}
      </span>
      <span class="min-w-0 flex-1 truncate">{props.what}</span>
      {props.children}
    </div>
  )
}

function IconButton(props: { title: string; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      class="flex h-6 w-6 shrink-0 items-center justify-center rounded-ui hover:bg-hover hover:text-text"
      title={props.title}
      aria-label={props.title}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  )
}

function Note(props: { children: JSX.Element }) {
  return <div class="p-2 text-label text-muted">{props.children}</div>
}
