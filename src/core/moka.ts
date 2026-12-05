/**
 * The one place moka commands are started (design_base.md: remote hosts).
 * In v1 moka runs on this machine; a remote host will add a prefix here
 * (`ssh host`, `wsl.exe -d <distro> --`) and nothing else will change.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'

export interface MokaOptions {
  /** The moka executable and any arguments before the command. Default: `moka` on the PATH. */
  command?: string[]
  /** The environment moka runs with. Default: this process's. */
  env?: NodeJS.ProcessEnv
}

export class Moka {
  readonly command: readonly string[]
  readonly env: NodeJS.ProcessEnv

  constructor(options: MokaOptions = {}) {
    this.command = options.command?.length ? options.command : ['moka']
    this.env = options.env ?? process.env
  }

  /**
   * Reads a file where moka runs (its conversation files); undefined when
   * there is none. In v1 that is this machine; a remote host will read it
   * through the same prefix as the commands.
   */
  async readFile(path: string): Promise<string | undefined> {
    try {
      return await readFile(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  /** Deletes a file where moka runs (a conversation); nothing when there is none. */
  async removeFile(path: string): Promise<void> {
    await rm(path, { force: true })
  }

  /**
   * Runs `moka list <args> --json` in `cwd`: the choices moka offers. moka
   * may list what it could and still fail (a server down): `error` says why.
   */
  async list(args: string[], cwd: string): Promise<{ items: unknown[]; error?: string }> {
    const child = this.spawn(['list', ...args, '--json'], cwd)
    child.stdin.end()
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (text: string) => (stdout += text))
    child.stderr.setEncoding('utf8').on('data', (text: string) => (stderr += text))
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject)
      child.once('close', resolve)
    })
    let items: unknown[] = []
    try {
      const parsed: unknown = JSON.parse(stdout)
      if (Array.isArray(parsed)) items = parsed
    } catch {
      // nothing listed
    }
    const last = stderr.trim().split('\n').at(-1)?.replace(/^moka: /, '')
    return code === 0 ? { items } : { items, error: last || `moka list exited (${code})` }
  }

  /** Starts `moka <args>` in `cwd`, with its three standard streams piped. */
  spawn(args: string[], cwd: string): ChildProcessWithoutNullStreams {
    const [executable, ...prefix] = this.command
    return spawn(executable!, [...prefix, ...args], { cwd, env: this.env, stdio: 'pipe' })
  }
}
