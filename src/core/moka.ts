/**
 * The one place moka commands are started (design_base.md: remote hosts).
 * In v1 moka runs on this machine; a remote host will add a prefix here
 * (`ssh host`, `wsl.exe -d <distro> --`) and nothing else will change.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFile } from 'node:fs/promises'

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

  /** Starts `moka <args>` in `cwd`, with its three standard streams piped. */
  spawn(args: string[], cwd: string): ChildProcessWithoutNullStreams {
    const [executable, ...prefix] = this.command
    return spawn(executable!, [...prefix, ...args], { cwd, env: this.env, stdio: 'pipe' })
  }
}
