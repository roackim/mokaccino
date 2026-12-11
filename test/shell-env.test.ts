import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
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

  it('comes from a real shell, and gives up on a missing one', async () => {
    const env = await loginShellEnv('/bin/bash', 10000)
    expect(env?.['HOME']).toBeTruthy()
    expect(await loginShellEnv('/no/such/shell', 2000)).toBeUndefined()
  })

  it('gives up on a shell that waits, and stops what its startup files started', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'mokaccino-shell-'))
    try {
      // A "shell" whose startup starts a long job, then waits for input.
      const mark = join(folder, 'job.pid')
      const shell = join(folder, 'slow-shell')
      writeFileSync(shell, `#!/bin/sh\nsleep 300 &\necho $! > ${mark}\nsleep 300\n`, { mode: 0o755 })
      expect(await loginShellEnv(shell, 500)).toBeUndefined()
      const pid = Number(readFileSync(mark, 'utf8'))
      await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 3000 })
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})
