/**
 * moka's config, as forms (FOUNDATIONAL_DECISIONS.md): Servers, Roles,
 * Context, MCP servers. Each part is edited as a draft, kept while the
 * pages change, saved with its Save button, then checked by moka.
 */
import { Check, Copy, Plus } from 'lucide-solid'
import { createEffect, createSignal, For, Index, on, Show, untrack } from 'solid-js'
import { unwrap } from 'solid-js/store'
import {
  ACCENTS,
  accentColor,
  CONTEXT_KEYS,
  ROLE_DEFAULTS,
  ROLE_TOOLS,
  type Accent,
  type ContextValues,
  type McpEntry,
  type Prefs,
  type RoleEntry,
  type ToolLevel,
} from '../../../shared'
import { aboutServer, ACCENT_NAMES, isHex, roleHex, withoutSection } from '../../../shared'
import { clone, type ConfigFocus, drafts, entryFile, freeName, mokaProblems, setDrafts } from '../moka-config'
import { MokaPage } from './MokaPage'
import { AddButton, Entry, Field, Lines, List, Problem, Row, Section, Segmented, Sub, Text, Toggle } from './ui/settings'
import { paint } from './ui/paint'

// -- shared pieces ----------------------------------------------------------

/** `NAME = value` lines (an environment, headers). */
function Pairs(props: { value: Record<string, string> | undefined; onChange: (value: Record<string, string>) => void; label: string }) {
  const text = () =>
    Object.entries(props.value ?? {})
      .map(([key, value]) => `${key} = ${value}`)
      .join('\n')
  return (
    <textarea
      aria-label={props.label}
      spellcheck={false}
      rows={2}
      class="field w-full resize-y py-1.5 font-mono text-small"
      value={text()}
      onChange={(event) => {
        const pairs: Record<string, string> = {}
        for (const line of event.currentTarget.value.split('\n')) {
          const at = line.indexOf('=')
          if (at > 0) pairs[line.slice(0, at).trim()] = line.slice(at + 1).trim()
        }
        props.onChange(pairs)
      }}
    />
  )
}

const LEVEL_OPTIONS = [
  { value: 'no', label: 'Off' },
  { value: 'ask', label: 'Ask' },
  { value: 'yes', label: 'Yes' },
]

// -- roles ------------------------------------------------------------------

/** A project folder of moka's config, readable: `mokaccino_fe58` → `mokaccino`. */
const projectLabel = (key: string | undefined): string => (key ?? '').replace(/_[0-9a-f]{4}$/, '')

