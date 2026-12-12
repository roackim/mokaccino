import { Check, Coffee, FolderInput, FolderPlus, Plus, RefreshCw, TriangleAlert, X } from 'lucide-solid'
import { For, Match, Show, Switch, type JSX } from 'solid-js'
import type { HostState, Project, SessionInfo } from '../../../shared'
import type { MokaStatus } from '../../../shared'
import { ago } from '../format'
import { SessionIcon } from './SessionRow'
import { folderName } from '../views'

export interface HomeProps {
  /** Recent sessions shown (0: none). */
  recent: number
  projects: Project[]
  /** Newest first. */
  sessions: SessionInfo[]
  drafted: (id: string) => boolean
  onSelect: (id: string) => void
  onCreate: (project: Project) => void
  onOpenProject: () => void
  onOpenRemote: () => void
  /** Opens the settings, at a page of them if given. */
  onSettings: (page?: 'servers') => void
  /** Each remote host of a project, as it is reached: a new session waits for it. */
  hosts: Record<string, HostState>
  /** Whether moka's servers answer (the window's, read again on focus); undefined while first read. */
  status: MokaStatus | undefined
  /** The status is being read again; asks again now. */
  checking: boolean
  onRetry: () => void
  /** Starts the tour. */
  onTour: () => void
  /** Opens the command palette. */
  onCommands: () => void
}

/**
 * What the window shows with no session open, one column:
 * - the mark;
 * - the main block: before any session, "Get started" (a server that
 *   answers, a project, a session) on a trail, the next step open; after,
 *   the recent sessions and a new one per project (a server that stops
 *   answering is the window's banner, not this page's);
 * - the config's problems, if any, one line;
 * - the ways in, with their keys.
 */
