/** An image build's output read (podman's, docker's), and the agent's builds found in its conversation. */
import { describe, expect, it } from 'vitest'
import type { Numbered, SessionEvent } from '../src/shared'
import { lastLines, plainText, readBuild } from '../src/renderer/src/build-output'
import { agentBuild, builtImage } from '../src/renderer/src/sandbox-agents'
import { emptyTranscript, fold, type Transcript } from '../src/renderer/src/transcript'
import { readPrune } from '../src/core/moka'

type Without<E> = E extends unknown ? Omit<E, 'v'> : never

function transcriptOf(...events: Without<SessionEvent>[]): Transcript {
  const transcript = emptyTranscript()
  events.forEach((event, index) =>
    fold(transcript, { seq: index + 1, at: index * 1000, event: { v: 1, ...event } as SessionEvent } as Numbered),
  )
  return transcript
}

describe('a build output', () => {
  it("reads podman's steps and the error it stopped on", () => {
    const output = [
      'STEP 1/15: FROM docker.io/library/ubuntu:26.04',
      'STEP 9/15: RUN apt-get install -y ffmpegg',
      'E: Unable to locate package ffmpegg',
      'Error: building at STEP "RUN apt-get install -y ffmpegg": while running runtime: exit status 100',
    ].join('\n')
    expect(readBuild(output)).toEqual({
      step: { n: 9, of: 15, text: 'RUN apt-get install -y ffmpegg' },
      error: 'E: Unable to locate package ffmpegg',
    })
  })

  it("reads docker's, old and BuildKit, and keeps the runtime's word when nothing better is said", () => {
    expect(readBuild('Step 3/7 : RUN make').step).toEqual({ n: 3, of: 7, text: 'RUN make' })
    expect(readBuild('#6 [2/4] RUN pip install x\n#6 ERROR: process did not complete').step).toEqual({
      n: 2,
      of: 4,
      text: 'RUN pip install x',
    })
    expect(readBuild('ERROR: failed to solve: process "/bin/sh -c make" did not complete').error).toMatch(/^ERROR: failed to solve/)
  })

  it('drops the terminal codes, and keeps the end', () => {
    expect(plainText('\u001b[1;32mSTEP 1/2\u001b[0m\r\n')).toBe('STEP 1/2\n')
    expect(lastLines('a\n\nb\nc  \n', 2)).toBe('b\nc')
  })
})

describe("the agent's builds", () => {
  it('finds the image a command builds', () => {
    expect(builtImage('podman build -t moka-gpu --label moka.sandbox=gpu -f x .')).toBe('moka-gpu')
    expect(builtImage('cd /c && docker buildx build --tag=moka-py:latest .')).toBe('moka-py')
    expect(builtImage('podman run --rm moka-gpu ffmpeg -version')).toBeUndefined()
  })

  it('reads its latest build of the image: running, then how it ended', () => {
    const call = {
      type: 'ToolCall',
      id: 'b1',
      name: 'bash',
      args: '{"command": "podman build -t moka-gpu -f gpu.Containerfile ."}',
    } as const
    const running = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      call,
      { type: 'ToolStarted', id: 'b1', name: 'bash' },
      { type: 'ToolOutput', id: 'b1', name: 'bash', stream: 'stdout', data: 'STEP 4/15: RUN apt-get update\n' },
    )
    expect(agentBuild(running, 'moka-gpu')).toMatchObject({ call: 'b1', code: null, step: { n: 4, of: 15 } })
    expect(agentBuild(running, 'moka-other')).toBeUndefined()
    const failed = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      call,
      { type: 'ToolStarted', id: 'b1', name: 'bash' },
      {
        type: 'ToolResult',
        id: 'b1',
        name: 'bash',
        outcome: 'completed',
        output: 'STEP 9/15: RUN x\nE: Unable to locate package x\n[exit:100]',
        answer: null,
        rule: '',
        message: '',
      },
    )
    expect(agentBuild(failed, 'moka-gpu')).toMatchObject({ code: 100, step: { n: 9 }, error: 'E: Unable to locate package x' })
  })
})

describe("moka's prune answer", () => {
  it('reads the old images, times in ms', () => {
    const text = JSON.stringify({
      images: [{ id: 'sha256:a', sandbox: 'gpu', created: 1700000000.5, size: 42, runtime: 'podman' }, { nope: 1 }],
      removed: ['sha256:a', 3],
    })
    expect(readPrune(text)).toEqual({
      images: [{ id: 'sha256:a', sandbox: 'gpu', runtime: 'podman', size: 42, created: 1700000000500 }],
      removed: ['sha256:a'],
    })
  })
})
