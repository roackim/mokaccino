import { createSignal, onMount, Show } from 'solid-js'

/**
 * The first start: mokaccino keeps its own moka config, so it asks once
 * whether to import the user's (FOUNDATIONAL_DECISIONS.md). No moka starts
 * until the choice is made.
 */
export function MokaSetup() {
  const [source, setSource] = createSignal<string>()
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  onMount(async () => {
    const setup = await window.mokaccino.mokaSetup()
    if (setup.state === 'offer') setSource(setup.source)
  })
  const choose = async (how: 'import' | 'fresh') => {
    setBusy(true)
    setError('')
    try {
      await window.mokaccino.mokaChoose(how)
      setSource(undefined)
    } catch (failure) {
      setError(String((failure as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Show when={source()}>
      {(from) => (
        <div class="pop fixed inset-0 z-40 flex items-center justify-center bg-bg/85 p-8 backdrop-blur-sm">
          <div
            role="dialog"
            aria-labelledby="moka-setup-title"
            class="flex w-[480px] max-w-full flex-col gap-3 rounded-box border border-edge bg-panel p-5 text-[14px]"
          >
            <h2 id="moka-setup-title" class="text-[15px] text-bright">Your moka setup</h2>
            <p class="text-text">
              mokaccino keeps its own moka config, so the moka you run in a terminal stays as it is. Import yours?
            </p>
            <p class="text-muted">
              Servers, roles, context, MCP and sandboxes are copied from{' '}
              <span class="font-mono text-[12px] text-text">{from()}</span>. That folder is not changed.
            </p>
            <Show when={error()}>
              <p role="alert" class="text-failed">
                {error()}
              </p>
            </Show>
            <div class="mt-1 flex justify-end gap-2">
              <button type="button" class="button" disabled={busy()} onClick={() => void choose('fresh')}>
                Start from moka's defaults
              </button>
              <button type="button" class="button-primary" disabled={busy()} onClick={() => void choose('import')}>
                Import
              </button>
            </div>
          </div>
        </div>
      )}
    </Show>
  )
}
