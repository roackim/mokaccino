/**
 * mokaccino's moka config, for the settings' forms and the home page
 * (FOUNDATIONAL_DECISIONS.md): read whole, saved a part at a time (refused
 * over a change made since it was read), checked by moka; whether moka can
 * run (its servers, its models). Main only routes to it.
 */
import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { CHANGED_ON_DISK, type ConfigProblem, type MokaConfig, type MokaParts, type MokaStatus } from '../shared'
import { listedModels, type Moka } from './moka'
import {
  checkContext,
  checkMcp,
  checkRoles,
  checkSandboxes,
  checkServers,
  canonical,
  CONTEXT_FILE,
  contextToml,
  ensureMokaProject,
  MCP_FILE,
  mcpToml,
  mokaProjectKey,
  readContext,
  readMcp,
  readRoles,
  readSandboxes,
  readServers,
  SERVERS_FILE,
  serversToml,
  writeConfigFile,
  writeRoles,
  writeSandboxes,
} from './moka-files'

/** How long a status is kept (ms): asked on each focus of the window, it would ask every server each time. */
const STATUS_KEPT = 30_000

export interface MokaSettingsOptions {
  moka: Moka
  /** mokaccino's own moka config folder. */
  folder: string
  /** A part other than the sandboxes saved: open sessions are told (they restart to read it). */
  configChanged: () => void
  /** Sandboxes saved: those whose files changed (only their sessions need a restart). */
  sandboxesChanged: (changed: string[]) => void
}

export class MokaSettings {
  private statusAsked?: { at: number; status: Promise<MokaStatus> }
  private saving: Promise<void> = Promise.resolve()

  constructor(private readonly options: MokaSettingsOptions) {}

  /** moka's word on its config (`moka check`); a check that cannot run is one problem. */
  async check(): Promise<ConfigProblem[]> {
    try {
      return (await this.options.moka.check(homedir())).problems
    } catch (error) {
      return [{ file: null, message: `moka check failed: ${(error as Error).message}` }]
    }
  }

  /** The config as the forms show it, and what `moka check` finds; `unread`: files that are not valid TOML. */
  async config(): Promise<MokaConfig> {
    const { folder, moka } = this.options
    await moka.ready()
    const [servers, roles, context, mcp, sandboxes, problems] = await Promise.all([
      readServers(folder),
      readRoles(folder),
      readContext(folder),
      readMcp(folder),
      readSandboxes(folder),
      this.check(),
    ])
    const unread = [servers.error, ...roles.errors, context.error, mcp.error, ...sandboxes.errors].filter(
      (error): error is string => !!error,
    )
    return {
      folder,
      servers: servers.servers,
      roles: roles.roles,
      context: { values: context.values, rest: context.rest },
      mcp: mcp.servers,
      sandboxes: sandboxes.sandboxes,
      sandboxFiles: sandboxes.files,
      unread,
      problems,
    }
  }

  /** A part as the forms get it, read now. */
  async part(part: unknown): Promise<MokaParts[keyof MokaParts]> {
    const { folder } = this.options
    if (part === 'servers') return (await readServers(folder)).servers
    if (part === 'roles') return (await readRoles(folder)).roles
    if (part === 'context') return (await readContext(folder)).values
    if (part === 'mcp') return (await readMcp(folder)).servers
    if (part === 'sandboxes') return (await readSandboxes(folder)).sandboxes
    throw new Error('unknown part')
  }

