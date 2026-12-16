/**
 * A sandbox's life in three steps (FOUNDATIONAL_DECISIONS.md, 2026-12-15,
 * "Sandboxes, redesigned"): its files → its image → its container, each
 * with its state and what can be done; the first step that needs the user
 * is lit (unsaved files, an image to build or rebuild, a container running
 * the old one), the others stay quiet. A build shows its progress (its own
 * steps, `STEP 7/15`), mokaccino's or the agent's; a failed one says where
 * and why, and the agent can be asked to fix it. The tab shows it whole;
 * the shield's popover and a sandbox file's bar, on one line each.
 */
import {
  Check,
  ExternalLink,
  FileCode,
  Hammer,
  LoaderCircle,
  MessageSquare,
  Play,
  RefreshCw,
  Square,
  SquareTerminal,
  TerminalSquare,
  TriangleAlert,
  Trash2,
} from 'lucide-solid'
import { createMemo, createSignal, For, onMount, Show, type Component } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { MOKA_FILES, projectKey, type Project, type SandboxEntry } from '../../../shared'
import { isContainer } from '../../../core/sandbox-view'
import { ago } from '../format'
import { entryFile, loaded, mokaProblems } from '../moka-config'
import { call } from '../notices'
import { agentBuild, agentsAbout, type AgentBuild } from '../sandbox-agents'
import type { SandboxApp } from '../sandbox-app'
import { lastLines } from '../build-output'
import { buildKey, builds, type Build } from '../sandbox-builds'
import { confirmed, type SandboxDo } from '../sandbox-control'
import { sandboxDirty } from '../sandbox-edits'
import { imageOf, imagesSize, knowMachine, oldImages, removeOldImages } from '../sandbox-machines'
import { hasContainers, ports, sandboxRun } from '../sandbox-runs'
import { folderName, sizeText } from '../views'
import { editorKey, isDirty } from './Editor'

type Tone = 'ok' | 'muted' | 'doing' | 'attention' | 'failed'

interface Action {
  label: string
  icon?: Component<{ size?: number; class?: string }>
  look?: 'primary' | 'attention' | 'plain'
  title?: string
  disabled?: boolean
  run: () => void
}

export interface LifeStep {
  head: 'Files' | 'Image' | 'Container'
  tone: Tone
  /** The step that needs the user. */
  lit?: boolean
  title: string
  detail?: string
  /** A build: how far it is (0 to 1), and who runs it. */
  progress?: number
  byAgent?: boolean
  /** Ticking: since when (a build). */
  since?: number
  /** Published ports (a running container). */
  ports?: string[]
  /** What uses it in the project now (its chats, its terminals); none: nothing. */
  uses?: string
  actions: Action[]
}

const TONE: Record<Tone, string> = {
  ok: 'text-done',
  muted: 'text-muted',
  doing: 'text-doing',
  attention: 'text-attention',
  failed: 'text-failed',
}
const LIT: Record<Tone, string> = {
  ok: 'border-line',
  muted: 'border-line',
  doing: 'border-doing/50',
  attention: 'border-attention/50 bg-attention/5',
  failed: 'border-failed/50 bg-failed/5',
}

/** A build as the strip reads it: mokaccino's or the agent's. */
type AnyBuild = { mine: Build } | { agent: AgentBuild; session: string }

/**
 * The three steps of sandbox `id` (`sandbox`: as edited) in `project`, as
 * they are now; read in a component (the machine is asked when first shown).
 */
