import { ArrowUp, Folder, LoaderCircle, Server } from 'lucide-solid'
import { createSignal, For, onMount, Show } from 'solid-js'
import type { Project } from '../../../core/events'

/** An IPC error, without Electron's wrapping. */
const plain = (error: unknown) =>
  String((error as Error).message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * Adds a folder of an ssh host as a project (FOUNDATIONAL_DECISIONS.md,
 * "Remote projects over SSH"): a host, as `~/.ssh/config` names it, then a
 * folder of it, browsed from its home. Reaching a host the first time copies
 * mokaccino's moka there.
 */
export function RemoteProject(props: { onClose: () => void; onAdded: (project: Project) => void }) {
  const [hosts, setHosts] = createSignal<string[]>([])
  const [host, setHost] = createSignal('')
  /** The host reached: browsing its folders. */
  const [reached, setReached] = createSignal<string>()
  const [path, setPath] = createSignal('')
  /** What is typed in the path field (Enter goes there). */
  const [typed, setTyped] = createSignal('')
  const [folders, setFolders] = createSignal<string[]>([])
  const [hidden, setHidden] = createSignal(false)
  const [busy, setBusy] = createSignal<string>()
  const [error, setError] = createSignal('')
  let field!: HTMLInputElement

  onMount(() => {
    void window.mokaccino.sshHosts().then(setHosts, () => {})
    field.focus()
  })

  const matching = () => {
    const query = host().trim().toLowerCase()
    return hosts().filter((one) => one.toLowerCase().includes(query))
  }
  const shown = () => folders().filter((name) => hidden() || !name.startsWith('.'))
  const name = () => path().split('/').filter(Boolean).at(-1) ?? path()

  /** Lists a folder of the host (reaching it first, the first time). */
  const browse = async (target: string, on = reached() ?? host().trim()) => {
    if (!on || busy()) return
    setBusy(reached() ? 'Listing…' : `Connecting to ${on}…`)
    setError('')
    try {
      const listed = await window.mokaccino.folders(on, target)
      setReached(on)
      setPath(listed.path)
      setTyped(listed.path)
      setFolders(listed.folders)
    } catch (failure) {
      setError(plain(failure))
    } finally {
      setBusy(undefined)
    }
  }
  const up = () => {
    const parent = path().replace(/\/[^/]+\/?$/, '') || '/'
    if (parent !== path()) void browse(parent)
  }
  const add = async () => {
    const on = reached()
    if (!on || busy()) return
    setBusy(`Opening ${name()}…`)
    setError('')
    try {
      props.onAdded(await window.mokaccino.addRemote(on, path()))
    } catch (failure) {
      setError(plain(failure))
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <div
      class="pop fixed inset-0 z-40 flex items-center justify-center bg-bg/85 p-8 backdrop-blur-sm"
      onClick={(event) => event.target === event.currentTarget && props.onClose()}
      onKeyDown={(event) => event.key === 'Escape' && (event.preventDefault(), props.onClose())}
    >
      <div
        role="dialog"
        aria-labelledby="remote-title"
        class="flex max-h-[80vh] w-[520px] max-w-full flex-col gap-3 rounded-box border border-edge bg-panel p-5 text-ui shadow-xl"
      >
        <h2 id="remote-title" class="text-read text-bright">
          {reached() ? `A folder on ${reached()}` : 'Open a remote project'}
        </h2>

        <Show
          when={reached()}
          fallback={
            <>
              <p class="text-muted">
                A host as your ssh config names it. The first time, mokaccino copies its moka there, into{' '}
                <span class="font-mono text-small text-text">~/.mokaccino-server</span>.
              </p>
              <form
                class="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void browse('~')
                }}
              >
                <input
                  ref={field}
                  class="field min-w-0 flex-1 font-mono text-label"
                  placeholder="host, or user@host"
                  aria-label="Host"
                  spellcheck={false}
                  value={host()}
                  onInput={(event) => setHost(event.currentTarget.value)}
                />
                <button type="submit" class="button-primary" disabled={!host().trim() || !!busy()}>
                  Connect
                </button>
              </form>
              <Show when={matching().length}>
                <div class="-mx-1 max-h-56 overflow-y-auto" role="listbox" aria-label="Hosts in your ssh config">
                  <For each={matching()}>
                    {(one) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={one === host()}
                        class="flex h-7 w-full items-center gap-2 rounded-ui px-2 text-left text-text hover:bg-hover hover:text-bright"
                        disabled={!!busy()}
                        onClick={() => {
                          setHost(one)
                          void browse('~', one)
                        }}
                      >
                        <Server size={14} class="shrink-0 text-muted" />
                        <span class="truncate font-mono text-label">{one}</span>
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </>
          }
        >
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void browse(typed().trim() || '~')
            }}
          >
            <input
              class="field w-full font-mono text-label"
              aria-label="Folder"
              spellcheck={false}
              value={typed()}
              onInput={(event) => setTyped(event.currentTarget.value)}
            />
          </form>
          <div class="-mx-1 min-h-24 flex-1 overflow-y-auto" aria-label={`Folders in ${path()}`}>
            <Show when={path() !== '/'}>
              <button
                type="button"
                class="flex h-7 w-full items-center gap-2 rounded-ui px-2 text-left text-muted hover:bg-hover hover:text-bright"
                disabled={!!busy()}
                onClick={up}
              >
                <ArrowUp size={14} class="shrink-0" />
                <span>..</span>
              </button>
            </Show>
            <For each={shown()}>
              {(folder) => (
                <button
                  type="button"
                  class="flex h-7 w-full items-center gap-2 rounded-ui px-2 text-left text-text hover:bg-hover hover:text-bright"
                  disabled={!!busy()}
                  onClick={() => void browse(`${path().replace(/\/$/, '')}/${folder}`)}
                >
                  <Folder size={14} class="shrink-0 text-muted" />
                  <span class="truncate">{folder}</span>
                </button>
              )}
            </For>
            <Show when={!shown().length}>
              <p class="px-2 py-1 text-muted">No folders here.</p>
            </Show>
          </div>
          <label class="flex items-center gap-2 text-label text-muted">
            <input type="checkbox" checked={hidden()} onChange={(event) => setHidden(event.currentTarget.checked)} />
            Show hidden folders
          </label>
        </Show>

        <Show when={busy()}>
          {(what) => (
            <p class="flex items-center gap-2 text-muted" role="status">
              <LoaderCircle size={14} class="animate-spin" /> {what()}
            </p>
          )}
        </Show>
        <Show when={error()}>
          <p role="alert" class="break-words text-failed">
            {error()}
          </p>
        </Show>

        <div class="mt-1 flex justify-end gap-2">
          <Show
            when={reached()}
            fallback={
              <button type="button" class="button" onClick={() => props.onClose()}>
                Cancel
              </button>
            }
          >
            <button
              type="button"
              class="button mr-auto"
              disabled={!!busy()}
              onClick={() => {
                setReached(undefined)
                setError('')
                queueMicrotask(() => field?.focus())
              }}
            >
              Another host
            </button>
            <button type="button" class="button" onClick={() => props.onClose()}>
              Cancel
            </button>
            <button type="button" class="button-primary" disabled={!!busy()} onClick={() => void add()}>
              Open {name()}
            </button>
          </Show>
        </div>
      </div>
    </div>
  )
}
