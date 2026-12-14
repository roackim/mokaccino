/**
 * A chat in its tab: its transcript, what waits for the user (an approval,
 * questions), the notes above the input (a stale config, a message being
 * edited), and its message input with the session's settings. One per open
 * tab; the app's state and actions come in `app`.
 */
import { ArrowDown, Pencil, RefreshCw } from 'lucide-solid'
import { createMemo, createSignal, onCleanup, Show, type Setter } from 'solid-js'
import type { SetStoreFunction } from 'solid-js/store'
import { busyStatus, projectKey, type Answers, type ModelChoice, type NamedChoice, type Numbered, type PastedImage, type Project, type SessionInfo } from '../../../shared'
import { api } from '../api'
import { refusal } from '../images'
import { unmention } from '../mentions'
import { ask, call, errorText } from '../notices'
import { emptyTranscript, shells, waiting, type Transcript as Model } from '../transcript'
import { ActionsProvider } from './Actions'
import { Shells } from './Shells'
import { Input } from './Input'
import { MessageMap } from './MessageMap'
import { Pending, type AnswerBinding } from './Pending'
import { QueuedMessages } from './QueuedMessages'
import type { PageId as SettingsPageId } from './SettingsPage'
import { modelOf, SettingsRow, type Change } from './SettingsRow'
import { SetupCard } from './SetupCard'
import { Transcript } from './Transcript'

/** What moka offers in a project (`moka list`), for the bottom bar. */
export interface Lists {
  models?: ModelChoice[]
  roles?: NamedChoice[]
  sandboxes?: NamedChoice[]
  error?: string
}

/** A session's transcript, built from its events once it is first opened, then kept live. */
export interface View {
  transcript: Model
  apply: (numbered: Numbered) => void
  /** Live events held while the past ones load (fold skips what it has). */
  held: Numbered[] | undefined
}

/** A message being edited: what sending drops, and the draft set aside meanwhile. */
export interface Edit {
  id: string
  after: number
  compacted: boolean
  draft: string
  images: PastedImage[]
}

/** Each open chat's own: its scroller, whether it keeps to the bottom, its message input. */
export interface Pane {
  scroller?: HTMLDivElement
  stick: boolean
  input?: HTMLTextAreaElement
}

/** What a chat pane takes from the app. */
export interface ChatApp {
  sessions: Record<string, SessionInfo>
  outOfReach: Record<string, { title: string; host: string }>
  viewOf: (id: string) => View
  answerings: () => Record<string, AnswerBinding | null>
  setAnswerings: Setter<Record<string, AnswerBinding | null>>
  paneOf: (id: string) => Pane
  editing: Record<string, Edit>
  startEdit: (session: string, id: string) => void
  endEdit: (session: string) => void
  drafts: Record<string, string>
  setDrafts: SetStoreFunction<Record<string, string>>
  draftImages: Record<string, PastedImage[]>
  setDraftImages: SetStoreFunction<Record<string, PastedImage[]>>
  failures: Record<string, string>
  setFailures: SetStoreFunction<Record<string, string>>
  lists: Record<string, Lists>
  loadLists: (project: Project) => void
  roleColor: (session: SessionInfo) => string | undefined
  configure: (id: string, change: Change) => void
  setup: (from: string | Project, sandbox?: string, text?: string) => Promise<void>
  /** The sandbox `name`'s tab (the project's own first). */
  openSandboxNamed: (name: string) => void
  /** A new sandbox's tab; `describe`: to the agent. */
  createSandbox: (describe?: boolean) => void
  /** The Sandboxes panel, open. */
  showSandboxes: () => void
  useSandbox: (id: string, name: string) => Promise<void>
  openSettings: (page?: SettingsPageId) => void
  openFile: (path: string) => void
  /** Shows chat `session`'s bash call `call` in a terminal tab, read only. */
  openOutput: (session: string, call: string) => void
  /** An edit's diff shows open once decided (the settings'). */
  expandEdits: () => boolean
  /** An image a tool read shows in the chat (the settings'). */
  previewImages: () => boolean
  isFile: (path: string) => Promise<boolean>
}

