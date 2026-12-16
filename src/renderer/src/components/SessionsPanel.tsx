import { Plus } from 'lucide-solid'
import { For, Show } from 'solid-js'
import type { SessionInfo } from '../../../shared'
import { SessionRow } from './SessionRow'

export interface SessionsPanelProps {
  /** The project's sessions, newest first. */
  sessions: SessionInfo[]
  /** Its name, for the new session's button. */
  name: string
  /** A new session can start (a remote host reached). */
  ready: boolean
  active?: string
  onSelect: (id: string) => void
  onCreate: () => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
  onReset?: (id: string) => void
  drafted: (id: string) => boolean
}

/**
 * The project's sessions in the project panel: all of them (the sidebar
 * shows a few per project), as the sidebar's rows, a new one on top. Where
 * to switch chats with the sidebar hidden, beside the project's files.
 */
export function SessionsPanel(props: SessionsPanelProps) {
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="shrink-0 px-2 pb-1">
        <button
          type="button"
          class="flex h-7 w-full items-center gap-1.5 rounded-ui px-1.5 text-left text-muted hover:bg-raised hover:text-text disabled:pointer-events-none disabled:opacity-50"
          title={`New session in ${props.name}`}
          disabled={!props.ready}
          onClick={() => props.onCreate()}
        >
          <Plus size={14} class="shrink-0" />
          New session
        </button>
      </div>
      <nav class="min-h-0 flex-1 overflow-y-auto px-2 pb-4" aria-label={`${props.name}'s sessions`}>
        <Show when={props.sessions.length} fallback={<div class="px-1.5 text-label text-muted">No session yet.</div>}>
          <For each={props.sessions}>
            {(session) => (
              <SessionRow
                session={session}
                active={props.active}
                onSelect={props.onSelect}
                onRename={props.onRename}
                onDelete={props.onDelete}
                onReset={props.onReset}
                drafted={props.drafted}
              />
            )}
          </For>
        </Show>
      </nav>
    </div>
  )
}
