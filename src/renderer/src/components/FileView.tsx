import { createResource, Match, Switch, type JSX } from 'solid-js'
import type { FileBytes } from '../../../core/events'
import { decodeText, fileShape, imageType, languageOf, sizeText } from '../views'
import { CodeBlock } from './CodeBlock'
import { Markdown } from './Markdown'

/** Past this, a text file is shown plain: highlighting it would hold the window up. */
const HIGHLIGHT_LIMIT = 300 * 1024

/**
 * One file of the project, read only: code highlighted, markdown rendered
 * (or its source), an image. Its tab says which file; the tab row holds its
 * buttons (`source`, read again: `refresh` goes up).
 */
export function FileView(props: { session: string; path: string; refresh: number; source: boolean }) {
  const [file] = createResource(
    () => ({ session: props.session, path: props.path, refresh: props.refresh }),
    ({ session, path }) => window.mokaccino.bytes(session, path) as Promise<FileBytes>,
  )
  const shape = () => fileShape(props.path)
  const text = () => {
    const data = file()?.data
    return data === undefined ? undefined : decodeText(data)
  }
  return (
    <div class="tab-view chat-pane flex min-h-0 flex-1 flex-col">
      <div class="min-h-0 flex-1 overflow-auto">
        <Switch>
          <Match when={file.error as Error | undefined}>
            {(error) => <Note>Cannot read it: {error().message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}</Note>}
          </Match>
          <Match when={file.loading && !file.latest}>
            <Note>Reading…</Note>
          </Match>
          <Match when={file() && file()!.data === undefined}>
            <Note>Too big to show ({sizeText(file()!.size)}).</Note>
          </Match>
          <Match when={shape() === 'image' && file()?.data}>
            {(data) => (
              <div class="flex justify-center p-4">
                <img class="max-w-full" src={`data:${imageType(props.path)};base64,${data()}`} alt={props.path} />
              </div>
            )}
          </Match>
          <Match when={shape() === 'pdf'}>
            <Note>PDF files are not shown yet.</Note>
          </Match>
          <Match when={text() === null}>
            <Note>Not a text file ({sizeText(file()!.size)}).</Note>
          </Match>
          <Match when={shape() === 'markdown' && !props.source && text()}>
            {(markdown) => (
              <div class="mx-auto chat-column px-6 py-4 text-chat">
                <Markdown text={markdown()} />
              </div>
            )}
          </Match>
          <Match when={text() !== undefined}>
            {/* The line numbers stay at the left when the code scrolls sideways. */}
            <div class="code-view flex min-h-full w-max min-w-full">
              <div class="code-gutter sticky left-0 z-10 bg-bg pr-4 pl-4 text-right text-muted select-none" aria-hidden="true">
                {lineNumbers(text()!)}
              </div>
              <CodeBlock
                class="min-w-0 flex-1"
                lang={text()!.length > HIGHLIGHT_LIMIT ? 'text' : languageOf(props.path)}
                text={text()!}
              />
            </div>
          </Match>
        </Switch>
      </div>
    </div>
  )
}

function Note(props: { children: JSX.Element }) {
  return <div class="p-4 text-label text-muted">{props.children}</div>
}

/** 1 to the text's last line, one a line (a final newline ends a line, it does not start one). */
function lineNumbers(text: string): string {
  const count = text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
  return Array.from({ length: Math.max(1, count) }, (_, index) => index + 1).join('\n')
}