/** A chat in its tab: its transcript, what waits for the user, its message input. One per open tab. */
export function ChatPane(p: { id: string; app: ChatApp }) {
  const {
    sessions,
    outOfReach,
    viewOf,
    answerings,
    setAnswerings,
    paneOf,
    editing,
    startEdit,
    endEdit,
    drafts,
    setDrafts,
    draftImages,
    setDraftImages,
    failures,
    setFailures,
    lists,
    loadLists,
    roleColor,
    configure,
    openSandboxNamed,
    createSandbox,
    showSandboxes,
    useSandbox,
    openFile,
    isFile,
    openOutput,
    expandEdits,
    previewImages,
    // eslint-disable-next-line solid/reactivity -- the app's state and actions, the same for the pane's life
  } = p.app
  const session = () => sessions[p.id]!
  const chat = () => viewOf(p.id)
  const busy = () => busyStatus(sessions[p.id]?.status)
  const pend = () => waiting(chat().transcript, sessions[p.id]?.status)
  const answer = () => answerings()[p.id] ?? null
  // eslint-disable-next-line solid/reactivity -- a pane is made for one chat; another chat, another pane
  const pane = paneOf(p.id)
  let root!: HTMLDivElement
  /** The transcript is scrolled to its end (else "Jump to the latest"). */
  const [atEnd, setAtEnd] = createSignal(true)
  const [scroller, setScroller] = createSignal<HTMLDivElement>()
  /** The transcript's scroll position at its last scroll event. */
  let lastTop = 0
  /** The messages you sent, as shown (an edit hides those after the one edited). */
  const sent = createMemo(() => {
    const items = chat()?.transcript.items ?? []
    const cut = editing[p.id]?.id
    const at = cut ? items.findIndex((item) => item.kind === 'user' && item.id === cut) : -1
    return (at < 0 ? items : items.slice(0, at)).flatMap((item) => (item.kind === 'user' ? [item.text] : []))
  })
  const toEnd = () => {
    const element = pane.scroller
    if (!element) return
    pane.stick = true
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
  }
  return (
    <div ref={root} class="chat-pane flex min-h-0 flex-1 flex-col">
      <Show when={!sessions[p.id] && outOfReach[p.id]}>
        {(gone) => (
          <p role="status" class="m-auto max-w-md p-8 text-center text-label text-muted">
            {gone().host} is out of reach: this chat comes back when it answers.
          </p>
        )}
      </Show>
      <Show when={sessions[p.id]}>
      {/* The transcript fades into the black above the composer as it scrolls. */}
      <div class="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={(element) => {
            pane.scroller = element
            setScroller(element)
            // The content grew, or the view shrank (a panel above the input): kept at the end.
            const observer = new ResizeObserver(() => {
              if (pane.stick) element.scrollTop = element.scrollHeight
            })
            observer.observe(element)
            queueMicrotask(() => element.firstElementChild && observer.observe(element.firstElementChild))
            onCleanup(() => observer.disconnect())
          }}
          class="mr-1.5 flex-1 overflow-y-auto"
          onScroll={() => {
            const element = pane.scroller
            if (!element) return
            // Let go only when the view moved up (the user): content that grew since the
            // last scroll leaves it far from the end without anyone scrolling away.
            const top = element.scrollTop
            const near = element.scrollHeight - top - element.clientHeight < 40
            pane.stick = near || (pane.stick && top >= lastTop - 1)
            lastTop = top
            setAtEnd(pane.stick)
          }}
        >
          <div>
            <Show
              when={chat()?.transcript.items.length}
              fallback={
                <div class="pt-[30vh] text-center text-muted">
                  <div class="text-text">{session().setup ? 'Sandbox setup' : session().title || 'New session'}</div>
                  <div class="font-mono text-small">{projectKey(session().project)}</div>
                  <Show when={session().setup}>
                    <div class="mx-auto mt-3 max-w-md text-label">
                      Describe the sandbox you need: the agent asks what it must, writes the files and builds the
                      image, asking before each command. Then use it in “
                      {(session().setup?.origin && sessions[session().setup!.origin!]?.title) || 'New session'}” in one click.
                    </div>
                  </Show>
                </div>
              }
            >
              <ActionsProvider
                value={{
                  busy,
                  edit: (message) => startEdit(session().id, message),
                  redo: (tool) => void call(api.redo(session().id, tool), 'Could not run it again'),
                  openFile,
                  isFile,
                  openOutput: (call) => openOutput(session().id, call),
                  expandEdits,
                  previewImages,
                }}
              >
                <Transcript transcript={chat()!.transcript} running={busy()} cut={editing[session().id]?.id} />
              </ActionsProvider>
            </Show>
            {/* A setup session: the sandboxes its turns made, to use or to fix. */}
            <Show when={!busy() && !editing[session().id] && session().setup?.changes.length}>
              <SetupCard
                changes={session().setup!.changes}
                origin={session().setup!.origin ? sessions[session().setup!.origin!] : undefined}
                onUse={(name) => void useSandbox(session().id, name)}
                onSend={(text) => {
                  setDrafts(session().id, text)
                  queueMicrotask(() => pane.input?.focus())
                }}
              />
            </Show>
          </div>
        </div>
        <div class="pointer-events-none absolute right-3 bottom-0 left-0 h-10 bg-linear-to-t from-bg to-transparent" />
        <MessageMap scroller={scroller} messages={sent()} />
        {/* Scrolled up: a way back down, over the fade, above the composer. */}
        <Show when={!atEnd()}>
          <button
            type="button"
            class="pop absolute bottom-3 left-1/2 z-10 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full border border-edge bg-panel px-3 text-small text-text shadow-lg shadow-black hover:bg-raised hover:text-bright"
            onClick={toEnd}
          >
            <ArrowDown size={13} />
            Jump to the latest
            {/* The turn still writes below. */}
            <Show when={busy()}>
              <span class="size-1.5 animate-pulse rounded-full bg-running" />
            </Show>
          </button>
        </Show>
      </div>
      {/* Sent while the turn runs, not read yet: apart, with a way to send at once. */}
      <Show when={chat()?.transcript.queued.length}>
        <QueuedMessages
          queued={chat()!.transcript.queued}
          waiting={!!pend()}
          onSendNow={() => void call(api.stop(session().id), 'Could not stop')}
        />
      </Show>
      <Show when={pend()}>
        {(now) => (
          <Pending
            waiting={now()}
            draft={!!drafts[session().id]?.trim()}
            onApprove={(tool) => void call(api.approve(session().id, tool), 'Not approved')}
            onDeny={(tool, reason) => void call(api.deny(session().id, tool, reason), 'Not denied')}
            onAnswer={(answers) => void call(api.answer(session().id, answers && cleanAnswers(answers)), 'Not answered')}
            onDone={() => pane.input?.focus()}
            focusInput={() => pane.input?.focus()}
            onAnswering={(binding) => setAnswerings((all) => ({ ...all, [p.id]: binding }))}
          />
        )}
      </Show>
      {/* moka's config (or the settings, as a message came) changed: this session's moka has the old. Restarting is up to the user. */}
      <Show when={session().stale}>
        <div class="px-4 pb-2">
          <div
            role="status"
            class="mx-auto flex chat-column items-center gap-2.5 rounded-box border border-line px-3 py-1.5 text-small text-muted"
          >
            <RefreshCw size={13} class="shrink-0" />
            <span class="flex-1">moka's config or this session's settings changed: restart it to apply them. The conversation goes on.</span>
            <button
              type="button"
              class="button h-7"
              disabled={busy()}
              title={busy() ? 'After this turn' : "Restart this session's moka"}
              onClick={() => void call(api.restart(session().id), 'Not restarted')}
            >
              Restart
            </button>
          </div>
        </div>
      </Show>
      {/* A message being edited: what sending drops, and the way back. */}
      <Show when={editing[session().id]}>
        {(edit) => (
          <div class="px-4 pb-2">
            <div
              role="status"
              class="mx-auto flex chat-column items-center gap-2.5 rounded-box border border-line px-3 py-1.5 text-small text-muted"
            >
              <Pencil size={13} class="shrink-0" />
              <span class="flex-1">
                {edit().after
                  ? `Editing a message: the ${edit().after === 1 ? 'message' : `${edit().after} messages`} after it will be discarded when you send.`
                  : 'Editing your last message.'}
              </span>
              <button type="button" class="button h-7" title="Cancel (Esc)" onClick={() => endEdit(session().id)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </Show>
      <Input
        ref={(area) => (pane.input = area)}
        outline={roleColor(session())}
        answering={answer() ?? undefined}
        text={answer()?.text ?? drafts[session().id] ?? ''}
        onText={(text) => (answer() ? answer()!.setText(text) : setDrafts(session().id, text))}
        onTab={() => {
          const panel = root.querySelector<HTMLElement>('[data-pending]')
          if (!panel) return false
          ;(panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel).focus()
          return true
        }}
        running={busy()}
        placeholder={
          session().setup && !chat()?.transcript.items.length
            ? 'e.g. podman, Python 3.12 and uv, network on'
            : undefined
        }
        images={draftImages[session().id] ?? []}
        refused={
          answer()
            ? undefined
            : refusal(drafts[session().id] ?? '', modelOf(session().settings, lists[projectKey(session().project)]?.models))
        }
        onImage={(image) => setDraftImages(session().id, (list) => [...(list ?? []), image])}
        failed={failures[session().id]}
        onSend={(text, typed) => {
          const id = session().id
          // Plain objects: a store's proxies cannot be sent to the main process.
          const images = (draftImages[id] ?? []).map((image) => ({ ...image }))
          setFailures(id, undefined!)
          /** Not taken: the message back in the box (before what was typed since), and why. */
          const putBack = (error: unknown) => {
            const now = drafts[id] ?? ''
            setDrafts(id, now.trim() ? `${typed}\n\n${now}` : typed)
            setDraftImages(id, [...images, ...(draftImages[id] ?? []).filter((one) => !images.some((mine) => mine.n === one.n))])
            setFailures(id, errorText(error))
          }
          const edit = editing[id]
          if (edit) {
            const send = () => {
              pane.stick = true
              // The draft set aside comes back once the core took the edit; refused, the edit stays open.
              api.edit(id, edit.id, text, images).then(() => endEdit(id), putBack)
            }
            if (!edit.compacted) return void send()
            // Asked first, the text kept in the box meanwhile; yes: sent from there.
            void ask('This message was compacted: editing it drops the summary, and the messages it summed up are sent again.', 'Edit').then((yes) => {
              if (!yes) return
              if (drafts[id] === typed) setDrafts(id, '')
              send()
            })
            return false
          }
          setDraftImages(id, undefined!)
          api.prompt(id, text, images).catch(putBack)
        }}
        onFiles={() => api.files(session().id)}
        onStop={() => busy() && void call(api.stop(p.id), 'Could not stop')}
        footer={
          <SettingsRow
            session={session()}
            {...lists[projectKey(session().project)]}
            context={chat()?.transcript.context ?? null}
            estimated={chat()?.transcript.estimated ?? false}
            busy={busy()}
            onOpen={() => loadLists(session().project)}
            onChange={(change) => configure(session().id, change)}
            onCompact={() => void call(api.compact(session().id), 'Not compacted')}
            onSetup={(sandbox) => (sandbox ? openSandboxNamed(sandbox) : createSandbox())}
            onManage={() => showSandboxes()}
            extra={
              <Shells
                shells={shells(chat()?.transcript ?? emptyTranscript())}
                onOpen={(tool) => openOutput(session().id, tool)}
                onStop={(tool) => void call(api.kill(session().id, tool), 'Not stopped')}
              />
            }
          />
        }
      />
      </Show>
    </div>
  )
}

/** Answers as sent: a mention in your own answer becomes its plain path, as in a message. */
function cleanAnswers(answers: Answers): Answers {
  return Object.fromEntries(
    Object.entries(answers).map(([id, answer]) => [id, { ...answer, text: unmention(answer.text) }]),
  )
}
