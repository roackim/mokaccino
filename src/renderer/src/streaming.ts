/**
 * A streaming reply, rendered in two parts (Markdown.tsx): the blocks done,
 * rendered once, and the last one, still growing, rendered again each
 * frame. Where the done part ends: after the last blank line outside a
 * code fence that a new, unindented line follows (a new block has begun).
 * A list or a reference cut there renders a little differently until the
 * reply ends, when it is rendered whole.
 */
export function settledEnd(text: string): number {
  let end = 0
  let fence: string | undefined
  let blank = false
  let at = 0
  for (const line of text.split('\n')) {
    const start = at
    at += line.length + 1
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      // Closed by the same character, at least as many.
      if (marker && marker[0] === fence[0] && marker.length >= fence.length && !line.slice(line.indexOf(marker) + marker.length).trim()) fence = undefined
      continue
    }
    if (blank && line.length && !/^\s/.test(line)) end = start
    if (marker) {
      fence = marker
      blank = false
      continue
    }
    blank = !line.trim()
  }
  return end
}
