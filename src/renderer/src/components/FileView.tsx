import { createMemo, createResource, Match, Show, Switch, type JSX } from 'solid-js'
import { placeKey, type FileBytes, type Place, type Project } from '../../../shared'
import { decodeText, fileShape, imageType, sizeText } from '../views'
import { Editor, editorKey, editorText, isDirty } from './Editor'
import { Markdown } from './Markdown'
import { errorText } from '../notices'
import { api } from '../api'
import { Loading } from './ui/Loading'

/**
 * One file of the project (or of mokaccino's moka config, `MOKA_FILES`): a
 * text file in its editor, markdown rendered (its source: the editor), an
 * image, a PDF. Its tab says which file; the tab row holds its buttons
 * (`source`, read again: `refresh` goes up); `bar` goes over it.
 */
export function FileView(props: {
  place: Place
  path: string
  refresh: number
  pdfRefresh: number
  source: boolean
  focus: boolean
  onSaved: () => void
}) {
  const shape = () => fileShape(props.path)
  const key = () => editorKey(placeKey(props.place), props.path)
  // A PDF is not read here: its viewer asks for it (`Pdf`).
  const [file] = createResource(
    () => shape() !== 'pdf' && { place: props.place, path: props.path, refresh: props.refresh },
    ({ place, path }) => api.bytes(place, path) as Promise<FileBytes>,
  )
  const text = createMemo(() => {
    const data = file()?.data
    return data === undefined ? undefined : decodeText(data)
  })
  return (
    <div class="tab-view chat-pane flex min-h-0 flex-1 flex-col">
      <div class="min-h-0 flex-1 overflow-auto">
        <Switch>
          <Match when={shape() === 'pdf' && typeof props.place !== 'string' && props.place}>
            {(project) => <Pdf project={project()} path={props.path} refresh={props.pdfRefresh} />}
          </Match>
          <Match when={shape() === 'pdf'}>
            <Note>PDF preview is only available for project files.</Note>
          </Match>
          <Match when={file.error as Error | undefined}>
            {(error) => <Note>Cannot read it: {errorText(error())}</Note>}
          </Match>
          <Match when={file.loading && !file.latest}>
            <Loading label="Reading the file" />
          </Match>
          <Match when={file() && file()!.data === undefined}>
            <Note>Too big to show ({sizeText(file()!.size)}).</Note>
          </Match>
          <Match when={shape() === 'image' && file()?.data !== undefined}>
            <Show when={file()!.data} fallback={<Note>Empty image file.</Note>}>
              {(data) => (
                <div class="flex justify-center p-4">
                  <img class="max-w-full" src={`data:${imageType(props.path)};base64,${data()}`} alt={props.path} />
                </div>
              )}
            </Show>
          </Match>
          <Match when={text() === null}>
            <Note>Not a text file ({sizeText(file()!.size)}).</Note>
          </Match>
          <Match when={shape() === 'markdown' && !props.source && text() !== undefined}>
            {/* What the editor holds while the source has unsaved edits. */}
            <div class="mx-auto chat-column px-6 py-4 text-chat">
              <Markdown text={(isDirty(key()) ? editorText(key()) : undefined) ?? text()!} />
            </div>
          </Match>
          {/* An empty file's data is "": the text is what says it is one. */}
          <Match when={text() !== undefined}>
            <Editor place={props.place} path={props.path} data={file()?.data ?? ''} focus={props.focus} onSaved={props.onSaved} />
          </Match>
        </Switch>
      </div>
    </div>
  )
}

/**
 * A PDF, in Chromium's own viewer (pages, zoom, find, print), read through
 * mokaccino's own scheme (src/main/index.ts): the viewer names it by its
 * file, and it may be larger than a text file. Read again: a new URL.
 */
function Pdf(props: { project: Project; path: string; refresh: number }) {
  const url = () =>
    `mokaccino-pdf://pdf/${encodeURIComponent(placeKey(props.project))}/${props.path.split('/').map(encodeURIComponent).join('/')}${props.refresh ? `?again=${props.refresh}` : ''}`
  return <iframe class="block h-full w-full border-0" src={url()} title={props.path} />
}

function Note(props: { children: JSX.Element }) {
  return <div class="p-4 text-label text-muted">{props.children}</div>
}