export function MokaRolesPage(props: { prefs: Prefs; onSaved: () => void; focus?: ConfigFocus }) {
  const [open, setOpen] = createSignal<number>()
  const roles = () => drafts.roles ?? []
  // Opened on a role (from the right panel): that one unfolded, once the roles are there.
  let applied: ConfigFocus | undefined
  createEffect(
    on([() => props.focus, () => roles().length], ([focus]) => {
      if (focus === applied) return
      if (!focus) {
        applied = undefined
        return
      }
      const index = roles().findIndex((role) => role.name === focus.name && role.project === focus.project)
      if (index < 0) return
      applied = focus
      setOpen(index)
    }),
  )
  /** The MCP servers a role can allow: those of mcp.toml, and any the role names. */
  const mcpNames = (role: RoleEntry) => [...new Set([...(drafts.mcp ?? []).map((server) => server.name), ...Object.keys(role.mcps)])]
  const about = (role: RoleEntry) => mokaProblems('roles').filter((problem) => problem.file === entryFile('roles', role))
  const add = (from?: RoleEntry) => {
    const name = freeName(from ? `${from.name}-copy` : 'role', roles().map((role) => role.name))
    const role: RoleEntry = from
      ? { ...clone(unwrap(from)), name }
      : {
          name,
          description: '',
          prompt: 'You are a helpful assistant that can interact with a computer.',
          color: '',
          require_sandbox: false,
          preserve_thinking: ROLE_DEFAULTS.preserve_thinking,
          tool_timeout: ROLE_DEFAULTS.tool_timeout,
          // None by default in mokaccino (moka's own default is AGENTS.md).
          instruction_files: [],
          tools: { read: 'yes', write: 'ask', edit: 'ask', bash: 'ask', ask: 'yes' },
          mcps: {},
          bash_ask: [],
          bash_deny: [],
          rest: {},
        }
    setDrafts('roles', roles().length, role)
    setOpen(roles().length - 1)
  }
  return (
    <MokaPage part="roles" title="Roles" note="A role is a prompt and what its tools may do. Pick one per session (the mode)." file="roles/" onSaved={props.onSaved}>
      <List empty="No role yet." count={roles().length}>
        <Index each={roles()}>
          {(role, index) => {
            const set = (change: Partial<RoleEntry>) => setDrafts('roles', index, change)
            const swatch = () => roleHex(role().name, role().color)
            return (
              <Entry
                open={open() === index}
                onToggle={() => setOpen(open() === index ? undefined : index)}
                problems={about(role()).map((problem) => problem.message)}
                onRemove={() => {
                  setOpen(undefined)
                  setDrafts('roles', roles().filter((_, at) => at !== index))
                }}
                extra={
                  <button type="button" class="button" onClick={() => add(role())}>
                    <Copy size={13} />
                    Duplicate
                  </button>
                }
                summary={
                  <>
                    <span
                      ref={(element) => paint(element, 'background', () => swatch() ?? 'var(--color-edge)')}
                      class="size-2.5 shrink-0 rounded-full"
                    />
                    <span class="w-32 shrink-0 truncate font-mono text-label text-bright">{role().name || '…'}</span>
                    <span class="min-w-0 flex-1 truncate text-small text-muted">{role().description}</span>
                    <Show when={role().scope === 'local'}>
                      <span class="shrink-0 truncate text-small text-accent" title={entryFile('roles', role())}>
                        only in {projectLabel(role().project)}
                      </span>
                    </Show>
                    <span class="shrink-0 font-mono text-meta text-muted">
                      <ToolsSummary tools={role().tools} />
                    </span>
                  </>
                }
              >
                <div class="grid grid-cols-2 gap-3">
                  <Field label="Name" note={`Its file: ${entryFile('roles', { ...role(), name: '<name>' })}.`}>
                    <Text label="Role name" mono value={role().name} onInput={(name) => set({ name })} />
                  </Field>
                  <Field label="Description">
                    <Text label="Description" value={role().description} onInput={(description) => set({ description })} />
                  </Field>
                  <Field
                    label="Color"
                    group
                    note="Its name in the Mode picker, and the message box's outline. None: the accent."
                    wide
                  >
                    <RoleColor prefs={props.prefs} value={role().color} default={roleHex(role().name)} onChange={(color) => set({ color })} />
                  </Field>
                  <Field label="Prompt" note="The system prompt the model gets." wide>
                    <textarea
                      aria-label="Prompt"
                      rows={6}
                      class="field w-full resize-y py-1.5 text-label leading-relaxed"
                      value={role().prompt}
                      onInput={(event) => set({ prompt: event.currentTarget.value })}
                    />
                  </Field>
                </div>

                <Sub title="Tools" note="Off: hidden from the model. Ask: you approve each call. Yes: runs at once." />
                <div class="flex flex-col divide-y divide-line rounded-ui border border-line">
                  <For each={ROLE_TOOLS}>
                    {(tool) => (
                      <LevelRow
                        label={tool.label}
                        name={tool.name}
                        value={role().tools[tool.name] ?? 'no'}
                        neverAsks={tool.name === 'ask'}
                        onChange={(level) => setDrafts('roles', index, 'tools', tool.name, level)}
                      />
                    )}
                  </For>
                  <For each={mcpNames(role())}>
                    {(server) => (
                      <LevelRow
                        label={`MCP: ${server}`}
                        name="every tool of this server"
                        value={role().mcps[server] ?? 'no'}
                        onChange={(level) => setDrafts('roles', index, 'mcps', server, level)}
                      />
                    )}
                  </For>
                </div>

                <Sub title="Instruction files" note="Added to the prompt, in order: a path in the project, or ~/… outside it." />
                <Lines label="Instruction files" value={role().instruction_files} onChange={(instruction_files) => set({ instruction_files })} />

                <Sub title="Command rules" note="Stricter, never looser. Globs, matched on whole words." />
                <div class="grid grid-cols-2 gap-3">
                  <Field label="Ask first" note="One per line, even when commands run at once.">
                    <Lines label="Commands that ask first" value={role().bash_ask} onChange={(bash_ask) => set({ bash_ask })} />
                  </Field>
                  <Field label="Refuse" note="One per line.">
                    <Lines label="Commands refused" value={role().bash_deny} onChange={(bash_deny) => set({ bash_deny })} />
                  </Field>
                </div>

                <Sub title="Technical" />
                <div class="flex flex-col divide-y divide-line rounded-ui border border-line">
                  <Row label="Requires a sandbox" description="The session is locked while no sandbox is active">
                    <Toggle on={role().require_sandbox} label="Requires a sandbox" onChange={(require_sandbox) => set({ require_sandbox })} />
                  </Row>
                  <Row label="Keep thinking" description="Send the model's earlier reasoning back with each request">
                    <Toggle on={role().preserve_thinking} label="Keep thinking" onChange={(preserve_thinking) => set({ preserve_thinking })} />
                  </Row>
                  <Row label="Command time limit" description="Seconds, when the model sets none; 0: no limit">
                    <NumberInput label="Command time limit" value={role().tool_timeout} onChange={(tool_timeout) => set({ tool_timeout: Math.max(0, tool_timeout) })} />
                    <span class="text-small text-muted">s</span>
                  </Row>
                </div>
              </Entry>
            )
          }}
        </Index>
      </List>
      <AddButton label="Add a role" onClick={() => add()} />
    </MokaPage>
  )
}

