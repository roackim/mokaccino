import { RefreshCw } from 'lucide-solid'
import { createResource, createSignal, Match, Show, Switch, type JSX } from 'solid-js'
import type { FileBytes } from '../../../core/events'
import { decodeText, fileShape, imageType, languageOf, sizeText } from '../views'
import { CodeBlock } from './CodeBlock'
import { Markdown } from './Markdown'

/** Past this, a text file is shown plain: highlighting it would hold the window up. */
const HIGHLIGHT_LIMIT = 300 * 1024

/** One file of the project, read only: code highlighted, markdown rendered (or its source), an image. */
export function FileView(props: { session: string; path: string; refresh: number }) {
  const [file, { refetch }] = createResource(
    () => ({ session: props.session, path: props.path, refresh: props.refresh }),
    ({ session, path }) => window.mokaccino.bytes(session, path) as Promise<FileBytes>,
  )
  const shape = () => fileShape(props.path)
  const text = () => {
    const data = file()?.data
    return data === undefined ? undefined : decodeText(data)
  }
  const [source, setSource] = createSignal(false)

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex h-8 shrink-0 items-center gap-2 border-b border-line px-3 text-small text-muted">
        <span class="min-w-0 flex-1 truncate font-mono" title={props.path}>
          {props.path}
        </span>
        <Show when={file()}>{(loaded) => <span class="font-mono">{sizeText(loaded().size)}</span>}</Show>
        <Show when={shape() === 'markdown' && text() != null}>
          <button type="button" class="button h-6 px-2" onClick={() => setSource((on) => !on)}>
            {source() ? 'Rendered' : 'Source'}
          </button>
        </Show>
        <button
          type="button"
          class="flex h-6 w-6 items-center justify-center rounded-ui hover:bg-hover hover:text-text"
          title="Read it again"
          aria-label="Read it again"
          onClick={() => void refetch()}
        >
          <RefreshCw size={13} />
        </button>
      </div>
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
          <Match when={shape() === 'markdown' && !source() && text()}>
            {(markdown) => (
              <div class="mx-auto max-w-[860px] px-6 py-4 text-read">
                <Markdown text={markdown()} />
              </div>
            )}
          </Match>
          <Match when={text() !== undefined}>
            <CodeBlock
              class="[&_pre]:min-h-full [&_pre]:rounded-none [&_pre]:border-0"
              lang={text()!.length > HIGHLIGHT_LIMIT ? 'text' : languageOf(props.path)}
              text={text()!}
            />
          </Match>
        </Switch>
      </div>
    </div>
  )
}

function Note(props: { children: JSX.Element }) {
  return <div class="p-4 text-label text-muted">{props.children}</div>
}
