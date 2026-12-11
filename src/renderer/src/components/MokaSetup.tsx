import { createSignal, onMount, Show } from 'solid-js'
import { errorText, failed } from '../notices'
import { api } from '../api'
import { Modal } from './ui/Modal'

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
    // Not known (the main process failed to look): said, rather than no question and no moka.
    const setup = await api.mokaSetup().catch((failure: unknown) => failed("Could not look at moka's setup", failure))
    if (setup && setup.state === 'offer') setSource(setup.source)
  })
  const choose = async (how: 'import' | 'fresh') => {
    setBusy(true)
    setError('')
    try {
      await api.mokaChoose(how)
      setSource(undefined)
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Show when={source()}>
      {(from) => (
        <Modal labelledby="moka-setup-title" class="w-[480px] gap-3">
          <h2 id="moka-setup-title" class="text-read text-bright">Your moka setup</h2>
          <p class="text-text">
            mokaccino keeps its own moka config, so the moka you run in a terminal stays as it is. Import yours?
          </p>
          <p class="text-muted">
            Servers, roles, context, MCP and sandboxes are copied from{' '}
            <span class="font-mono text-small text-text">{from()}</span>. That folder is not changed.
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
        </Modal>
      )}
    </Show>
  )
}