/**
 * A role's color, as the accent is picked: none (the accent), one of the
 * accent colors as Appearance has them (adjusted there only), or its own,
 * picked or typed below the swatches. The role's file keeps the hex.
 */
function RoleColor(props: { prefs: Prefs; value: string; default: string; onChange: (color: string) => void }) {
  const swatches = (Object.keys(ACCENTS) as Accent[]).filter((name) => name !== 'custom')
  const current = () => props.value.toLowerCase()
  const hex = () => (isHex(current()) ? current() : undefined)
  /** Not `#rrggbb` (empty, or a moka palette name such as WARNING): the color by default.*/
  const none = () => !hex()
  const color = (name: Accent) => accentColor(props.prefs, name).toLowerCase()
  const preset = () => swatches.some((name) => color(name) === current())
  /** "Your color" is open: chosen, or its hex being typed (not valid yet). */
  const [editing, setEditing] = createSignal(untrack(() => !!hex() && !preset()))
  const own = () => editing() || (!!hex() && !preset())
  createEffect(() => {
    if (!props.value || preset()) setEditing(false)
  })
  /** The last own color, so that leaving and coming back to "your color" keeps it. */
  let last = untrack(() => (own() ? props.value : ACCENTS.custom))
  const pick = (color: string) => {
    setEditing(false)
    props.onChange(color)
  }
  const ring = (on: boolean) =>
    `flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-bg ${on ? 'ring-2 ring-bright' : 'hover:ring-1 hover:ring-edge'}`
  return (
    <div class="flex flex-col gap-2">
      <div role="radiogroup" aria-label="Role color" class="flex items-center gap-1.5">
        <button
          type="button"
          role="radio"
          aria-checked={none() && !own()}
          aria-label="By default"
          title="By default: a color for its name"
          class={`${ring(none() && !own())} border-2 border-dashed`}
          ref={(element) => paint(element, 'border-color', () => props.default)}
          onClick={() => pick('')}
        />
        <For each={swatches}>
          {(name) => (
            <button
              type="button"
              role="radio"
              aria-checked={current() === color(name)}
              aria-label={ACCENT_NAMES[name]}
              title={ACCENT_NAMES[name]}
              class={ring(current() === color(name))}
              ref={(element) => paint(element, 'background', () => color(name))}
              onClick={() => pick(color(name))}
            >
              <Show when={current() === color(name)}>
                <Check size={14} class="text-bg" stroke-width={3} />
              </Show>
            </button>
          )}
        </For>
        <button
          type="button"
          role="radio"
          aria-checked={own()}
          aria-label="Your color"
          title="Your color"
          class={`${ring(own())} ml-1.5`}
          ref={(element) => paint(element, 'background', () => (own() ? (hex() ?? 'var(--color-edge)') : last))}
          onClick={() => {
            if (own()) return
            setEditing(true)
            props.onChange(last)
          }}
        >
          <Show when={own()} fallback={<Plus size={14} class="text-bg" stroke-width={3} />}>
            <Check size={14} class="text-bg" stroke-width={3} />
          </Show>
        </button>
      </div>
      <Show when={none() && !own() && props.value}>
        <span class="text-meta text-muted">
          <span class="font-mono">{props.value}</span>: moka's palette, drawn here as its color by default.
        </span>
      </Show>
      <Show when={own()}>
        <div class="flex items-center gap-2">
          <span class="text-small text-muted">Your color</span>
          <input
            type="color"
            aria-label="Pick the role's own color"
            class="h-7 w-9 cursor-pointer rounded-ui border border-line bg-bg p-0.5"
            value={hex() ?? '#888888'}
            onInput={(event) => props.onChange((last = event.currentTarget.value))}
          />
          <input
            type="text"
            aria-label="Role color as hex"
            spellcheck={false}
            class={`field h-7 w-24 py-0 font-mono text-small ${hex() ? '' : 'border-failed!'}`}
            value={props.value}
            onInput={(event) => props.onChange((last = event.currentTarget.value.trim()))}
          />
        </div>
      </Show>
    </div>
  )
}

