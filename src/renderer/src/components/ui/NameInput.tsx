/**
 * A name typed in place (a session's title, a file's name): Enter or
 * leaving it keeps it, Escape drops it (`onDone(undefined)`), once. Its
 * keys stay its own. `selectTo`: how much of the name starts selected
 * (all of it by default; a file's name without its extension).
 */
export function NameInput(props: {
  value: string
  label: string
  class: string
  selectTo?: number
  onDone: (name: string | undefined) => void
}) {
  let done = false
  const finish = (name: string | undefined) => {
    // Once: Enter or Escape ends the field, whose blur then comes too.
    if (done) return
    done = true
    props.onDone(name)
  }
  return (
    <input
      class={props.class}
      value={props.value}
      aria-label={props.label}
      spellcheck={false}
      ref={(element) =>
        queueMicrotask(() => {
          element.focus()
          element.setSelectionRange(0, props.selectTo ?? props.value.length)
        })
      }
      onClick={(event) => event.stopPropagation()}
      onDblClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') finish(event.currentTarget.value)
        if (event.key === 'Escape') {
          event.preventDefault()
          finish(undefined)
        }
      }}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  )
}
