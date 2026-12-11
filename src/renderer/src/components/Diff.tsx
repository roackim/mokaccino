/**
 * A tool's edit in the chat: its unified diff, drawn as a diff tab draws
 * git's (`CodeDiff`), in a box of its own. The file's name, for the
 * highlighting, from the diff's header.
 */
import { diffRows } from '../views'
import { CodeDiff } from './DiffViews'

export function Diff(props: { diff: string }) {
  const path = () => /^\+\+\+ (?:b\/)?(.+)$/m.exec(props.diff)?.[1]?.trim() ?? ''
  return (
    <div class="overflow-auto rounded-ui border border-line bg-bg">
      <CodeDiff path={path()} rows={diffRows(props.diff)} />
    </div>
  )
}
