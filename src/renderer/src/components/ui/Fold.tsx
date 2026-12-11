/** The trail beside expanded details (a tool's, a thought's): a click folds them. */
export function Fold(props: { onFold: () => void }) {
  return <button type="button" class="trail-fold" title="Collapse" aria-label="Collapse" onClick={() => props.onFold()} />
}
