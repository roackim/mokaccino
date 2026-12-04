import DOMPurify from 'dompurify'
import { html } from 'diff2html'
import { ColorSchemeType } from 'diff2html/lib/types'
import 'diff2html/bundles/css/diff2html.min.css'
import { createEffect } from 'solid-js'

/** A unified diff, drawn by diff2html (which escapes it), sanitized again. */
export function Diff(props: { diff: string }) {
  let element!: HTMLDivElement
  createEffect(() => {
    element.innerHTML = DOMPurify.sanitize(
      html(props.diff, { drawFileList: false, outputFormat: 'line-by-line', matching: 'lines', colorScheme: ColorSchemeType.DARK }),
      { FORBID_ATTR: ['style'] },
    )
  })
  return <div ref={element} class="diff" />
}
