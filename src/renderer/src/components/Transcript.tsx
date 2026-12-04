import { For, Match, Switch } from 'solid-js'
import type { Item, Part, Transcript as Model } from '../transcript'
import { Markdown } from './Markdown'
import { QuestionsRecord } from './QuestionsRecord'
import { ThinkingLine } from './ThinkingLine'
import { ToolLine } from './ToolLine'

/** The session's transcript; `running`: the last reply may still stream. */
export function Transcript(props: { transcript: Model; running: boolean }) {
  const last = () => props.transcript.items.at(-1)
  return (
    <div class="mx-auto flex max-w-[860px] flex-col gap-4 px-6 py-6">
      <For each={props.transcript.items}>
        {(item) => <Entry item={item} streaming={props.running && item === last()} />}
      </For>
    </div>
  )
}

function Entry(props: { item: Item; streaming: boolean }) {
  return (
    <Switch>
      <Match when={props.item.kind === 'user' && props.item}>
        {(item) => (
          <div class="rounded-ui bg-raised px-4 py-3 text-[15px] whitespace-pre-wrap">{item().text}</div>
        )}
      </Match>
      <Match when={props.item.kind === 'assistant' && props.item}>
        {(item) => <Reply parts={item().parts} streaming={props.streaming} />}
      </Match>
      <Match when={props.item.kind === 'notice' && props.item}>
        {(item) => (
          <div class={`text-[13px] ${item().level === 'error' ? 'text-failed' : 'text-muted'}`}>{item().text}</div>
        )}
      </Match>
      <Match when={props.item.kind === 'background' && props.item}>
        {(item) => <div class="text-[13px] text-muted">{item().label}</div>}
      </Match>
      <Match when={props.item.kind === 'compaction' && props.item}>
        {(item) => (
          <div class="text-[13px] text-muted">
            {item().state === 'running' ? 'compacting…' : item().state === 'done' ? 'compacted' : 'compaction failed'}
          </div>
        )}
      </Match>
    </Switch>
  )
}

/** A reply: its thinking, text and tool calls, in order, as bullets. */
function Reply(props: { parts: Part[]; streaming: boolean }) {
  const lastPart = () => props.parts.at(-1)
  return (
    <div class="flex flex-col gap-1">
      <For each={props.parts}>
        {(part) => (
          <Switch>
            <Match when={part.kind === 'thinking' && part}>{(thinking) => <ThinkingLine part={thinking()} />}</Match>
            <Match when={part.kind === 'text' && part}>
              {(text) => (
                <div class="relative pl-5 text-[15px]">
                  <span class="absolute top-[0.6em] left-1 size-1.5 rounded-full bg-muted" />
                  <Markdown text={text().text} streaming={props.streaming && part === lastPart()} />
                </div>
              )}
            </Match>
            {/* An ask call is drawn by its questions. */}
            <Match when={part.kind === 'tool' && part.name !== 'ask' && part}>
              {(tool) => <ToolLine tool={tool()} />}
            </Match>
            <Match when={part.kind === 'questions' && part}>{(form) => <QuestionsRecord form={form()} />}</Match>
          </Switch>
        )}
      </For>
    </div>
  )
}
