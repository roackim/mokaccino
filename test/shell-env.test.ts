import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { tempFolder } from './temp'
import { loginShellEnv, parseEnv, withShellEnv } from '../src/core/shell-env'

describe("the login shell's environment", () => {
  it('is read between the markers', () => {
    expect(parseEnv('motd noise\nMARKA=1\0B=x=y\0\0MARK tail', 'MARK')).toEqual({ A: '1', B: 'x=y' })
    expect(parseEnv('no markers', 'MARK')).toBeUndefined()
  })

  it('fills what mokaccino lacks, takes the PATH, keeps what it was started with', () => {
    const env = withShellEnv(
      { PATH: '/usr/bin', MOKA: '/mine/moka', HOME: '/h' },
      { PATH: '/home/u/.local/bin:/usr/bin', MOKA: '/other', DEEPSEEK_API_KEY: 'k', SHLVL: '2', PWD: '/x' },
    )
    expect(env).toEqual({ PATH: '/home/u/.local/bin:/usr/bin', MOKA: '/mine/moka', HOME: '/h', DEEPSEEK_API_KEY: 'k' })
    expect(withShellEnv({ A: '1' }, undefined)).toEqual({ A: '1' })
  })

  it('comes from the shell, its startup output aside, and gives up on a missing one', async () => {
    // A stand-in for the user's shell (whose real startup files differ by machine): its "profile"
    // prints and sets a variable, then it runs the command it is given (`-l -i -c CMD`).
    const folder = tempFolder('shell')
    const shell = join(folder, 'login-shell')
    writeFileSync(shell, `#!/bin/sh\necho 'Welcome!'\nexport FROM_PROFILE=yes\nexec /bin/sh -c "$4"\n`, { mode: 0o755 })
    const env = await loginShellEnv(shell, 10000)
    expect(env?.['FROM_PROFILE']).toBe('yes')
    expect(env?.['HOME']).toBe(process.env['HOME'])
    expect(await loginShellEnv('/no/such/shell', 2000)).toBeUndefined()
  })

  it('gives up on a shell that waits, and stops what its startup files started', async () => {
    const folder = tempFolder('shell')
    // A "shell" whose startup starts a long job, then waits for input.
    const mark = join(folder, 'job.pid')
    const shell = join(folder, 'slow-shell')
    writeFileSync(shell, `#!/bin/sh\nsleep 300 &\necho $! > ${mark}\nsleep 300\n`, { mode: 0o755 })
    expect(await loginShellEnv(shell, 500)).toBeUndefined()
    const pid = Number(readFileSync(mark, 'utf8'))
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 3000 })
  })
})
