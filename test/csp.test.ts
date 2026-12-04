import { describe, expect, it } from 'vitest'
import { contentSecurityPolicy } from '../src/main/csp'

const directives = (policy: string) =>
  new Map(policy.split('; ').map((part) => [part.split(' ')[0], part.slice(part.indexOf(' ') + 1)]))

describe('content security policy', () => {
  const release = contentSecurityPolicy('production')

  it('allows no inline script or style and no eval in a build', () => {
    expect(release).not.toContain('unsafe')
  })

  it('allows no remote origin in a build', () => {
    expect(release).not.toMatch(/https?:|wss?:|\*/)
  })

  it('denies by default and loads scripts only from the app', () => {
    const policy = directives(release)
    expect(policy.get('default-src')).toBe("'none'")
    expect(policy.get('script-src')).toBe("'self'")
    expect(policy.get('connect-src')).toBe("'none'")
  })

  it('never relaxes scripts in dev', () => {
    expect(directives(contentSecurityPolicy('development')).get('script-src')).toBe("'self'")
  })
})
