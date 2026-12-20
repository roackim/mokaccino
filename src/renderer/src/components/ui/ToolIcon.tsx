/** A tool's icon (a wrench for any other, MCP tools included). */
import { FilePen, FilePlus, FileText, MessageCircleQuestion, SquareTerminal, Wrench } from 'lucide-solid'
import type { JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'

const ICONS: Record<string, (props: { size: number; class: string }) => JSX.Element> = {
  bash: SquareTerminal,
  read: FileText,
  write: FilePlus,
  edit: FilePen,
  ask: MessageCircleQuestion,
}

/** The tool's icon (a wrench for any other, MCP tools included). */
export function ToolIcon(props: { name: string; class?: string }) {
  return (
    <Dynamic
      component={(Object.hasOwn(ICONS, props.name) ? ICONS[props.name] : Wrench) ?? Wrench}
      size={14}
      class={`shrink-0 ${props.class ?? ''}`}
    />
  )
}
