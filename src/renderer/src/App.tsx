import { createSignal, onCleanup, onMount, Show } from 'solid-js'
import { createStore, produce } from 'solid-js/store'
import type { Numbered, SessionInfo } from '../../core/events'
import { Input } from './components/Input'
import { Pending } from './components/Pending'
import { Transcript } from './components/Transcript'
import { emptyTranscript, fold, waiting } from './transcript'

const api = window.mokaccino

export function App() {
  const [session, setSession] = createSignal<SessionInfo>()
  const [transcript, setTranscript] = createStore(emptyTranscript())
  const running = () => ['starting', 'running', 'approval', 'question'].includes(session()?.status ?? '')
  const pending = () => waiting(transcript)
  const [draft, setDraft] = createSignal('')
  let input!: HTMLTextAreaElement
  const apply = (numbered: Numbered) => setTranscript(produce((draft) => fold(draft, numbered)))

  let scroller!: HTMLDivElement
  let stick = true

  onMount(async () => {
    // One session until the sidebar comes (phase 5).
    const [first] = await api.sessions()
    if (!first) return
    setSession(first)
    // Live events wait while the past ones load; fold skips what it has.
    const waiting: Numbered[] = []
    let synced = false
    const offEvent = api.onEvent((id, numbered) => {
      if (id !== first.id) return
      if (synced) apply(numbered)
      else waiting.push(numbered)
    })
    const offStatus = api.onStatus((info) => info.id === first.id && setSession(info))
    onCleanup(() => {
      offEvent()
      offStatus()
    })
    for (const numbered of await api.since(first.id, 0)) apply(numbered)
    synced = true
    waiting.forEach(apply)
  })

  // Follow the stream while the view is at the bottom.
  onMount(() => {
    const observer = new ResizeObserver(() => {
      if (stick) scroller.scrollTop = scroller.scrollHeight
    })
    observer.observe(scroller.firstElementChild!)
    onCleanup(() => observer.disconnect())
  })

  const stop = () => {
    const current = session()
    if (current && running()) void api.stop(current.id)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') stop()
  }
  window.addEventListener('keydown', onKey)
  onCleanup(() => window.removeEventListener('keydown', onKey))

  return (
    <div class="flex h-full">
      <aside class="w-60 shrink-0 border-r border-line bg-panel" />
      <main class="flex min-w-0 flex-1 flex-col">
        <div
          ref={scroller}
          class="flex-1 overflow-y-auto"
          onScroll={() => {
            stick = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40
          }}
        >
          <div>
            <Show
              when={transcript.items.length}
              fallback={<div class="pt-[30vh] text-center text-muted">{session()?.project}</div>}
            >
              <Transcript transcript={transcript} running={running()} />
            </Show>
          </div>
        </div>
        <Show when={pending()}>
          {(current) => (
            <Pending
              waiting={current()}
              draft={!!draft().trim()}
              onApprove={(call) => void api.approve(session()!.id, call)}
              onDeny={(call, reason) => void api.deny(session()!.id, call, reason)}
              onAnswer={(answers) => void api.answer(session()!.id, answers)}
              onDone={() => input.focus()}
            />
          )}
        </Show>
        <Input
          ref={(area) => (input = area)}
          text={draft()}
          onText={setDraft}
          onTab={() => {
            const panel = document.getElementById('pending')
            if (!panel) return false
            ;(panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel).focus()
            return true
          }}
          running={running()}
          onSend={(text) => {
            const current = session()
            if (current) void api.prompt(current.id, text)
          }}
          onStop={stop}
        />
      </main>
    </div>
  )
}
