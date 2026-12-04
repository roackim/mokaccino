/** Approvals and questions, answered through the core, with a real moka. */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Status } from '../src/core/events'
import type { Session } from '../src/core/session'
import { mokaEnv, next, type MokaEnv } from './moka-env'

let env: MokaEnv

beforeEach(async () => {
  env = await mokaEnv()
})

afterEach(async () => {
  await env.dispose()
})

async function asker(): Promise<{ session: Session; statuses: Status[] }> {
  const session = env.session({ settings: { role: 'asker' } })
  const statuses: Status[] = []
  session.on('status', (status) => statuses.push(status))
  await session.start()
  return { session, statuses }
}

describe('approvals', () => {
  it('waits for approval, then runs the call', async () => {
    env.model.script([{ tool: 'bash', args: { command: 'touch made' }, id: 'c1' }], [{ text: 'done' }])
    const { session, statuses } = await asker()
    await session.prompt('go')
    const request = await next(session, 'PermissionRequest')
    expect(request).toMatchObject({ id: 'c1', auto: false })
    expect(session.status).toBe('approval')
    expect(session.waiting).toEqual({ approvals: ['c1'], questions: [] })
    expect(existsSync(join(env.project, 'made'))).toBe(false)

    await expect(session.approve('nope')).rejects.toThrow('no such tool call')
    await session.approve('c1')
    expect((await next(session, 'TurnEnded')).outcome).toBe('done')
    expect(existsSync(join(env.project, 'made'))).toBe(true)
    expect(statuses).toEqual(['starting', 'idle', 'running', 'approval', 'running', 'idle'])
    await expect(session.approve('c1')).rejects.toThrow('no such tool call')
  })

  it('denies with a reason the model reads', async () => {
    env.model.script([{ tool: 'bash', args: { command: 'touch made' }, id: 'c1' }], [{ text: 'ok' }])
    const { session } = await asker()
    await session.prompt('go')
    await next(session, 'PermissionRequest')
    await session.deny('c1', 'use the test runner')
    expect(await next(session, 'ToolResult')).toMatchObject({ id: 'c1', outcome: 'denied' })
    await next(session, 'TurnEnded')
    expect(existsSync(join(env.project, 'made'))).toBe(false)
    expect(JSON.stringify(env.model.requests.at(-1)?.messages)).toContain('use the test runner')
  })

  it('shows the diff an edit would make', async () => {
    writeFileSync(join(env.project, 'a.txt'), 'one\ntwo\nthree\n')
    env.model.script([{ tool: 'edit', args: { path: 'a.txt', search: 'two', replace: 'TWO' }, id: 'e1' }], [{ text: 'ok' }])
    const { session } = await asker()
    await session.prompt('edit it')
    const request = await next(session, 'PermissionRequest')
    expect(request.diff).toMatch(/^--- /m)
    expect(request.diff).toMatch(/^\+\+\+ /m)
    expect(request.diff).toMatch(/^@@ /m)
    expect(request.diff).toContain('-two')
    expect(request.diff).toContain('+TWO')
    await session.approve('e1')
    await next(session, 'TurnEnded')
  })

  it('stops a turn waiting for approval', async () => {
    env.model.script([{ tool: 'bash', args: { command: 'touch made' }, id: 'c1' }])
    const { session } = await asker()
    await session.prompt('go')
    await next(session, 'PermissionRequest')
    await session.stop()
    expect((await next(session, 'TurnEnded')).outcome).toBe('stopped')
    expect(session.status).toBe('idle')
    expect(session.waiting).toEqual({ approvals: [], questions: [] })
  })
})

describe('questions', () => {
  it('waits for the answers and gives them to the model', async () => {
    env.model.script(
      [
        { tool: 'ask', args: { question: 'Which?', options: ['a', 'b'] }, id: 'q1' },
        { tool: 'ask', args: { question: 'Why?' }, id: 'q2' },
      ],
      [{ text: 'thanks' }],
    )
    const { session } = await asker()
    await session.prompt('go')
    const questions = await next(session, 'Questions')
    expect(questions.items.map((item) => item.id)).toEqual(['q1', 'q2'])
    expect(session.status).toBe('question')

    await expect(session.answer({ nope: { choices: [], text: 'x' } })).rejects.toThrow('no such question')
    await session.answer({ q1: { choices: ['b'], text: '' }, q2: { choices: [], text: 'because' } })
    await next(session, 'TurnEnded')
    const told = JSON.stringify(env.model.requests.at(-1)?.messages)
    expect(told).toContain('The user picked: b')
    expect(told).toContain('The user wrote: because')
    const answered = session.since().filter(({ event }) => event.type === 'ToolResult')
    expect(answered.map(({ event }) => event.type === 'ToolResult' && event.answer)).toEqual([
      { choices: ['b'], text: '' },
      { choices: [], text: 'because' },
    ])
  })

  it('dismisses the questions', async () => {
    env.model.script([{ tool: 'ask', args: { question: 'Which?' }, id: 'q1' }], [{ text: 'fine' }])
    const { session } = await asker()
    await session.prompt('go')
    await next(session, 'Questions')
    await session.answer(null)
    expect(await next(session, 'ToolResult')).toMatchObject({ id: 'q1', outcome: 'cancelled' })
    await next(session, 'TurnEnded')
    await expect(session.answer(null)).rejects.toThrow('no question waits')
  })
})
