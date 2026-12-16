/**
 * Each sandbox's agent: a setup session about it, a chat as any other, in
 * its own tab and the lists (FOUNDATIONAL_DECISIONS.md, 2026-12-16): the
 * project's latest about it, or a new one; a new sandbox's, about none
 * until the agent writes it.
 */
import type { SessionInfo } from '../../shared'
import { callSummary, resultStatus } from './tools'
import type { Transcript } from './transcript'
import { plainText, readBuild, type BuildProgress } from './build-output'

/** The sandbox a setup session is about: the one it was started for, else the one its turns made. */
export const agentSandbox = (session: SessionInfo): string | undefined =>
  session.setup?.sandbox ?? session.setup?.changes.find((change) => !change.removed)?.name

/** A chat's name in a tab or a list: its title; a sandbox's agent, "Sandbox gpu" (its own title says little: "sandbox"). */
export const chatTitle = (session: SessionInfo): string =>
  session.setup ? `Sandbox ${agentSandbox(session) ?? 'setup'}` : session.title || 'New session'

/** The setup sessions on `host` about sandbox `name`, newest first. */
export const agentsAbout = (sessions: SessionInfo[], host: string, name: string): SessionInfo[] =>
  sessions.filter(
    (one) =>
      one.setup && one.project.host === host && (one.setup.sandbox === name || one.setup.changes.some((change) => change.name === name)),
  )

/** The agents being made, by what they are about and machine: one at a time. */
const making = new Map<string, Promise<string | undefined>>()

/** Makes an agent (`make`: a new setup session's id), unless one about the same is being made: that one. */
export function makeAgent(about: string, host: string, make: () => Promise<string | undefined>): Promise<string | undefined> {
  const key = `${about}@${host}`
  let made = making.get(key)
  if (!made) {
    made = make()
    making.set(key, made)
    void made.finally(() => making.delete(key))
  }
  return made
}

/** A build the agent runs (a bash call), read as mokaccino's own are. */
export interface AgentBuild extends BuildProgress {
  /** Its call in the transcript. */
  call: string
  started?: number
  /** null: running; else its exit code (-1: it ended some other way). */
  code: number | null
  output: string
}

/** `podman build … -t moka-gpu …`, `docker buildx build --tag=…`: the image it builds. */
const BUILD = /\b(?:podman|docker)(?:\s+buildx)?\s+build\b/
const TAG = /(?:^|\s)(?:-t|--tag)(?:\s+|=)("[^"]+"|'[^']+'|\S+)/

/** The image a command builds, if it is a build. */
export function builtImage(command: string): string | undefined {
  if (!BUILD.test(command)) return undefined
  const tag = TAG.exec(command)?.[1]?.replace(/^["']|["']$/g, '')
  // `moka-gpu:latest` is `moka-gpu`.
  return tag?.replace(/:latest$/, '')
}

/** The agent's latest build of `image` in its conversation, if any. */
export function agentBuild(transcript: Transcript, image: string): AgentBuild | undefined {
  if (!image) return undefined
  const wanted = image.replace(/:latest$/, '')
  for (let at = transcript.items.length - 1; at >= 0; at--) {
    const item = transcript.items[at]!
    if (item.kind !== 'assistant') continue
    for (let part = item.parts.length - 1; part >= 0; part--) {
      const tool = item.parts[part]!
      if (tool.kind !== 'tool' || tool.name !== 'bash' || builtImage(callSummary('bash', tool.args)) !== wanted) continue
      // Asked, not approved yet: no build.
      if (tool.state === 'draft' || tool.state === 'called' || tool.state === 'waiting') continue
      const output = plainText(tool.background?.output || tool.output)
      const done = tool.background ? tool.background.ended : tool.state === 'done' ? tool.outcome : undefined
      let code: number | null = null
      if (done) {
        const status = tool.background
          ? tool.background.ended?.code
          : tool.outcome
            ? resultStatus(tool.outcome, tool.output).status
            : undefined
        code =
          typeof status === 'number'
            ? status
            : status === 'ok'
              ? 0
              : typeof status === 'string' && /^exit (-?\d+)$/.test(status)
                ? Number(status.slice(5))
                : -1
      }
      // Denied or stopped before it ran: none.
      if (tool.state === 'done' && tool.outcome !== 'completed' && !tool.background && !output.trim()) continue
      const read = readBuild(output)
      return { call: tool.id, ...(tool.started !== undefined && { started: tool.started }), code, output, ...read }
    }
  }
  return undefined
}