/** A role's tools at a glance: green when they run at once, orange when they ask; off ones are left out. */
function ToolsSummary(props: { tools: Record<string, ToolLevel> }) {
  /** `ask` never asks (moka does not confirm its questions): ask = yes. */
  const level = (name: string) => {
    const value = props.tools[name] ?? 'no'
    return name === 'ask' && value === 'ask' ? 'yes' : value
  }
  return (
    <For each={ROLE_TOOLS.filter((tool) => level(tool.name) !== 'no')}>
      {(tool) => (
        <span
          title={`${tool.name}: ${level(tool.name) === 'yes' ? 'runs' : 'asks'}`}
          class={`ml-1 ${level(tool.name) === 'yes' ? 'text-done' : 'text-doing'}`}
        >
          {tool.name}
        </span>
      )}
    </For>
  )
}

/**
 * A tool's level. `neverAsks`: a tool moka never asks approval for (its
 * questions to you): Off or Yes only, its `ask` shown as Yes.
 */
function LevelRow(props: {
  label: string
  name: string
  value: ToolLevel
  neverAsks?: boolean
  onChange: (level: ToolLevel) => void
}) {
  return (
    <div class="flex items-center gap-3 px-3 py-1.5">
      <span class="flex-1 text-label text-text">
        {props.label} <span class="font-mono text-meta text-muted">{props.name}</span>
      </span>
      <Segmented
        label={props.label}
        value={props.neverAsks && props.value === 'ask' ? 'yes' : props.value}
        options={props.neverAsks ? LEVEL_OPTIONS.filter((option) => option.value !== 'ask') : LEVEL_OPTIONS}
        onChange={(level) => props.onChange(level as ToolLevel)}
      />
    </div>
  )
}

function NumberInput(props: { value: number; onChange: (value: number) => void; label: string; step?: number; width?: string }) {
  return (
    <input
      type="number"
      aria-label={props.label}
      step={props.step ?? 1}
      class={`field h-7 ${props.width ?? 'w-20'} text-right font-mono text-small`}
      value={props.value}
      onChange={(event) => {
        const value = event.currentTarget.valueAsNumber
        if (Number.isFinite(value)) props.onChange(value)
        else event.currentTarget.value = String(props.value)
      }}
    />
  )
}

