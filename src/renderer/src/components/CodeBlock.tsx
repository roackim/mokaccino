import { createEffect } from 'solid-js'
import { codeTheme, highlightIn } from '../highlight'

/** Code, highlighted as the transcript's code blocks are (the theme of the settings; a new one repaints). */
export function CodeBlock(props: { lang: string; text: string; class?: string }) {
  let root!: HTMLDivElement
  createEffect(() => {
    codeTheme()
    const pre = document.createElement('pre')
    const code = document.createElement('code')
    code.className = `language-${props.lang}`
    code.textContent = props.text
    pre.append(code)
    root.replaceChildren(pre)
    highlightIn(root)
  })
  return <div ref={root} class={`markdown text-label [&_pre]:my-0 ${props.class ?? ''}`} />
}
