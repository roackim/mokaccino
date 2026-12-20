import { Check, X } from 'lucide-solid'
import { createEffect, createSignal, For, Index, on, onCleanup, onMount, Show, untrack } from 'solid-js'
import { paint } from './ui/paint'

/** One step of the tour: what it points at, what it says, and when it is done (by doing it). */
export interface TourStep {
  id: string
  title: string
  text: string
  /** CSS selectors of what it points at, the first one on screen wins; none on screen: the card alone. */
  targets: string[]
  /** More to light with it (a panel's icon beside the panel), each found on screen. */
  also?: string[]
  /** Done once the user did it: the tour moves on by itself. */
  done: () => boolean
  /** Only to look at (a panel shown): "Back" and "Next", nothing to do. */
  look?: boolean
  /** Run when the tour reaches the step (opens the panel it shows). */
  enter?: () => void
  /**
   * Does the step, or starts it (opens the folder picker, the Servers
   * page): a button on the card, there as long as the step is not done.
   * `away`: only while nothing of the step is on screen (the composer:
   * there, the step is to write in it).
   */
  go?: { label: string; run: () => void; away?: boolean }
}

/** Two boxes are the same (the lit things did not move). */
const same = (one: DOMRect | undefined, other: DOMRect | undefined): boolean =>
  !!one && !!other && one.x === other.x && one.y === other.y && one.width === other.width && one.height === other.height

interface Viewport {
  w: number
  h: number
}

/** An SVG path for the hole around `box`: its rounded rectangle, padded. */
function hole(box: DOMRect, viewport: Viewport): string {
  const r = 6
  const { x, y, w, h } = frame(box, viewport)
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
}

/** Space kept around what is pointed at, and between it and the card. */
const PAD = 6

/**
 * The outline's box around `box`: a little out of a small thing (an
 * icon), just inside a large one (a panel, whose edges touch the
 * window's and its neighbours'); never past the window.
 */
function frame(box: DOMRect, viewport: Viewport): { x: number; y: number; w: number; h: number } {
  const pad = box.height > viewport.h / 2 || box.width > viewport.w / 2 ? -2 : 3
  const x = Math.max(2, box.left - pad)
  const y = Math.max(2, box.top - pad)
  const right = Math.min(viewport.w - 2, box.right + pad)
  const bottom = Math.min(viewport.h - 2, box.bottom + pad)
  return { x, y, w: right - x, h: bottom - y }
}
const GAP = 12
const CARD = 340

/**
 * The tour (FOUNDATIONAL_DECISIONS.md): the window dimmed around what the
 * step points at, a card beside it. The steps needed (a server, a
 * project) end when done, the card's button doing them; the others only
 * show a panel, with Back and Next. Nothing is blocked: the clicks go
 * through to the window.
 */