// -- context ----------------------------------------------------------------

export function MokaContextPage(props: { onSaved: () => void }) {
  const values = () => (drafts.context ?? { ...CONTEXT_KEYS }) as ContextValues
  const set = (change: Partial<ContextValues>) => setDrafts('context', change)
  const flag = (key: keyof ContextValues, label: string, description: string) => (
    <Row label={label} description={description}>
      <Toggle on={values()[key] as boolean} label={label} onChange={(on) => set({ [key]: on })} />
    </Row>
  )
  const count = (key: keyof ContextValues, label: string, description: string, unit = '') => (
    <Row label={label} description={description}>
      <NumberInput label={label} value={values()[key] as number} onChange={(n) => set({ [key]: Math.max(0, n) })} />
      <Show when={unit}>
        <span class="w-6 text-small text-muted">{unit}</span>
      </Show>
    </Row>
  )
  /** A share of the context window, shown as a percentage. */
  const share = (key: keyof ContextValues, label: string, description: string) => (
    <Row label={label} description={description}>
      <NumberInput
        label={label}
        value={Math.round((values()[key] as number) * 100)}
        onChange={(n) => set({ [key]: Math.min(100, Math.max(0, n)) / 100 })}
      />
      <span class="w-6 text-small text-muted">%</span>
    </Row>
  )
  /** A limit as a share of the window or a count of tokens (in thousands), whichever comes first; 0: that one off. */
  const limit = (key: keyof ContextValues, tokens: keyof ContextValues, label: string, description: string) => (
    <Row label={label} description={description}>
      <NumberInput
        label={`${label}, share of the window`}
        width="w-16"
        value={Math.round((values()[key] as number) * 100)}
        onChange={(n) => set({ [key]: Math.min(100, Math.max(0, n)) / 100 })}
      />
      <span class="text-small text-muted">% or</span>
      <NumberInput
        label={`${label}, thousands of tokens`}
        width="w-20"
        value={Math.round((values()[tokens] as number) / 1000)}
        onChange={(n) => set({ [tokens]: Math.max(0, Math.round(n)) * 1000 })}
      />
      <span class="w-6 text-small text-muted">k</span>
    </Row>
  )
  return (
    <MokaPage part="context" title="Context" note="What moka gives the model, and when it compacts the conversation." file="context.toml" onSaved={props.onSaved}>
      <Section title="Project instructions">
        {flag('agents_md', 'AGENTS.md', "Add the project's AGENTS.md to the system prompt")}
      </Section>
      <Section title="Compaction" note="A share of the context window or thousands of tokens, whichever comes first; 0: off.">
        {limit('compact_at', 'compact_at_tokens', 'Compact after a turn', 'When a turn ends above this')}
        {limit('compact_stop_at', 'compact_stop_at_tokens', 'Compact during a turn', 'Pause a running turn above this, compact, carry on')}
        {share('compact_keep', 'Kept word for word', 'The newest turns, not summarized')}
        {flag('compact_filter_thoughts', 'Leave thinking out', "The summary does not read the model's reasoning")}
        {flag('compact_filter_tool_calls', 'Tool calls in one line', 'The summary reads each call, not its output')}
      </Section>
      <Section title="@ file picker">
        {count('max_files', 'Files listed', 'The most entries the picker lists')}
        {count('max_depth', 'Folder depth', 'How many folder levels it walks')}
        {flag('ignore_gitignore', 'Ignored files too', 'Also list what .gitignore hides')}
        {flag('ignore_dotfiles', 'Hide dot files', 'Leave out .env, .github/ and the like (.git/ always)')}
      </Section>
      <Section title="Images">{count('max_image_mb', 'Largest image', 'The biggest image a message can attach', 'MB')}</Section>
    </MokaPage>
  )
}

// -- MCP --------------------------------------------------------------------

