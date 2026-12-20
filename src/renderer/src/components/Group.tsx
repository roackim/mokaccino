import { X } from 'lucide-solid'
import { createEffect, createSignal, For, Show, untrack, type Component, type JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { tabKey, type Group as GroupModel, type Tab } from '../layout'
import { FILE_DRAG } from '../mentions'
import { ContextMenu } from './ContextMenu'
import { NameInput } from './ui/NameInput'

/** The MIME type of a tab being dragged (its key). */
const TAB_DRAG = 'application/x-mokaccino-tab'

/** The tab being dragged, if any: every group shows where it would land. */
const [dragged, setDragged] = createSignal<string>()

/** How a tab shows in the row. */
export interface TabLook {
  label: string
  title: string
  icon: Component<{ size?: number; class?: string }>
  /** A color class for the icon (a chat's state), over `color`. */
  tone?: string
  /** The icon's own color, any CSS color (a chat's role, a file's kind: a token's `var(...)` too). */
  color?: string
  /** A file with unsaved changes: a dot where the close button is (the button on hover). */
  dirty?: boolean
}

export interface GroupProps {
  group: GroupModel
  focused: boolean
  /** More than one group: the focused one marks its shown tab with the accent. */
  split: boolean
  look: (tab: Tab) => TabLook
  /** What the shown tab holds. */
  content: (tab: Tab) => JSX.Element
  /** Buttons at the end of the row, for the shown tab. */
  actions?: (tab: Tab) => JSX.Element
  onFocus: () => void
  onShow: (key: string) => void
  /** Closes a tab (a picked one: all those picked). */
  onClose: (key: string) => void
  /** Keeps the group's preview tab (a double click on it, "Keep open" in its menu). */
  onKeep: (key: string) => void
  /** The tabs picked to close together. */
  picked: string[]
  /** Shift+click (`range`: from the shown or last picked tab) or Ctrl+click (one more, or one less). */
  onPick: (key: string, range: boolean) => void
  /** A tab dropped here: into this group (at `index`), or beside it. */
  onDrop: (key: string, side: 'left' | 'right' | 'center', index?: number) => void
  /** A project file dropped here (from the Files panel): opened in this group (at `index`), or beside it. */
  onDropFile?: (path: string, side: 'left' | 'right' | 'center', index?: number) => void
  /** A tab that can be renamed (a chat): its name now, and how to set it. */
  rename?: (tab: Tab) => { value: string; set: (name: string) => void } | undefined
  /** A tab whose conversation can start over (a chat between turns): how. */
  reset?: (tab: Tab) => (() => void) | undefined
}

/** One group: its row of tabs and the shown tab under it. A tab dragged to a side splits. */
export function Group(props: GroupProps) {
  const shown = () => props.group.tabs.find((tab) => tabKey(tab) === props.group.active) ?? props.group.tabs[0]
  /**
   * A tab's proxy stays with its key while that tab changes in place
   * (the file picked in a commit's list), never moving to another tab.
   */
  const liveFor = (key: string): Tab => {
    let last = props.group.tabs.find((one) => tabKey(one) === key)
    const current = () => {
      const found = props.group.tabs.find((one) => tabKey(one) === key)
      if (found) last = found
      return last
    }
    return new Proxy({} as Tab, {
      get: (_, name) => (current() as Record<string | symbol, unknown> | undefined)?.[name],
      has: (_, name) => !!current() && name in current()!,
      ownKeys: () => Reflect.ownKeys(current() ?? {}),
      getOwnPropertyDescriptor: (_, name) => {
        const tab = current() as Record<string | symbol, unknown> | undefined
        return tab && name in tab ? { value: tab[name], enumerable: true, configurable: true, writable: false } : undefined
      },
    })
  }
  const [side, setSide] = createSignal<'left' | 'right' | 'center'>()
  const [headerDrop, setHeaderDrop] = createSignal(false)
  const accepts = (types: readonly string[] | undefined) =>
    !!types && (types.includes(TAB_DRAG) || (!!props.onDropFile && types.includes(FILE_DRAG)))
  /** A tab's menu (right-click): keep it open, close it. */
  const [menu, setMenu] = createSignal<{ x: number; y: number; key: string }>()
  /** The tab whose name is being typed. */
  const [renaming, setRenaming] = createSignal<string>()
  const renamable = (key: string) => {
    const tab = props.group.tabs.find((one) => tabKey(one) === key)
    return !!tab && !!props.rename?.(tab)
  }  /** How the tab `key`'s conversation starts over, if it can. */
  const resetOf = (key: string) => {
    const tab = props.group.tabs.find((one) => tabKey(one) === key)
    return tab && props.reset?.(tab)
  }


  const sideAt = (event: DragEvent, element: HTMLElement) => {
    const box = element.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width
    return x < 0.3 ? 'left' : x > 0.7 ? 'right' : 'center'
  }

  return (
    <section
      class="flex min-h-0 min-w-0 flex-1 flex-col"
      aria-label="Tabs"
      onPointerDown={() => props.onFocus()}
      onFocusIn={() => props.onFocus()}
    >
      <div
        class={`flex h-9 shrink-0 items-stretch border-b border-line ${headerDrop() ? 'bg-accent/10' : ''}`}
        onDragOver={(event) => {
          if (!accepts(event.dataTransfer?.types)) return
          event.preventDefault()
          setSide(undefined)
          if (event.dataTransfer?.types.includes(FILE_DRAG)) setHeaderDrop(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeaderDrop(false)
        }}
        onDrop={(event) => {
          setDragged(undefined)
          setHeaderDrop(false)
          const key = event.dataTransfer?.getData(TAB_DRAG)
          if (key) {
            event.preventDefault()
            props.onDrop(key, 'center', props.group.tabs.length)
            return
          }
          const file = event.dataTransfer?.getData(FILE_DRAG)
          if (file && !file.endsWith('/')) {
            event.preventDefault()
            props.onDropFile?.(file, 'center', props.group.tabs.length)
          }
        }}
      >
        <div class="no-scrollbar flex min-w-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden" role="tablist">
          <For each={props.group.tabs}>
            {(tab, index) => {
              const key = tabKey(tab)
              const look = () => props.look(tab)
              const isShown = () => shown() && tabKey(shown()!) === key
              const isPicked = () => props.picked.includes(key)
              const isPreview = () => props.group.preview === key
              return (
                <div
                  class={`group/tab relative flex shrink-0 cursor-default items-center gap-1.5 pr-1.5 pl-3 text-ui ${
                    isShown() ? 'text-bright' : isPicked() ? 'text-text' : 'text-muted hover:text-text'
                  } ${isPicked() ? 'bg-hover' : ''}`}
                  role="tab"
                  aria-selected={isShown()}
                  title={look().title}
                  draggable={renaming() !== key}
                  onDragStart={(event) => {
                    if (renaming() === key) {
                      event.preventDefault()
                      return
                    }
                    event.dataTransfer?.setData(TAB_DRAG, key)
                    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
                    setDragged(key)
                  }}
                  onDragEnd={() => {
                    setDragged(undefined)
                    setHeaderDrop(false)
                    setSide(undefined)
                  }}
                  onDragOver={(event) => {
                    if (accepts(event.dataTransfer?.types)) event.preventDefault()
                  }}
                  onDrop={(event) => {
                    setDragged(undefined)
                    setHeaderDrop(false)
                    const moved = event.dataTransfer?.getData(TAB_DRAG)
                    if (moved) {
                      event.preventDefault()
                      event.stopPropagation()
                      props.onDrop(moved, 'center', index())
                      return
                    }
                    const file = event.dataTransfer?.getData(FILE_DRAG)
                    if (file && !file.endsWith('/')) {
                      event.preventDefault()
                      event.stopPropagation()
                      props.onDropFile?.(file, 'center', index())
                    }
                  }}
                  aria-checked={isPicked() || undefined}
                  onClick={(event) => {
                    if (renaming() === key) return
                    if (event.shiftKey || event.ctrlKey || event.metaKey) props.onPick(key, event.shiftKey)
                    else props.onShow(key)
                  }}
                  onAuxClick={(event) => event.button === 1 && props.onClose(key)}
                  onDblClick={() => isPreview() && props.onKeep(key)}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    setMenu({ x: event.clientX, y: event.clientY, key })
                  }}
                >
                  <span
                    class={`flex shrink-0 ${look().tone ?? ''}`}
                    ref={(element) => createEffect(() => element.style.setProperty('color', look().tone ? '' : (look().color ?? '')))}
                  >
                    <Dynamic component={look().icon} size={14} />
                  </span>
                  {/* A preview: in italics, until it is used (FOUNDATIONAL_DECISIONS.md, 2026-12-12). */}
                  <Show
                    when={renaming() === key && props.rename?.(tab)}
                    fallback={<span class={`max-w-52 truncate ${isPreview() ? 'italic' : ''}`}>{look().label}</span>}
                  >
                    {(named) => (
                      <NameInput
                        class="field h-6 w-44 py-0 text-ui"
                        value={untrack(() => named().value)}
                        label="Chat title"
                        onDone={(name) => {
                          setRenaming(undefined)
                          if (name !== undefined && name.trim() !== named().value) named().set(name.trim())
                        }}
                      />
                    )}
                  </Show>
                  <button
                    type="button"
                    class={`flex h-5 w-5 items-center justify-center rounded-ui hover:bg-edge/60 ${
                      isShown() || isPicked() || look().dirty ? '' : 'invisible group-hover/tab:visible'
                    }`}
                    title={isPicked() && props.picked.length > 1 ? `Close the ${props.picked.length} tabs picked (Ctrl+W)` : 'Close (Ctrl+W)'}
                    aria-label={`Close ${look().label}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      props.onClose(key)
                    }}
                  >
                    <Show when={look().dirty} fallback={<X size={12} />}>
                      <span class="size-2 rounded-full bg-text group-hover/tab:hidden" aria-label="Unsaved" />
                      <span class="hidden group-hover/tab:flex">
                        <X size={12} />
                      </span>
                    </Show>
                  </button>
                  {/* The shown tab: a line under it, the accent in the focused group when split. */}
                  <Show when={isShown()}>
                    <span
                      class={`absolute right-0 bottom-[-1px] left-0 h-0.5 ${props.focused && props.split ? 'bg-accent' : 'bg-text'}`}
                    />
                  </Show>
                </div>
              )
            }}
          </For>
        </div>
        <Show when={menu()}>
          {(at) => (
            <ContextMenu
              x={at().x}
              y={at().y}
              items={[
                ...(renamable(at().key) ? [{ label: 'Rename', act: 'rename' as const }] : []),
                ...(resetOf(at().key) ? [{ label: 'Reset the conversation…', act: 'reset' as const }] : []),
                ...(renamable(at().key) || resetOf(at().key) ? ['line' as const] : []),
                { label: 'Keep open', act: 'keep' as const, disabled: props.group.preview !== at().key },
                { label: 'Close', hint: 'Ctrl+W', act: 'close' as const },
              ]}
              onAct={(act) => {
                const key = at().key
                setMenu(undefined)
                if (act === 'rename') setRenaming(key)
                else if (act === 'reset') resetOf(key)?.()
                else if (act === 'keep') props.onKeep(key)
                else props.onClose(key)
              }}
              onClose={() => setMenu(undefined)}
            />
          )}
        </Show>
        <Show when={shown() && props.actions}>
          <div class="flex shrink-0 items-center gap-0.5 px-1.5 text-muted">{props.actions!(shown()!)}</div>
        </Show>
      </div>
      <div
        class="relative flex min-h-0 flex-1 flex-col"
        onDragOver={(event) => {
          if (!accepts(event.dataTransfer?.types)) return
          event.preventDefault()
          setSide(sideAt(event, event.currentTarget))
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSide(undefined)
        }}
        onDrop={(event) => {
          setDragged(undefined)
          setHeaderDrop(false)
          const key = event.dataTransfer?.getData(TAB_DRAG)
          const where = side()
          setSide(undefined)
          if (!where) return
          if (key) {
            event.preventDefault()
            props.onDrop(key, where)
            return
          }
          const file = event.dataTransfer?.getData(FILE_DRAG)
          if (file && !file.endsWith('/')) {
            event.preventDefault()
            props.onDropFile?.(file, where)
          }
        }}
      >
        <Show when={shown() && tabKey(shown()!)} keyed>
          {(key) => key && props.content(liveFor(key))}
        </Show>
        {/* Where a dragged tab or file would land: a half for a new group beside, the whole for this one. */}
        <Show when={side() && (dragged() || props.onDropFile)}>
          <div
            class={`pointer-events-none absolute inset-y-0 z-20 bg-accent/10 ring-1 ring-accent/40 ring-inset ${
              side() === 'left' ? 'left-0 w-1/2' : side() === 'right' ? 'right-0 w-1/2' : 'inset-x-0'
            }`}
          />
        </Show>
      </div>
    </section>
  )
}