export function Tour(props: { steps: TourStep[]; at: string; onStep: (id: string | undefined) => void; onClose: () => void }) {
  const index = () => props.steps.findIndex((step) => step.id === props.at)
  const step = () => props.steps[index()]
  /** When the step now was reached. */
  let reached = 0
  /** The step after the one now; none: the end. */
  const next = () => props.steps[index() + 1]?.id
  /** The step now was done already when the tour reached it: said so, and "Next" goes on. */
  const [already, setAlready] = createSignal(false)
  createEffect(
    on(step, (now) => {
      reached = Date.now()
      setAlready(!!now && untrack(now.done))
      untrack(() => now?.enter?.())
    }),
  )
  // Done while on it: the next one.
  createEffect(() => {
    const now = step()
    if (now?.done() && !untrack(already)) props.onStep(next())
  })

  const [rect, setRect] = createSignal<DOMRect>()
  const [extra, setExtra] = createSignal<DOMRect[]>([])
  const [viewport, setViewport] = createSignal<Viewport>({ w: window.innerWidth, h: window.innerHeight })
  /** Everything lit, the main target first. */
  const lit = () => (rect() ? [rect()!, ...extra().filter((box) => !same(box, rect()))] : extra())
  /**
   * A dialog or a menu is open over the window (the folder picker the
   * step opened, a picker's list): the tour steps aside, so it can be used.
   */
  const [covered, setCovered] = createSignal(false)
  const measure = () => {
    setCovered(!!document.querySelector('[role=dialog]:not([aria-label=Tour]), [role=menu], [aria-expanded=true][aria-haspopup]'))
    const now = step()
    const target = now?.targets.map((selector) => document.querySelector(selector)).find((element) => element && element.getClientRects().length)
    // A step just reached, its first target not there yet (its panel opening): what is lit stays a moment, not to flicker.
    if (now && target !== document.querySelector(now.targets[0]!) && Date.now() - reached < 500 && rect()) return
    const box = target?.getBoundingClientRect()
    setRect((before) => (same(box, before) ? before : box))
    const more = (now?.also ?? []).map((selector) => document.querySelector(selector)).filter((element) => element?.getClientRects().length).map((element) => element!.getBoundingClientRect())
    setExtra((before) => (more.length === before.length && more.every((one, at) => same(one, before[at])) ? before : more))
  }
  // What it points at moves: poll only while the window is usable, plus explicit resize/scroll events.
  const timer = setInterval(() => {
    if (document.hasFocus() && !document.hidden) measure()
  }, 150)
  const resize = () => {
    setViewport({ w: window.innerWidth, h: window.innerHeight })
    measure()
  }
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || covered()) return
    event.preventDefault()
    event.stopPropagation()
    props.onClose()
  }
  onMount(() => {
    window.addEventListener('resize', resize)
    window.addEventListener('scroll', measure, true)
    document.addEventListener('keydown', escape, true)
  })
  onCleanup(() => {
    clearInterval(timer)
    window.removeEventListener('resize', resize)
    window.removeEventListener('scroll', measure, true)
    document.removeEventListener('keydown', escape, true)
  })
  createEffect(() => (step(), measure()))

  /** The card: under what is pointed at, else above it; nothing pointed at: at the bottom, centered. */
  const place = (element: HTMLElement) => {
    createEffect(() => {
      if (covered()) return
      const box = rect()
      const view = viewport()
      const width = Math.min(CARD, view.w - 2 * GAP)
      element.style.setProperty('width', `${width}px`)
      if (!box) {
        element.style.setProperty('left', `${(view.w - width) / 2}px`)
        element.style.setProperty('top', 'auto')
        element.style.setProperty('bottom', '48px')
        return
      }
      const height = element.offsetHeight || 160
      // Tall (a panel): beside it, on the side with room.
      if (box.height > view.h / 2) {
        const left = box.left - PAD - GAP - width >= GAP ? box.left - PAD - GAP - width : Math.min(box.right + PAD + GAP, view.w - width - GAP)
        element.style.setProperty('left', `${left}px`)
        element.style.setProperty('top', `${Math.min(box.top + 48, view.h - height - GAP)}px`)
        element.style.setProperty('bottom', 'auto')
        return
      }
      const below = box.bottom + PAD + GAP
      const top = below + height < view.h ? below : Math.max(GAP, box.top - PAD - GAP - height)
      const left = Math.min(Math.max(GAP, box.left + box.width / 2 - width / 2), view.w - width - GAP)
      element.style.setProperty('left', `${left}px`)
      element.style.setProperty('top', `${top}px`)
      element.style.setProperty('bottom', 'auto')
    })
  }

  return (
    <Show
      when={step()}
      fallback={
        <div class="fixed bottom-12 left-1/2 z-30 w-[340px] -translate-x-1/2 rounded-box border border-edge bg-panel p-4 shadow-xl shadow-black" role="dialog" aria-label="Tour">
          <p class="text-ui font-medium text-bright">All set</p>
          <p class="mt-1 text-label text-muted">The tour is again in the command palette (Ctrl+P), under Help.</p>
          <div class="mt-3 flex justify-end">
            <button type="button" class="button-primary" onClick={() => props.onClose()}>
              Close
            </button>
          </div>
        </div>
      }
    >
      {(now) => (
        <>
          <Show when={!covered() && lit().length}>
            {/* The dim, a hole over each thing lit; an outline around each. */}
            <svg class="pointer-events-none fixed inset-0 z-30 size-full" aria-hidden="true">
              <path
                fill-rule="evenodd"
                fill="rgb(0 0 0 / 0.6)"
                d={`M0 0H${viewport().w}V${viewport().h}H0Z ${lit().map((box) => hole(box, viewport())).join(' ')}`}
              />
            </svg>
            {/* By place, not by box: an outline moves (slides to the next icon), it is not drawn anew. */}
            <Index each={lit()}>
              {(box) => (
                <div
                  class="pointer-events-none fixed z-30 rounded-ui outline-2 outline-accent transition-[left,top,width,height] duration-150"
                  aria-hidden="true"
                  ref={(element) => {
                    paint(element, 'left', () => `${frame(box(), viewport()).x}px`)
                    paint(element, 'top', () => `${frame(box(), viewport()).y}px`)
                    paint(element, 'width', () => `${frame(box(), viewport()).w}px`)
                    paint(element, 'height', () => `${frame(box(), viewport()).h}px`)
                  }}
                />
              )}
            </Index>
          </Show>
          <div class="fixed z-30 rounded-box border border-edge bg-panel p-4 shadow-xl shadow-black" classList={{ hidden: covered() }} role="dialog" aria-label="Tour" ref={place}>
            <div class="flex items-start gap-2">
              <span class="min-w-0 flex-1 text-ui font-medium text-bright">{now().title}</span>
              <button type="button" class="-mt-1 -mr-1 flex size-6 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-text" aria-label="End the tour" title="End the tour" onClick={() => props.onClose()}>
                <X size={14} />
              </button>
            </div>
            <p class="mt-1 text-label text-text">{now().text}</p>
            <Show when={already() && now().done()}>
              <p class="mt-2 flex items-center gap-1.5 text-label text-done">
                <Check size={13} />
                Already done
              </p>
            </Show>
            <div class="mt-3 flex items-center gap-2">
              <span class="flex flex-1 gap-1" aria-label={`Step ${index() + 1} of ${props.steps.length}`}>
                <For each={props.steps}>
                  {(_, at) => <span class={`size-1.5 rounded-full ${at() === index() ? 'bg-accent' : at() < index() ? 'bg-done/60' : 'bg-edge'}`} />}
                </For>
              </span>
              <Show when={now().look && index() > 0}>
                <button type="button" class="button" onClick={() => props.onStep(props.steps[index() - 1]!.id)}>
                  Back
                </button>
              </Show>
              <Show when={now().look || (already() && now().done())}>
                <button type="button" class="button-primary" onClick={() => props.onStep(next())}>
                  {next() ? 'Next' : 'Done'}
                </button>
              </Show>
              <Show when={now().go && !(now().go!.away && rect()) && !now().done()}>
                <button type="button" class="button-primary" onClick={() => now().go!.run()}>
                  {now().go!.label}
                </button>
              </Show>
            </div>
          </div>
        </>
      )}
    </Show>
  )
}