export function MokaMcpPage(props: { onSaved: () => void }) {
  const [open, setOpen] = createSignal<number>()
  const servers = () => drafts.mcp ?? []
  const about = (name: string) =>
    mokaProblems('mcp')
      .filter((problem) => aboutServer(problem, name))
      .map(withoutSection)
  const general = () => mokaProblems('mcp').filter((problem) => !problem.section?.startsWith('servers.'))
  const add = () => {
    const name = freeName('server', servers().map((server) => server.name))
    setDrafts('mcp', servers().length, { name, type: 'stdio', command: 'npx', args: ['-y', ''], rest: {} })
    setOpen(servers().length - 1)
  }
  return (
    <MokaPage part="mcp" title="MCP servers" note="Tools from MCP servers. A role sees a server's tools only when it allows them (Roles)." file="mcp.toml" onSaved={props.onSaved}>
      <List empty="No MCP server." count={servers().length}>
        <Index each={servers()}>
          {(server, index) => {
            const set = (change: Partial<McpEntry>) => setDrafts('mcp', index, change)
            return (
              <Entry
                open={open() === index}
                onToggle={() => setOpen(open() === index ? undefined : index)}
                problems={about(server().name)}
                onRemove={() => {
                  setOpen(undefined)
                  setDrafts('mcp', servers().filter((_, at) => at !== index))
                }}
                summary={
                  <>
                    <span class="w-36 shrink-0 truncate font-mono text-label text-bright">{server().name || '…'}</span>
                    <span class="w-24 shrink-0 text-small text-text">{server().type === 'stdio' ? 'Local' : 'Remote'}</span>
                    <span class="min-w-0 flex-1 truncate font-mono text-small text-muted">
                      {server().type === 'stdio' ? [server().command, ...(server().args ?? [])].join(' ') : server().url}
                    </span>
                  </>
                }
              >
                <div class="grid grid-cols-2 gap-3">
                  <Field label="Name" note="Its tools are named <name>__<tool>.">
                    <Text label="MCP server name" mono value={server().name} onInput={(name) => set({ name })} />
                  </Field>
                  <Field label="Kind" group>
                    <Segmented
                      label="MCP server kind"
                      value={server().type}
                      options={[
                        { value: 'stdio', label: 'Local command' },
                        { value: 'http', label: 'Remote (HTTP)' },
                      ]}
                      onChange={(type) => {
                        const kind = type as McpEntry['type']
                        set(
                          kind === 'stdio'
                            ? { type: kind, url: undefined, headers: undefined }
                            : { type: kind, command: undefined, args: undefined, env: undefined },
                        )
                      }}
                    />
                  </Field>
                  <Show
                    when={server().type === 'stdio'}
                    fallback={
                      <>
                        <Field label="Address" wide>
                          <Text label="Address" mono value={server().url} onInput={(url) => set({ url })} />
                        </Field>
                        <Field label="Headers" note="NAME = value, one per line; $NAME reads the environment." wide>
                          <Pairs label="Headers" value={server().headers} onChange={(headers) => set({ headers })} />
                        </Field>
                      </>
                    }
                  >
                    <Field label="Command">
                      <Text label="Command" mono value={server().command} onInput={(command) => set({ command })} />
                    </Field>
                    <Field label="Arguments" note="One per line.">
                      <Lines label="Arguments" rows={2} value={server().args} onChange={(args) => set({ args })} />
                    </Field>
                    <Field label="Environment" note="NAME = value, one per line; $NAME reads the environment." wide>
                      <Pairs label="Environment" value={server().env} onChange={(env) => set({ env })} />
                    </Field>
                  </Show>
                  <Field label="Time limit" note="Seconds one tool call may take; empty: moka's default.">
                    <input
                      type="number"
                      aria-label="Time limit"
                      class="field h-8 w-28 font-mono text-small"
                      value={server().tool_timeout ?? ''}
                      onChange={(event) => {
                        const value = event.currentTarget.valueAsNumber
                        set({ tool_timeout: Number.isFinite(value) && value > 0 ? value : undefined })
                      }}
                    />
                  </Field>
                </div>
              </Entry>
            )
          }}
        </Index>
      </List>
      <For each={general()}>{(problem) => <Problem text={problem.message} />}</For>
      <AddButton label="Add an MCP server" onClick={add} />
    </MokaPage>
  )
}