export function Home(props: HomeProps) {
  const name = (project: Project) => folderName(project.path)
  const status = () => props.status
  const down = () => status()?.servers.filter((server) => !server.reachable) ?? []
  const steps = (): Step[] => [
    { id: 'server', label: 'Connect a model server', done: !!status()?.servers.some((server) => server.reachable) },
    { id: 'project', label: 'Open a project', done: props.projects.length > 0 },
    { id: 'session', label: 'Start a session', done: props.sessions.length > 0 },
  ]
  /** Before any session: the first step not done. */
  const next = () => (props.sessions.length ? undefined : steps().find((step) => !step.done)?.id)
  const startable = () =>
    props.projects.filter((project) => project.host === 'local' || props.hosts[project.host]?.state === 'ready')

  return (
    <div class="flex flex-1 overflow-y-auto">
      <div class="m-auto flex w-full max-w-[560px] flex-col gap-12 px-6 py-16">
        <div class="flex items-center gap-3" role="img" aria-label="mokaccino">
          <Coffee size={30} stroke-width={1.6} class="text-coffee" />
          <span class="text-[28px] leading-none font-semibold tracking-tight text-bright">mokaccino</span>
        </div>

        {/* Nothing until the servers are known, unless there is something to show already. */}
        <Show when={status() || props.sessions.length}>
          <Show
            when={next()}
            fallback={
              <div class="flex flex-col gap-10">
                <Show when={props.recent}>
                  <section>
                    <Heading>Recent</Heading>
                    <div class="-mx-2.5 flex flex-col">
                      <For each={props.sessions.slice(0, props.recent)}>
                        {(session, index) => (
                          <button
                            type="button"
                            class="group flex h-9 items-center gap-3 rounded-ui px-2.5 text-left hover:bg-raised"
                            onClick={() => props.onSelect(session.id)}
                          >
                            <SessionIcon session={session} drafted={props.drafted(session.id)} />
                            <span class="min-w-0 flex-1 truncate text-text group-hover:text-bright">
                              {session.title || 'New session'}
                            </span>
                            <span class="max-w-40 shrink-0 truncate text-label text-muted">
                              {name(session.project)}
                              <Show when={session.project.host !== 'local'}>:{session.project.host}</Show>
                            </span>
                            <span class="flex w-16 shrink-0 justify-end text-label text-muted">
                              <span class={index() < 9 ? 'group-hover:hidden' : ''}>{ago(session.updated)}</span>
                              <Show when={index() < 9}>
                                <span class="hidden group-hover:flex">
                                  <Keys keys={['Ctrl', String(index() + 1)]} />
                                </span>
                              </Show>
                            </span>
                          </button>
                        )}
                      </For>
                    </div>
                  </section>
                </Show>
                <Show when={props.projects.length}>
                  <section>
                    <Heading>New session</Heading>
                    <div class="flex flex-wrap gap-2">
                      <For each={props.projects}>
                        {(project) => (
                          <button
                            type="button"
                            class="button"
                            title={project.host === 'local' ? project.path : `${project.host}:${project.path}`}
                            disabled={!startable().includes(project)}
                            onClick={() => props.onCreate(project)}
                          >
                            <Plus size={14} class="text-muted" />
                            {name(project)}
                            <Show when={project.host !== 'local'}>
                              <span class="-ml-1 text-muted">:{project.host}</span>
                            </Show>
                          </button>
                        )}
                      </For>
                    </div>
                  </section>
                </Show>
              </div>
            }
          >
            {(now) => (
              <section aria-label="Get started">
                <Heading>Get started</Heading>
                {/* The steps on a trail, as the chat's lines: a circle each, a line down to the next. */}
                <For each={steps()}>
                  {(step, index) => (
                    <div class="relative flex gap-4 pb-7 last:pb-0">
                      <Show when={index() < steps().length - 1}>
                        <span
                          class={`absolute top-8 bottom-1 left-[11px] w-0.5 rounded-full ${step.done ? 'bg-done/40' : 'bg-edge'}`}
                          aria-hidden="true"
                        />
                      </Show>
                      <span
                        class={`relative mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-small font-medium ${
                          step.done
                            ? 'bg-done text-bg'
                            : step.id === now()
                              ? 'text-accent ring-1 ring-accent'
                              : 'text-muted ring-1 ring-edge'
                        }`}
                      >
                        <Show when={step.done} fallback={index() + 1}>
                          <Check size={14} stroke-width={3} />
                        </Show>
                      </span>
                      <div class="flex min-w-0 flex-1 flex-col gap-3">
                        <span class={`text-read leading-7 ${step.id === now() ? 'text-bright' : 'text-muted'}`}>{step.label}</span>
                        <Show when={step.id === now()}>
                          <Switch>
                            <Match when={step.id === 'server'}>
                              <Show
                                when={status()?.servers.length}
                                fallback={
                                  <p class="text-muted">
                                    moka talks to a model through a server: DeepSeek, OpenRouter, llama.cpp, or any
                                    OpenAI-compatible one. Add yours, with its API key.
                                  </p>
                                }
                              >
                                <p class="text-muted">None of your servers offers a model.</p>
                                <ul class="flex flex-col gap-1.5 rounded-box border border-line bg-panel px-3.5 py-2.5">
                                  <For each={down()}>
                                    {(one) => (
                                      <li class="flex min-w-0 items-center gap-2.5 text-label">
                                        <X size={13} class="shrink-0 text-failed" />
                                        <span class="shrink-0 font-mono text-small text-bright">{one.name}</span>
                                        <span class="min-w-0 truncate text-muted" title={one.error}>
                                          {one.error ?? 'no answer'}
                                        </span>
                                      </li>
                                    )}
                                  </For>
                                </ul>
                              </Show>
                              <div class="flex items-center gap-2">
                                <button type="button" class="button-primary" data-tour="server" onClick={() => props.onSettings('servers')}>
                                  {status()?.servers.length ? 'Configure servers' : 'Add a server'}
                                </button>
                                <Show when={status()?.servers.length}>
                                  <button type="button" class="button" disabled={props.checking} onClick={() => props.onRetry()}>
                                    <RefreshCw size={13} class={props.checking ? 'animate-spin' : ''} />
                                    {props.checking ? 'Checking…' : 'Check again'}
                                  </button>
                                </Show>
                              </div>
                            </Match>
                            <Match when={step.id === 'project'}>
                              <p class="text-muted">The folder the agent works in, on this machine or over SSH.</p>
                              <div class="flex items-center gap-2">
                                <button type="button" class="button-primary" onClick={() => props.onOpenProject()}>
                                  <FolderPlus size={14} /> Open a folder
                                </button>
                                <button type="button" class="button" onClick={() => props.onOpenRemote()}>
                                  <FolderInput size={14} /> Open over SSH
                                </button>
                              </div>
                            </Match>
                            <Match when={step.id === 'session'}>
                              <p class="text-muted">A conversation with the agent, in one of your projects.</p>
                              <div class="flex flex-wrap gap-2">
                                <For each={props.projects}>
                                  {(project) => (
                                    <button
                                      type="button"
                                      // One project: the step's one action; several: none louder than the others.
                                      class={props.projects.length === 1 ? 'button-primary' : 'button'}
                                      disabled={!startable().includes(project)}
                                      onClick={() => props.onCreate(project)}
                                    >
                                      <Plus size={14} /> {name(project)}
                                    </button>
                                  )}
                                </For>
                              </div>
                            </Match>
                          </Switch>
                        </Show>
                      </div>
                    </div>
                  )}
                </For>
              </section>
            )}
          </Show>
        </Show>

        <Show when={status()?.problems}>
          {(count) => (
            <button
              type="button"
              class="-mt-4 flex items-center gap-2 self-start text-label text-attention hover:underline"
              onClick={() => props.onSettings('servers')}
            >
              <TriangleAlert size={13} />
              moka's config has {count()} problem{count() === 1 ? '' : 's'}
            </button>
          )}
        </Show>

        {/* The ways in, with their keys: rows as the recent sessions', under a line. */}
        <nav class="-mx-2.5 flex flex-col border-t border-line pt-4" aria-label="Shortcuts">
          <Shortcut label="Open a project" keys={['Ctrl', 'O']} onClick={() => props.onOpenProject()} />
          <Shortcut label="Open a remote project" keys={['Ctrl', 'Shift', 'O']} onClick={() => props.onOpenRemote()} />
          <Shortcut label="Settings" keys={['Ctrl', ',']} onClick={() => props.onSettings()} />
          <Shortcut label="Commands" keys={['Ctrl', 'P']} onClick={() => props.onCommands()} />
          <Shortcut label="Take the tour" keys={[]} onClick={() => props.onTour()} />
        </nav>
      </div>
    </div>
  )
}

type Step = { id: 'server' | 'project' | 'session'; label: string; done: boolean }

function Heading(props: { children: string }) {
  return <h2 class="mb-3 text-small font-medium tracking-wide text-muted uppercase">{props.children}</h2>
}

/** A key combination as small key caps. */
function Keys(props: { keys: string[] }) {
  return (
    <span class="flex items-center gap-1">
      <For each={props.keys}>
        {(key) => (
          <kbd class="flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-line bg-raised px-1.5 font-mono text-meta text-muted">
            {key}
          </kbd>
        )}
      </For>
    </span>
  )
}

function Shortcut(props: { label: string; keys: string[]; onClick: () => void }): JSX.Element {
  return (
    <button
      type="button"
      class="group flex h-9 items-center rounded-ui px-2.5 text-left text-muted hover:bg-raised hover:text-bright"
      onClick={() => props.onClick()}
    >
      <span class="flex-1">{props.label}</span>
      <Keys keys={props.keys} />
    </button>
  )
}