  /**
   * Saves a part (the previous files kept as `.bak`), then checks the
   * config. `base`: the part as the form read it (JSON); the files changed
   * since (the agent, a hand edit): refused, as an editor's save. Gives the
   * part as now on disk, the base of the next save.
   */
  async save(part: unknown, value: unknown, base?: unknown): Promise<{ problems: ConfigProblem[]; part: MokaParts[keyof MokaParts] }> {
    const run = this.saving.then(() => this.savePart(part, value, base))
    this.saving = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private async savePart(part: unknown, value: unknown, base?: unknown): Promise<{ problems: ConfigProblem[]; part: MokaParts[keyof MokaParts] }> {
    const { folder, moka } = this.options
    await moka.ready()
    // Compared as data, keys in any order (the window's store may keep another order than the file's).
    if (typeof base === 'string' && canonical(await this.part(part)) !== canonical(JSON.parse(base))) throw new Error(CHANGED_ON_DISK)
    if (part === 'servers') await writeConfigFile(folder, SERVERS_FILE, serversToml(checkServers(value)))
    else if (part === 'roles') await writeRoles(folder, checkRoles(value))
    else if (part === 'mcp') await writeConfigFile(folder, MCP_FILE, mcpToml(checkMcp(value)))
    else if (part === 'context') {
      // The keys the form does not show stay as the file has them now.
      const { rest } = await readContext(folder)
      await writeConfigFile(folder, CONTEXT_FILE, contextToml(checkContext(value), rest))
    } else if (part === 'sandboxes') this.options.sandboxesChanged(await writeSandboxes(folder, checkSandboxes(value)))
    else throw new Error('unknown part')
    if (part !== 'sandboxes') this.options.configChanged()
    this.statusAsked = undefined
    return { problems: await this.check(), part: await this.part(part) }
  }

  /** A project's folder in moka's config (`projects/<key>`): its key; made when missing with `make`. */
  async project(path: unknown, host: unknown, make: unknown): Promise<string> {
    await this.options.moka.ready()
    if (typeof path !== 'string' || !path.startsWith('/')) throw new Error('bad project')
    // moka keys a project by its resolved path; a remote one's is resolved there (taken as given here).
    const resolved = host === 'local' ? await realpath(path).catch(() => path) : path
    return make === true ? ensureMokaProject(this.options.folder, resolved) : mokaProjectKey(resolved)
  }

  /** The folders of this machine's projects that have sandboxes of their own (their images are asked for). */
  async sandboxProjects(): Promise<string[]> {
    const { files } = await readSandboxes(this.options.folder)
    return [...new Set(Object.values(files).flatMap((file) => (file.projectPath ? [file.projectPath] : [])))]
  }

  /**
   * Whether moka can run: its servers, the models it reaches, why a server
   * gives none, the config's problems. The last one for `STATUS_KEPT`;
   * `fresh` (Check again, a save) asks now.
   */
  status(fresh = false): Promise<MokaStatus> {
    if (!fresh && this.statusAsked && Date.now() - this.statusAsked.at < STATUS_KEPT) return this.statusAsked.status
    const status = this.readStatus()
    this.statusAsked = { at: Date.now(), status }
    status.catch(() => {
      if (this.statusAsked?.status === status) this.statusAsked = undefined
    })
    return status
  }

  private async readStatus(): Promise<MokaStatus> {
    const { folder, moka } = this.options
    await moka.ready()
    const failed = (error: unknown) => ({ items: [] as unknown[], error: (error as Error).message })
    const [servers, problems, listed, models] = await Promise.all([
      readServers(folder),
      this.check(),
      moka.list(['servers'], homedir()).catch(failed),
      moka.list(['models'], homedir()).catch(failed),
    ])
    // `moka list servers --json`: each server, whether it answers, and why not (`cannot connect`,
    // `HTTP 401 (check the API key)`); `moka list models --json`: what each offers. A server is
    // usable when it answers with at least one model. Only model lists are asked for: no prompt is sent.
    const modelRows = listedModels(models.items)
    const offered = new Map<string, number>()
    for (const model of modelRows) offered.set(model.server, (offered.get(model.server) ?? 0) + 1)
    const reached = listed.items.flatMap((item) => {
      const one = item as { name?: unknown; reachable?: unknown; error?: unknown }
      if (typeof one.name !== 'string') return []
      const count = offered.get(one.name) ?? 0
      const error = typeof one.error === 'string' && one.error ? one.error : one.reachable === true && !count ? 'lists no models' : undefined
      return [{ name: one.name, reachable: one.reachable === true && count > 0, models: count, ...(error ? { error } : {}) }]
    })
    return {
      servers: reached,
      models: modelRows,
      checked: new Date().toISOString(),
      problems: problems.length,
      unread: !!servers.error,
      ...(listed.error && !reached.length && servers.servers.length ? { failure: listed.error } : {}),
    }
  }
}
