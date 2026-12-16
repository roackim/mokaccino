/**
 * What an image build's output says (podman's, docker's, BuildKit's): the
 * step it is at, the error it stopped on. Pure: mokaccino's own builds and
 * the agent's are read alike.
 */

/** What a build's output says so far. */
export interface BuildProgress {
  /** The step running, or the last one reached: n of `of`, and what it does. */
  step?: { n: number; of: number; text: string }
  /** What it failed on (the error's own line), once it says so. */
  error?: string
}

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
/** A terminal's colours, moves and titles, and carriage returns: what plain text leaves out. */
const CONTROLS = new RegExp(`${ESC}\\[[0-9;?]*[ -/]*[@-~]|${ESC}\\][^${BEL}]*${BEL}|${ESC}[()][A-Z0-9]|\\r`, 'g')
/** podman (`STEP 7/15: RUN …`), docker's old builder (`Step 7/15 : RUN …`). */
const STEP = /^(?:STEP|Step) (\d+)\/(\d+)\s*:?\s*(.*)$/
/** docker's BuildKit (`#7 [3/9] RUN …`, `#7 [stage 3/9] RUN …`). */
const KIT = /^#\d+ \[(?:[\w.-]+ )?(\d+)\/(\d+)\] (.*)$/
/** A line that says what went wrong: apt's `E: …`, the runtime's `Error: …`. */
const ERROR = /^(?:E:|Error:|ERROR:?|error:|fatal:)\s*(.+)$/
/** The runtime's own last word, which names the step and not the cause: kept only when nothing better was said. */
const RUNTIME = /^(?:Error: building at STEP|ERROR: failed to solve|error building at STEP)/

/** Plain text: a terminal's control sequences left out. */
export const plainText = (text: string): string => text.replace(CONTROLS, '')

/** What a build's output (plain text) says: the step it is at, the error it stopped on. */
export function readBuild(output: string): BuildProgress {
  const read: BuildProgress = {}
  let runtime: string | undefined
  for (const raw of output.split('\n')) {
    const line = raw.trim()
    const step = STEP.exec(line) ?? KIT.exec(line)
    if (step) {
      read.step = { n: Number(step[1]), of: Number(step[2]), text: step[3]!.trim() }
      continue
    }
    if (RUNTIME.test(line)) runtime = line
    else if (ERROR.test(line)) read.error = line
  }
  if (!read.error && runtime) read.error = runtime
  return read
}

/** The last lines of a build's output, for the agent (`count` at most). */
export const lastLines = (text: string, count = 30): string =>
  text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim())
    .slice(-count)
    .join('\n')
