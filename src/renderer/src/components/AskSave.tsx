import { onMount } from 'solid-js'

/** What to do with unsaved files whose tabs close: save them, let them go, or keep the tabs. */
export type SaveAnswer = 'save' | 'discard' | 'cancel'

/** Asks before closing tabs with unsaved text, as VS Code: Save (Enter), Don't save, Cancel (Escape, a click outside). */
export function AskSave(props: { names: string[]; onAnswer: (answer: SaveAnswer) => void }) {
  const what = () => (props.names.length === 1 ? `“${props.names[0]}”` : `${props.names.length} files`)
  let save!: HTMLButtonElement
  onMount(() => save.focus())
  return (
    <div
      class="pop fixed inset-0 z-40 flex items-center justify-center bg-bg/85 p-8 backdrop-blur-sm"
      onClick={(event) => event.target === event.currentTarget && props.onAnswer('cancel')}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        props.onAnswer('cancel')
      }}
    >
      <div role="alertdialog" aria-labelledby="ask-save" class="flex w-[420px] max-w-full flex-col gap-4 rounded-box border border-edge bg-panel p-5 text-ui shadow-xl">
        <p id="ask-save" class="text-text">Save the changes to {what()}?</p>
        <div class="flex justify-end gap-2">
          <button type="button" class="button mr-auto" onClick={() => props.onAnswer('discard')}>
            Don't save
          </button>
          <button type="button" class="button" onClick={() => props.onAnswer('cancel')}>
            Cancel
          </button>
          <button type="button" class="button-primary" ref={save} onClick={() => props.onAnswer('save')}>
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