export function useLife(props: { id: () => string; sandbox: () => SandboxEntry; project: () => Project; app: SandboxApp }) {
  onMount(() => knowMachine(props.project().host))
  const host = () => props.project().host
  const name = () => props.sandbox().name
  const container = () => isContainer(props.sandbox().type)
  const file = () => loaded()?.sandboxFiles[props.id()]
  const [doing, setDoing] = createSignal<SandboxDo>()

  // -- files
  const unsaved = () =>
    sandboxDirty(props.id()) ||
    isDirty(editorKey(MOKA_FILES, props.id())) ||
    (!!file()?.buildFile && isDirty(editorKey(MOKA_FILES, file()!.buildFile!)))
  const problems = () => mokaProblems('sandboxes').filter((problem) => problem.file === entryFile('sandboxes', props.sandbox()))
  /** The file to open: the build file of a container, else the sandbox's own. */
  const mainFile = () => (container() && file()?.buildFile && !file()!.buildFile!.startsWith('/') ? file()!.buildFile! : props.id())
  const changedAt = () => Math.max(file()?.modified ?? 0, file()?.buildModified ?? 0)

  // -- image
  const image = () => imageOf(host(), name())
  // Its agent's build (the project's latest conversation about it), followed as mokaccino's own.
  const agent = () =>
    agentsAbout(props.app.ordered(), host(), name()).find((one) => projectKey(one.project) === projectKey(props.project()))?.id
  const theirs = () => {
    const id = agent()
    return id && props.sandbox().image ? agentBuild(props.app.chat.viewOf(id).transcript, props.sandbox().image) : undefined
  }
  /** The build to show: one running, else the latest; an agent's older than the image is passed (built since). */
  const build = createMemo((): AnyBuild | undefined => {
    const mine = builds[buildKey(props.id(), host())]
    const agentOne = theirs()
    const session = agent()
    const created = image()?.created ?? 0
    const fresh =
      agentOne && session && (agentOne.code === null || (agentOne.started ?? 0) > created) ? { agent: agentOne, session } : undefined
    if (mine?.code === null) return { mine }
    if (fresh?.agent.code === null) return fresh
    if (mine && fresh) return mine.started >= (fresh.agent.started ?? 0) ? { mine } : fresh
    return mine ? { mine } : fresh
  })
  const buildCode = () => {
    const now = build()
    return now && ('mine' in now ? now.mine.code : now.agent.code)
  }
  const stale = () => {
    const now = image()
    return !!now?.present && (!!now.stale || (!!now.created && !!file()?.buildModified && file()!.buildModified! > now.created + 1000))
  }
  const old = () => oldImages(host(), name())

  // -- container
  const use = () => props.app.control.use(props.project(), name())
  const active = () => props.app.control.active(props.project(), name(), props.sandbox().type)
  const changed = () => props.app.control.changed(props.project(), name())
  const waiting = () => props.app.control.waiting(props.project(), name())
  const published = () => ports(sandboxRun(props.project(), name()))
  const act = async (action: SandboxDo) => {
    if (!(await confirmed(props.app.control, props.project(), name(), action))) return
    setDoing(action)
    await props.app.control.act(props.project(), name(), props.sandbox().type, action)
    setDoing(undefined)
  }
  /** What uses it in the project now: "1 chat · 2 terminals". */
  const uses = () => {
    const now = use()
    const parts: string[] = []
    if (now.chats.length) parts.push(`${now.chats.length} ${now.chats.length === 1 ? 'chat' : 'chats'}`)
    if (now.terminals.length) parts.push(`${now.terminals.length} ${now.terminals.length === 1 ? 'terminal' : 'terminals'}`)
    return parts.join(' · ') || undefined
  }
  const who = () => [folderName(props.project().path), uses()].filter(Boolean).join(' · ')

  const files = (): LifeStep => {
    const open: Action = { label: 'Open', icon: FileCode, run: () => props.app.openFile(mainFile(), true) }
    if (problems().length)
      return { head: 'Files', tone: 'failed', lit: true, title: 'moka refuses it', detail: problems()[0]!.message, actions: [open] }
    if (unsaved()) {
      return {
        head: 'Files',
        tone: 'attention',
        lit: true,
        title: 'Unsaved',
        detail: sandboxDirty(props.id()) ? 'Changed here' : 'Changed in its tab',
        actions: [open],
      }
    }
    const names = [props.id(), ...(container() && file()?.buildFile ? [file()!.buildFile!] : [])].map((one) =>
      one.slice(one.lastIndexOf('/') + 1),
    )
    return {
      head: 'Files',
      tone: 'ok',
      title: 'Saved',
      detail: changedAt() ? `${names.join(' · ')} · ${ago(new Date(changedAt()).toISOString())}` : names.join(' · '),
      actions: [open],
    }
  }

  const imageStep = (): LifeStep => {
    if (!container()) return { head: 'Image', tone: 'muted', title: 'None', detail: "This machine's own programs", actions: [] }
    const sandbox = props.sandbox()
    const now = image()
    const known = now
      ? `${sandbox.image}${now.size ? ` · ${sizeText(now.size)}` : ''}${now.created ? ` · ${ago(new Date(now.created).toISOString())}` : ''}`
      : sandbox.image
    const rebuild = (primary: boolean): Action => ({
      label: now?.present ? 'Rebuild' : 'Build',
      icon: Hammer,
      look: primary ? 'primary' : 'plain',
      disabled: !sandbox.dockerfile,
      run: () => props.app.build(props.id(), host()),
    })
    const shown = build()
    const log: Action = {
      label: 'Log',
      icon: TerminalSquare,
      run: () =>
        shown && 'agent' in shown ? props.app.openOutput(shown.session, shown.agent.call) : props.app.showBuild(props.id(), host()),
    }
    if (shown && buildCode() === null) {
      const progress = 'mine' in shown ? shown.mine : shown.agent
      const step = progress.step
      return {
        head: 'Image',
        tone: 'doing',
        title: step ? `Building · step ${step.n}/${step.of}` : 'Building',
        detail: step?.text,
        progress: step ? step.n / step.of : undefined,
        byAgent: 'agent' in shown,
        since: 'mine' in shown ? shown.mine.started : shown.agent.started,
        actions: [log],
      }
    }
    if (shown && buildCode() !== 0) {
      const progress = 'mine' in shown ? shown.mine : shown.agent
      const tail = 'mine' in shown ? shown.mine.tail : shown.agent.output
      const where = progress.step ? ` at step ${progress.step.n}/${progress.step.of}` : ''
      return {
        head: 'Image',
        tone: 'failed',
        lit: true,
        title: `Build failed${where}`,
        detail: progress.error ?? (progress.step ? progress.step.text : undefined),
        byAgent: 'agent' in shown,
        actions: [
          log,
          {
            label: 'Ask the agent to fix',
            icon: MessageSquare,
            look: 'primary',
            run: () =>
              props.app.ask(props.id(), `The build failed${where}:\n\n\`\`\`\n${lastLines(tail)}\n\`\`\`\n\nFix it and build again.`),
          },
        ],
      }
    }
    if (!sandbox.dockerfile)
      return { head: 'Image', tone: 'muted', title: 'Pulled as is', detail: sandbox.image || "moka's default", actions: [] }
    if (now === undefined) return { head: 'Image', tone: 'muted', title: '…', detail: sandbox.image, actions: [rebuild(false)] }
    if (!now?.present)
      return { head: 'Image', tone: 'attention', lit: true, title: 'Not built', detail: sandbox.image, actions: [rebuild(true)] }
    if (stale())
      return { head: 'Image', tone: 'attention', lit: true, title: 'Outdated', detail: known, actions: [rebuild(true)] }
    const extra: Action[] = old().length
      ? [
          {
            label: `${old().length} old · ${imagesSize(old())}`,
            icon: Trash2,
            title: 'Remove the images earlier builds left',
            run: () => void call(removeOldImages(host(), name()), 'Not removed'),
          },
        ]
      : []
    return {
      head: 'Image',
      tone: 'ok',
      title: shown && 'mine' in shown && shown.mine.ended && Date.now() - shown.mine.ended < 60_000 ? 'Built just now' : 'Up to date',
      detail: known,
      actions: [rebuild(false), ...extra],
    }
  }

  const containerStep = (): LifeStep => {
    const containers = hasContainers(props.sandbox().type)
    const terminal: Action = { label: 'Terminal', icon: SquareTerminal, run: () => props.app.terminal(name()) }
    const busy = doing()
    if (busy) {
      const verb = busy === 'start' ? 'Starting' : busy === 'stop' ? 'Stopping' : 'Restarting'
      return { head: 'Container', tone: 'doing', title: `${verb}…`, detail: who(), actions: [] }
    }
    if (!active()) {
      return {
        head: 'Container',
        tone: 'muted',
        title: containers ? 'Stopped' : 'Inactive',
        detail: who(),
        actions: [{ label: 'Start', icon: Play, run: () => void act('start') }, terminal],
      }
    }
    const stop: Action = { label: 'Stop', icon: Square, run: () => void act('stop') }
    if (changed()) {
      if (waiting())
        return {
          head: 'Container',
          tone: 'attention',
          lit: true,
          title: 'Restarts once its chats are done',
          detail: who(),
          actions: [{ label: 'Cancel', run: () => props.app.control.cancelWaiting(props.project(), name()) }],
        }
      return {
        head: 'Container',
        tone: 'attention',
        lit: true,
        title: containers ? 'Runs the old one' : 'Chats run the old one',
        detail: who(),
        uses: uses(),
        ports: published(),
        actions: [
          { label: 'Restart now', icon: RefreshCw, look: 'attention', run: () => void act('restart') },
          ...(use().working.length
            ? [{ label: 'When idle', run: () => props.app.control.restartWhenIdle(props.project(), name(), props.sandbox().type) }]
            : []),
          stop,
        ],
      }
    }
    return {
      head: 'Container',
      tone: 'ok',
      title: containers ? 'Running' : 'Active',
      detail: who(),
      uses: uses(),
      ports: published(),
      actions: [{ label: 'Restart', icon: RefreshCw, run: () => void act('restart') }, stop, terminal],
    }
  }

  /** The three, the first that needs the user lit (and only it). */
  const steps = createMemo((): LifeStep[] => {
    const all = [files(), imageStep(), containerStep()]
    const first = all.findIndex((step) => step.lit)
    return all.map((step, at) => ({ ...step, lit: at === first }))
  })
  return steps
}

