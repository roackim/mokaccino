/**
 * What mokaccino knows of moka's config, against moka's own word (`moka
 * schema`): the forms' types, tools, defaults and patterns are copied (the
 * window needs them before any moka runs), so this test says when they
 * drift. Lockstep: the bundled moka.
 */
import { execFileSync } from 'node:child_process'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildStarter, CONTEXT_KEYS, IMAGE_TYPES, ROLE_DEFAULTS, ROLE_TOOLS, SANDBOX_NAME, SANDBOX_TYPES, SERVER_TYPES } from '../src/shared'
import { MOKA_COMMAND } from './moka-env'

interface Schema {
  servers: { type: string; label: string; fixed_url: string | null; default_url: string | null }[]
  tools: string[]
  role: { preserve_thinking: boolean; tool_timeout: number }
  context: Record<string, unknown>
  sandbox: { types: string[]; name: string; image: string }
  images: string[]
}

describe.skipIf(!MOKA_COMMAND)("moka's config, as mokaccino copies it", () => {
  let moka: Schema
  beforeAll(() => {
    const [command, ...prefix] = MOKA_COMMAND!
    moka = JSON.parse(execFileSync(command!, [...prefix, 'schema'], { encoding: 'utf8' })) as Schema
  })

  it('has the same server types, with their addresses', () => {
    const ours = SERVER_TYPES.map((one) => ({
      type: one.type,
      fixed_url: 'fixedUrl' in one ? one.fixedUrl : null,
      default_url: 'defaultUrl' in one ? one.defaultUrl : null,
    }))
    const theirs = moka.servers.map(({ type, fixed_url, default_url }) => ({ type, fixed_url, default_url }))
    expect(ours.sort((a, b) => a.type.localeCompare(b.type))).toEqual(theirs.sort((a, b) => a.type.localeCompare(b.type)))
  })

  it("has moka's tools in its order, and a role's defaults", () => {
    expect(ROLE_TOOLS.map((tool) => tool.name)).toEqual(moka.tools)
    expect(ROLE_DEFAULTS).toEqual(moka.role)
  })

  it("shows context keys moka has, with moka's defaults", () => {
    for (const [key, value] of Object.entries(CONTEXT_KEYS)) expect([key, moka.context[key]]).toEqual([key, value])
  })

  it("has moka's sandbox types, name pattern, default image, and image types", () => {
    expect([...SANDBOX_TYPES].sort()).toEqual([...moka.sandbox.types].sort())
    expect(SANDBOX_NAME.source).toBe(moka.sandbox.name)
    expect(buildStarter('box')).toContain(`FROM ${moka.sandbox.image}\n`)
    expect([...IMAGE_TYPES].sort()).toEqual([...moka.images].sort())
  })
})
