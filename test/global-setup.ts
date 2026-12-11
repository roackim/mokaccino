/**
 * Before any test: the bundle's copies of the helpers made the scripts'
 * again (the remote tests run `build/moka/start`, copied by
 * scripts/bundle-moka.sh: a change to scripts/remote-start.py was tested
 * only after `npm run moka`); and, with no bundle, a loud word of what
 * does not run, rather than a quiet count of skipped tests.
 */
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export default function setup(): void {
  const bundle = join(process.cwd(), 'build', 'moka')
  if (!existsSync(join(bundle, 'moka'))) {
    const moka = process.env['MOKA'] ? `$MOKA (${process.env['MOKA']})` : 'nothing: the tests that run moka fail'
    console.warn(`\n  No moka bundle (npm run moka): the remote host tests are skipped; moka is ${moka}.\n`)
    return
  }
  for (const [script, copy] of [
    ['remote-start.py', 'start'],
    ['terminal.py', 'terminal'],
  ] as const) {
    const from = join(process.cwd(), 'scripts', script)
    const to = join(bundle, copy)
    if (!existsSync(to) || !readFileSync(from).equals(readFileSync(to))) copyFileSync(from, to)
  }
}