function StatusIcon(props: { step: LifeStep; size: number }) {
  return (
    <Show when={props.step.tone !== 'doing'} fallback={<LoaderCircle size={props.size} class="shrink-0 animate-spin text-doing" />}>
      <Show
        when={props.step.tone === 'ok'}
        fallback={
          <Show
            when={props.step.tone === 'failed' || props.step.tone === 'attention'}
            fallback={<span class={`size-2 shrink-0 rounded-full border border-muted`} />}
          >
            <TriangleAlert size={props.size} class={`shrink-0 ${TONE[props.step.tone]}`} />
          </Show>
        }
      >
        <Show when={props.step.head === 'Container'} fallback={<Check size={props.size} class="shrink-0 text-done" />}>
          <span class="size-2 shrink-0 rounded-full bg-done" />
        </Show>
      </Show>
    </Show>
  )
}

function ActionButton(props: { action: Action }) {
  const look = () =>
    props.action.look === 'primary' ? 'button-primary' : props.action.look === 'attention' ? 'button-attention' : 'button'
  return (
    <button
      type="button"
      class={`${look()} h-7 px-2.5 text-small`}
      disabled={props.action.disabled}
      title={props.action.title}
      onClick={() => props.action.run()}
    >
      <Show when={props.action.icon}>{(icon) => <Dynamic component={icon()} size={13} />}</Show>
      {props.action.label}
    </button>
  )
}

