import { onMount } from 'solid-js'
import { Modal } from './ui/Modal'

/** What to do with unsaved files whose tabs close: save them, let them go, or keep the tabs. */
export type SaveAnswer = 'save' | 'discard' | 'cancel'

/** Asks before closing tabs with unsaved text, as VS Code: Save (Enter), Don't save, Cancel (Escape, a click outside). */
export function AskSave(props: { names: string[]; onAnswer: (answer: SaveAnswer) => void }) {
  const what = () => (props.names.length === 1 ? `“${props.names[0]}”` : `${props.names.length} files`)
  let save!: HTMLButtonElement
  onMount(() => save.focus())
  return (
    <Modal role="alertdialog" labelledby="ask-save" class="w-[420px] gap-4" onClose={() => props.onAnswer('cancel')}>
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
    </Modal>
  )
}
