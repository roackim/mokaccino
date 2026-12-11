/**
 * The user's login shell environment (FOUNDATIONAL_DECISIONS.md, API keys):
 * a mokaccino started from a desktop launcher does not see what the shell's
 * startup files set (`DEEPSEEK_API_KEY`, `~/.local/bin` on the PATH). It asks
 * the shell once, at startup, as VS Code does.
 */
import { spawn } from 'node:child_process'

/** Variables of the shell itself, not of the user's setup. */
const OWN = new Set(['SHLVL', 'PWD', 'OLDPWD', '_'])

/**
 * Runs `$SHELL -l -i -c` (login and interactive: both kinds of startup files)
 * to print its environment between two markers. Undefined when it fails or
 * takes longer than `timeout` ms (a startup file waiting for input).
 */
export function loginShellEnv(
  shell = process.env['SHELL'],
  timeout = 5000,
): Promise<Record<string, string> | undefined> {
  if (!shell || process.platform === 'win32') return Promise.resolve(undefined)
  const mark = `mokaccino-env-${Math.random().toString(36).slice(2)}`
  return new Promise((resolve) => {
    let output = ''
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(shell, ['-l', '-i', '-c', `printf '%s' ${mark}; env -0; printf '%s' ${mark}`], {
        stdio: ['ignore', 'pipe', 'ignore'],
        env: process.env,
        // Its own process group: past the time, what its startup files started goes with it (as login_env).
        detached: true,
      })
    } catch {
      resolve(undefined)
      return
    }
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid!, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
      resolve(undefined)
    }, timeout)
    child.stdout!.setEncoding('utf8').on('data', (text: string) => (output += text))
    child.once('error', () => {
      clearTimeout(timer)
      resolve(undefined)
    })
    child.once('close', () => {
      clearTimeout(timer)
      resolve(parseEnv(output, mark))
    })
  })
}

/** The variables printed by `env -0` between the two `mark`s; undefined without them. */
export function parseEnv(output: string, mark: string): Record<string, string> | undefined {
  const start = output.indexOf(mark)
  const end = output.lastIndexOf(mark)
  if (start < 0 || end <= start) return undefined
  const env: Record<string, string> = {}
  for (const line of output.slice(start + mark.length, end).split('\0')) {
    const equals = line.indexOf('=')
    if (equals > 0) env[line.slice(0, equals)] = line.slice(equals + 1)
  }
  return env
}

/**
 * mokaccino's environment, completed by the shell's: a variable mokaccino
 * lacks is taken from the shell; one it has is kept (whoever started it
 * meant it), except PATH, which is the shell's (the launcher's is minimal).
 */
export function withShellEnv(own: NodeJS.ProcessEnv, shell: Record<string, string> | undefined): NodeJS.ProcessEnv {
  const env = { ...own }
  for (const [key, value] of Object.entries(shell ?? {})) {
    if (OWN.has(key)) continue
    if (key === 'PATH' || env[key] === undefined) env[key] = value
  }
  return env
}
