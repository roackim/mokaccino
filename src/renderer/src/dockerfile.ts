/**
 * Containerfiles and Dockerfiles in the editor: their instructions as
 * keywords, comments, strings, variables and flags; and a RUN, CMD or
 * ENTRYPOINT in shell form as shell, its `\`-continued lines included.
 * CodeMirror's own Dockerfile mode knows `Dockerfile` alone, and leaves
 * the shell plain.
 */
import { LanguageSupport, StreamLanguage, type StreamParser } from '@codemirror/language'
import { shell } from '@codemirror/legacy-modes/mode/shell'

const INSTRUCTION =
  /^(from|run|cmd|label|maintainer|expose|env|add|copy|entrypoint|volume|user|workdir|arg|onbuild|stopsignal|healthcheck|shell)\b/i
/** Instructions whose arguments, unless a JSON array, are a shell command. */
const SHELL_FORM = /^(run|cmd|entrypoint)$/i

/** The shell mode's state: its tokenizers' stack. */
type ShellState = { tokens: unknown[] }
const sh = shell as StreamParser<ShellState>
const shellStart = (): ShellState => sh.startState!(2)

interface State {
  /** The instruction the line is in (lower case); none: at a line's start. */
  instruction: string | undefined
  /** Its arguments are a shell command: the shell's own state. */
  shell: ShellState | undefined
  /** The line before ended with `\`: this one goes on with it. */
  continued: boolean
}

const parser: StreamParser<State> = {
  name: 'dockerfile',
  startState: () => ({ instruction: undefined, shell: undefined, continued: false }),
  copyState: (state) => ({
    ...state,
    shell: state.shell && { tokens: [...state.shell.tokens] },
  }),
  token(stream, state) {
    if (stream.sol()) {
      const goesOn = state.continued
      state.continued = /\\\s*$/.test(stream.string)
      if (!goesOn) {
        state.instruction = undefined
        state.shell = undefined
      }
      // A comment line: its own, or within a continued instruction (Docker drops it).
      if (stream.match(/^\s*#.*/)) {
        if (!goesOn) state.continued = false
        return 'comment'
      }
    }
    if (state.shell) return sh.token(stream, state.shell)
    if (stream.eatSpace()) return null
    if (!state.instruction) {
      const found = stream.match(INSTRUCTION) as RegExpMatchArray | null
      if (!found) {
        stream.skipToEnd()
        return null
      }
      state.instruction = found[1]!.toLowerCase()
      if (SHELL_FORM.test(state.instruction) && !/^\s*\[/.test(stream.string.slice(stream.pos))) state.shell = shellStart()
      return 'keyword'
    }
    if (stream.match(/^--[\w-]+/)) return 'attribute'
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'[^']*'?/)) return 'string'
    if (stream.match(/^\$\{[^}]*\}?/) || stream.match(/^\$\w+/)) return 'variableName.special'
    if (state.instruction === 'from' && stream.match(/^as\b/i)) return 'keyword'
    // HEALTHCHECK … CMD: the command, as a RUN's.
    if (state.instruction === 'healthcheck' && stream.match(/^cmd\b/i)) {
      if (!/^\s*\[/.test(stream.string.slice(stream.pos))) state.shell = shellStart()
      return 'keyword'
    }
    if (stream.match(/^\w+(?==)/)) return 'def'
    if (stream.match(/^\d+(\/(tcp|udp))?\b/)) return 'number'
    if (stream.match(/^[^\s"'$\\]+/)) return null
    stream.next()
    return null
  },
  languageData: { commentTokens: { line: '#' } },
}

const language = StreamLanguage.define(parser)

/** A Containerfile or Dockerfile by its name: `Containerfile`, `gpu.Containerfile`, `Dockerfile.dev`. */
export const isDockerfile = (name: string): boolean => /^(docker|container)file(\..+)?$|\.(docker|container)file$/i.test(name)

export const dockerfile = (): LanguageSupport => new LanguageSupport(language)