/** A published port as shown: its number alone when only this machine reaches it. */
const portText = (address: string): string => address.replace(/^(127\.0\.0\.1|0\.0\.0\.0|localhost|\[::1?\]):/, ':')

/** The ports a running container publishes, each a chip that opens it in the browser. */
function Ports(props: { ports?: string[]; onOpen?: (address: string) => void }) {
  return (
    <For each={props.ports ?? []}>
      {(address) => (
        <Show
          when={props.onOpen}
          fallback={<span class="shrink-0 rounded-ui border border-line px-1 font-mono text-meta leading-4 text-muted">{portText(address)}</span>}
        >
          <button
            type="button"
            class="flex shrink-0 items-center gap-0.5 rounded-ui border border-line px-1 font-mono text-meta leading-4 text-text hover:border-edge hover:bg-hover hover:text-bright"
            title={`Open http://${address}`}
            onClick={() => props.onOpen!(address)}
          >
            {portText(address)}
            <ExternalLink size={9} class="shrink-0 text-muted" />
          </button>
        </Show>
      )}
    </For>
  )
}

/** What the compact lines offer for the container when nothing is lit. */
const CONTAINER_DOES = new Set(['Start', 'Stop'])

/** The three steps, a line each, and the lit one's actions under them: the panel and the shield's popover. */
export function LifeLines(props: { steps: LifeStep[]; onOpenPort?: (address: string) => void }) {
  const lit = () => props.steps.find((step) => step.lit)
  /** The container's Start or Stop, at its line's end when nothing is lit (else in the lit box). */
  const switchOf = (step: LifeStep) => (step.head === 'Container' && !lit() ? step.actions.find((action) => CONTAINER_DOES.has(action.label)) : undefined)
  // The container first: what runs, then what it is made of.
  // Files saved and accepted go unsaid (the image being up to date says it); they show when something waits on them.
  const ordered = () => [
    ...props.steps.filter((step) => step.head === 'Container'),
    ...props.steps.filter((step) => step.head !== 'Container' && (step.head !== 'Files' || step.lit || step.tone !== 'ok')),
  ]
  return (
    <div class="flex flex-col gap-0.5 pl-px">
      <For each={ordered()}>
        {(step) => (
          <div class="flex min-w-0 flex-col">
            <div class="flex h-7 min-w-0 items-center gap-2 text-label">
              <StatusIcon step={step} size={14} />
              <span class="w-20 shrink-0 text-text">{step.head}</span>
              {/* The container's state in its tone (running: green); the others' muted unless lit. */}
              <span
                class={`min-w-0 flex-1 truncate text-right ${step.lit || step.tone === 'doing' || (step.head === 'Container' && step.tone === 'ok') ? TONE[step.tone] : 'text-muted'}`}
                title={step.title}
              >
                {step.title}
              </span>
              <Show when={switchOf(step)}>
                {(action) => (
                  <button
                    type="button"
                    class="flex size-5 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-text"
                    title={action().label}
                    aria-label={action().label}
                    onClick={() => action().run()}
                  >
                    <Dynamic component={action().icon ?? Play} size={11} class={action().label === 'Stop' ? 'fill-current' : ''} />
                  </button>
                )}
              </Show>
            </div>
            {/* Under the container's state: what uses it, the ports it publishes. */}
            <Show when={step.head === 'Container' && (step.uses || step.ports?.length)}>
              <div class={`-mt-0.5 flex min-w-0 flex-wrap items-center justify-end gap-1 pb-0.5 text-meta text-muted ${switchOf(step) ? 'pr-7' : ''}`}>
                <Show when={step.uses}>
                  <span class="min-w-0 truncate">{step.uses}</span>
                </Show>
                <Ports ports={step.ports} onOpen={props.onOpenPort} />
              </div>
            </Show>
          </div>
        )}
      </For>
      <Show when={lit()}>
        {(step) => (
          <div class={`mt-1 mb-0.5 flex flex-wrap items-center gap-1.5 rounded-ui border px-2 py-1.5 ${LIT[step().tone]}`}>
            <span class={`line-clamp-2 min-w-0 flex-1 text-small [overflow-wrap:anywhere] ${TONE[step().tone]}`} title={step().detail}>
              {step().detail ?? step().title}
            </span>
            <For each={step().actions.filter((action) => action.label !== 'Open')}>{(action) => <ActionButton action={action} />}</For>
          </div>
        )}
      </Show>
    </div>
  )
}
