import { createEffect, createMemo, createResource, Match, onCleanup, Switch, type JSX } from 'solid-js'
import type { FileBytes, Project } from '../../../core/events'
import { decodeText, fileShape, imageType, sizeText } from '../views'
import { Editor, editorKey, editorText } from './Editor'
import { Markdown } from './Markdown'

/**
 * One file of the project: a text file in its editor, markdown rendered
 * (its source: the editor), an image, a PDF. Its tab says which file; the
 * tab row holds its buttons (`source`, read again: `refresh` goes up).
 */
export function FileView(props: { project: Project; path: string; refresh: number; source: boolean; focus: boolean; onSaved: () => void }) {
  const [file] = createResource(
    () => ({ project: props.project, path: props.path, refresh: props.refresh }),
    ({ project, path }) => window.mokaccino.bytes(project, path) as Promise<FileBytes>,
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
          <Match when={shape() === 'pdf' && file()?.data}>{(data) => <Pdf data={data()} />}</Match>
          <Match when={text() === null}>
            <Note>Not a text file ({sizeText(file()!.size)}).</Note>
          </Match>
          <Match when={shape() === 'markdown' && !props.source && text() !== undefined}>
            {/* What the editor holds, unsaved or not, when the source was edited. */}
            <div class="mx-auto chat-column px-6 py-4 text-chat">
              <Markdown text={editorText(editorKey(props.project, props.path)) ?? text()!} />
            </div>
          </Match>
          <Match when={text() !== undefined && file()?.data}>
            {(data) => <Editor project={props.project} path={props.path} data={data()} focus={props.focus} onSaved={props.onSaved} />}
          </Match>
        </Switch>
      </div>
    </div>
  )
}

/** A PDF, in Chromium's own viewer (pages, zoom, find, print): its bytes as a blob: URL, let go with the tab. */
function Pdf(props: { data: string }) {
  const url = createMemo(() => {
    const bytes = Uint8Array.from(atob(props.data), (char) => char.charCodeAt(0))
    return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  })
  createEffect(() => {
    const now = url()
    onCleanup(() => URL.revokeObjectURL(now))
  })
  return <iframe class="block h-full w-full border-0" src={url()} title="PDF" />
}

function Note(props: { children: JSX.Element }) {
  return <div class="p-4 text-label text-muted">{props.children}</div>
}
