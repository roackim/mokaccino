/**
 * The window's Content Security Policy, injected into index.html at build
 * time. Agent output is untrusted text: nothing in the window may run inline
 * script or reach a remote origin.
 */

const base: Record<string, string> = {
  'default-src': "'none'",
  'script-src': "'self'",
  'style-src': "'self'",
  'img-src': "'self' data:",
  'font-src': "'self'",
  'connect-src': "'none'",
  'base-uri': "'none'",
  'form-action': "'none'",
}

/** Dev only: Vite injects styles as <style> tags and talks to its server over a websocket. */
const dev: Record<string, string> = {
  'style-src': "'self' 'unsafe-inline'",
  'connect-src': "'self' ws://localhost:*",
}

export function contentSecurityPolicy(mode: 'production' | 'development'): string {
  const policy = mode === 'development' ? { ...base, ...dev } : base
  return Object.entries(policy)
    .map(([directive, value]) => `${directive} ${value}`)
    .join('; ')
}
