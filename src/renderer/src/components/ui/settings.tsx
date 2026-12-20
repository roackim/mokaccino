/**
 * The settings pages' pieces: a page's header, sections and rows, the
 * small controls (toggle, segmented), and the moka forms' lists, entries
 * and fields. Pieces only: no state of their own.
 */
import { ChevronRight, Plus, Trash2, TriangleAlert } from 'lucide-solid'
import { For, Show, type JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'

export function Header(props: { title: string; note?: string }) {
  return (
    <div>
      <h2 class="text-[20px] font-semibold text-bright">{props.title}</h2>
      <Show when={props.note}>
        <p class="mt-1 text-label text-muted">{props.note}</p>
      </Show>
    </div>
  )
}

export function Section(props: { title?: string; note?: string; rule?: boolean; children: JSX.Element }) {
  return (
    <section class={props.rule ? 'border-t border-line pt-5' : ''}>
      <Show when={props.title}>
        <div class="mb-1 flex items-baseline gap-2">
          <h3 class="text-label font-medium text-bright">{props.title}</h3>
          <Show when={props.note}>
            <span class="text-small text-muted">{props.note}</span>
          </Show>
        </div>
      </Show>
      {/* No box: the page is the box. The rows' own padding is pulled back, so they line up with the title. */}
      <div class="-mx-4 flex flex-col">{props.children}</div>
    </section>
  )
}

export function Row(props: { label: string; description?: string; dim?: boolean; children: JSX.Element }) {
  return (
    <div class={`flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 transition-opacity ${props.dim ? 'opacity-50' : ''}`}>
      {/* Narrow, the controls go under the label rather than squeezing it. */}
      <div class="flex min-w-48 flex-1 flex-col">
        <span class="text-label text-text">{props.label}</span>
        <Show when={props.description}>
          <span class="text-small text-muted">{props.description}</span>
        </Show>
      </div>
      <div class="ml-auto flex shrink-0 items-center gap-2">{props.children}</div>
    </div>
  )
}

export function Toggle(props: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      class={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${props.on ? 'bg-accent' : 'bg-hover hover:bg-edge'}`}
      onClick={() => props.onChange(!props.on)}
    >
      <span
        class={`absolute top-0.5 left-0.5 size-4 rounded-full transition-transform ${props.on ? 'translate-x-4 bg-bg' : 'bg-muted'}`}
      />
    </button>
  )
}

export function Segmented(props: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  return (
    <div role="radiogroup" aria-label={props.label} class="flex rounded-ui border border-line bg-bg p-0.5">
      <For each={props.options}>
        {(option) => (
          <button
            type="button"
            role="radio"
            aria-checked={option.value === props.value}
            class="h-6 rounded-[4px] px-2.5 text-small text-muted hover:text-bright aria-checked:bg-hover aria-checked:text-bright"
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        )}
      </For>
    </div>
  )
}

export function Sub(props: { title: string; note?: string }) {
  return (
    <div class="flex items-baseline gap-2 pt-2">
      <span class="text-small font-medium text-bright">{props.title}</span>
      <Show when={props.note}>
        <span class="text-meta text-muted">{props.note}</span>
      </Show>
    </div>
  )
}

/**
 * One entry of a list, as a line (its summary); a click opens it below
 * for editing, moka's problems with it and its Remove row at the bottom
 * (`extra`: buttons beside Remove). Problems also mark the line.
 */
export function Entry(props: {
  open: boolean
  onToggle: () => void
  summary: JSX.Element
  problems: string[]
  onRemove: () => void
  extra?: JSX.Element
  children: JSX.Element
}) {
  return (
    <div class="border-line not-first:border-t">
      <button
        type="button"
        aria-expanded={props.open}
        class="flex h-11 w-full min-w-0 items-center gap-3 px-4 text-left hover:bg-hover"
        onClick={() => props.onToggle()}
      >
        <ChevronRight size={14} class={`shrink-0 text-muted transition-transform ${props.open ? 'rotate-90' : ''}`} />
        {props.summary}
        <Show when={props.problems.length}>
          <TriangleAlert size={14} class="shrink-0 text-failed" aria-label="moka found problems" />
        </Show>
      </button>
      <Show when={props.open}>
        <div class="flex flex-col gap-3 px-4 pt-1 pb-4 pl-11">
          {props.children}
          <For each={props.problems}>{(text) => <Problem text={text} />}</For>
          <Remove label="Remove" onClick={() => props.onRemove()} extra={props.extra} />
        </div>
      </Show>
    </div>
  )
}

export function List(props: { empty: string; count: number; children: JSX.Element }) {
  return (
    <div class="overflow-hidden rounded-box border border-line">
      <Show when={props.count} fallback={<p class="px-4 py-3 text-label text-muted">{props.empty}</p>}>
        {props.children}
      </Show>
    </div>
  )
}

export function Field(props: { label: string; note?: string; wide?: boolean; group?: boolean; children: JSX.Element }) {
  return (
    <Dynamic component={props.group ? 'div' : 'label'} class={`flex min-w-0 flex-col gap-1 ${props.wide ? 'col-span-2' : ''}`}>
      <span class="text-small text-muted">{props.label}</span>
      {props.children}
      <Show when={props.note}>
        <span class="text-meta text-muted">{props.note}</span>
      </Show>
    </Dynamic>
  )
}

export function Text(props: { value: string | undefined; onInput: (value: string) => void; placeholder?: string; mono?: boolean; secret?: boolean; label: string }) {
  return (
    <input
      type={props.secret ? 'password' : 'text'}
      aria-label={props.label}
      spellcheck={false}
      autocomplete="off"
      class={`field h-8 w-full min-w-0 ${props.mono ? 'font-mono text-small' : ''}`}
      placeholder={props.placeholder}
      value={props.value ?? ''}
      onInput={(event) => props.onInput(event.currentTarget.value)}
    />
  )
}

/** A list edited as lines of text. */
/** One value per line. No placeholder: an example there reads as a value set (the user). */
export function Lines(props: { value: string[] | undefined; onChange: (value: string[]) => void; label: string; rows?: number }) {
  return (
    <textarea
      aria-label={props.label}
      spellcheck={false}
      rows={props.rows ?? 3}
      class="field w-full resize-y py-1.5 font-mono text-small"
      value={(props.value ?? []).join('\n')}
      onInput={(event) => {
        const value = event.currentTarget.value
        props.onChange(value ? value.split('\n') : [])
      }}
    />
  )
}

export function Problem(props: { text: string }) {
  return (
    <p class="flex items-start gap-1.5 text-small text-failed">
      <TriangleAlert size={13} class="mt-0.5 shrink-0" />
      <span>{props.text}</span>
    </p>
  )
}

function Remove(props: { label: string; onClick: () => void; extra?: JSX.Element }) {
  return (
    <div class="flex items-center gap-2 pt-1">
      {props.extra}
      <span class="flex-1" />
      <button type="button" class="button text-muted hover:text-failed" onClick={() => props.onClick()}>
        <Trash2 size={13} />
        {props.label}
      </button>
    </div>
  )
}

export function AddButton(props: { label: string; onClick: () => void }) {
  return (
    <div>
      <button type="button" class="button" onClick={() => props.onClick()}>
        <Plus size={14} />
        {props.label}
      </button>
    </div>
  )
}
