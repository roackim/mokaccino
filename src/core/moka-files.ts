/**
 * The files of mokaccino's own moka config that its forms edit
 * (FOUNDATIONAL_DECISIONS.md, moka's config): read into what the forms show,
 * written whole from it. A key a form does not show is kept as it was.
 */
import { createHash } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { parse, stringify } from 'smol-toml'
import { logged } from './log'
import { patchToml } from './toml-patch'
import {
  CONTEXT_KEYS,
  ROLE_DEFAULTS,
  ROLE_TOOLS,
  SANDBOX_NAME,
  SANDBOX_SHOWN,
  sandboxData,
  SANDBOX_TYPES,
  SERVER_TYPES,
  type ContextValues,
  type McpEntry,
  type RoleEntry,
  type SandboxEntry,
  type SandboxFile,
  type SandboxType,
  type ServerEntry,
  type ServerType,
  type ToolLevel,
} from '../shared'
import { writeAtomic } from './atomic'

export { type ServerEntry }

/** A server's name: what `moka list` and the model picker show. */
const NAME = /^[A-Za-z0-9._-]{1,64}$/
const CONTROL = /[\p{Cc}]/u
const SHOWN = new Set(['type', 'base_url', 'api_key', 'models', 'providers'])

/** The config files, under the folder: written only here. */
export const SERVERS_FILE = 'servers.toml'

/**
 * The servers of `servers.toml` (none when there is no file yet: moka does
 * not create it). `error`: the file is not valid TOML (the form then
 * starts from nothing, and saving replaces it, keeping a `.bak`).
 */
export async function readServers(folder: string): Promise<{ servers: ServerEntry[]; error?: string }> {
  let text: string
  try {
    text = await readFile(join(folder, SERVERS_FILE), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { servers: [] }
    return { servers: [], error: `servers.toml: ${firstLine(error)}` }
  }
  let data: Record<string, unknown>
  try {
    data = parse(text) as Record<string, unknown>
  } catch (error) {
    return { servers: [], error: `servers.toml: ${firstLine(error)}` }
  }
  const tables = isTable(data['servers']) ? data['servers'] : {}
  const servers: ServerEntry[] = []
  for (const [name, table] of Object.entries(tables)) {
    if (!isTable(table)) continue
    // A table named after its type needs none (moka's rule).
    const type = (typeof table['type'] === 'string' ? table['type'] : name) as ServerType
    const rest: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(table)) if (!SHOWN.has(key)) rest[key] = value
    servers.push({
      name,
      type,
      ...(typeof table['base_url'] === 'string' && { base_url: table['base_url'] }),
      ...(typeof table['api_key'] === 'string' && { api_key: table['api_key'] }),
      ...(strings(table['models']) && { models: table['models'] as string[] }),
      ...(strings(table['providers']) && { providers: table['providers'] as string[] }),
      rest,
    })
  }
  return { servers }
}

/** `servers.toml` written from the form: each server's type always said, its hidden keys after. */
export function serversToml(servers: ServerEntry[]): string {
  const tables: Record<string, Record<string, unknown>> = {}
  for (const server of servers) {
    const kind = SERVER_TYPES.find((known) => known.type === server.type)
    const fixed = kind && 'fixedUrl' in kind
    tables[server.name] = {
      type: server.type,
      ...(!fixed && server.base_url && { base_url: server.base_url }),
      ...(server.api_key && { api_key: server.api_key }),
      ...(server.type === 'openrouter' && server.models?.length && { models: server.models }),
      ...(server.type === 'openrouter' && server.providers?.length && { providers: server.providers }),
      ...server.rest,
    }
  }
  return (
    '## moka servers, written by mokaccino (Settings › moka › Servers).\n' +
    '## Your edits here are kept on the next save, but not your comments.\n\n' +
    stringify({ servers: tables }) +
    '\n'
  )
}

/**
 * Servers as the window sends them, checked: a name each, unique, a known
 * type, an address where one is needed, lists of text.
 */
export function checkServers(value: unknown): ServerEntry[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error('bad servers')
  const seen = new Set<string>()
  return value.map((item: unknown): ServerEntry => {
    if (!isTable(item)) throw new Error('bad server')
    const name = typeof item['name'] === 'string' ? item['name'].trim() : ''
    if (!NAME.test(name)) throw new Error(`a server's name is letters, digits, ".", "_" or "-": "${name}"`)
    if (seen.has(name)) throw new Error(`two servers are named "${name}"`)
    seen.add(name)
    const kind = SERVER_TYPES.find((known) => known.type === item['type'])
    if (!kind) throw new Error(`${name}: unknown type`)
    const text = (key: string): string | undefined => {
      const field = item[key]
      if (field === undefined || field === null || field === '') return undefined
      if (typeof field !== 'string' || field.length > 2000) throw new Error(`${name}: bad ${key}`)
      return field.trim() || undefined
    }
    const list = (key: string): string[] | undefined => {
      const field = item[key]
      if (field === undefined) return undefined
      if (!strings(field) || field.length > 500) throw new Error(`${name}: bad ${key}`)
      const kept = field.map((entry) => entry.trim()).filter(Boolean)
      return kept.length ? kept : undefined
    }
    const base_url = 'fixedUrl' in kind ? undefined : text('base_url')
    if (kind.type === 'openai-compatible' && !base_url) throw new Error(`${name}: an OpenAI-compatible server needs its address`)
    if (base_url && !/^https?:\/\/\S+$/.test(base_url)) throw new Error(`${name}: the address starts with http:// or https://`)
    const rest = isTable(item['rest']) ? item['rest'] : {}
    for (const key of Object.keys(rest)) if (SHOWN.has(key)) throw new Error(`${name}: bad rest`)
    const api_key = text('api_key')
    const models = list('models')
    const providers = list('providers')
    return {
      name,
      type: kind.type,
      ...(base_url && { base_url }),
      ...(api_key && { api_key }),
      ...(models && { models }),
      ...(providers && { providers }),
      rest,
    }
  })
}

/** Writes `text` to the config file `file` (relative), keeping the previous one as `<file>.bak`; atomic. */
export async function writeConfigFile(folder: string, file: string, text: string): Promise<void> {
  await writeAtomic(join(folder, file), text, { backup: true })
}

/** An error's first line: a parse error's place and reason, not the file's text it quotes after. */
const firstLine = (error: unknown): string => String((error as Error | undefined)?.message ?? error).split('\n')[0]!

/** `value` as JSON with every object's keys sorted: the same data, the same text. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : inner,
  )
}

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

// -- roles ------------------------------------------------------------------

const ROLES_DIR = 'roles'
const ROLE_SHOWN = new Set([
  'description', 'prompt', 'color', 'require_sandbox', 'preserve_thinking', 'tool_timeout', 'instruction_files', 'tools', 'mcps', 'bash',
])
const LEVELS: readonly ToolLevel[] = ['no', 'ask', 'yes']

/** A file moka lists nowhere (`_` or `.` first): mokaccino's sandbox setup role. Neither shown nor removed. */
function hidden(file: string): boolean {
  return file.startsWith('_') || file.startsWith('.')
}

/** The folder of a role's file, relative to moka's config folder: `roles`, or a project's `projects/<key>/roles`. */
function roleDir(role: Pick<RoleEntry, 'scope' | 'project'>): string {
  return role.scope === 'local' ? `${PROJECTS_DIR}/${role.project}/${ROLES_DIR}` : ROLES_DIR
}

/** The project folders of moka's config (`projects/<key>`), sorted. */
async function projectKeys(folder: string): Promise<string[]> {
  const entries = await readdir(join(folder, PROJECTS_DIR), { withFileTypes: true }).catch(() => [])
  return entries
    .filter((entry) => entry.isDirectory() && PROJECT_KEY.test(entry.name))
    .map((entry) => entry.name)
    .sort()
}

/**
 * Every role file (but hidden ones): the global ones, then each project's
 * own. A file that is not TOML is named in `errors` and left out.
 */
export async function readRoles(folder: string): Promise<{ roles: RoleEntry[]; errors: string[] }> {
  const places: Pick<RoleEntry, 'scope' | 'project'>[] = [{}, ...(await projectKeys(folder)).map((project) => ({ scope: 'local' as const, project }))]
  const roles: RoleEntry[] = []
  const errors: string[] = []
  for (const place of places) {
    const relative = roleDir(place)
    const names = await readdir(join(folder, relative))
      .then((files) => files.filter((file) => file.endsWith('.toml') && !hidden(file)).sort())
      .catch(() => [] as string[])
    for (const file of names) {
      const role = await readRole(folder, relative, file, errors)
      if (role) roles.push({ ...(place.scope && { scope: place.scope, project: place.project }), ...role })
    }
  }
  return { roles, errors }
}

async function readRole(folder: string, relative: string, file: string, errors: string[]): Promise<RoleEntry | undefined> {
  const name = file.slice(0, -'.toml'.length)
  let data: Record<string, unknown>
  try {
    data = parse(await readFile(join(folder, relative, file), 'utf8')) as Record<string, unknown>
  } catch (error) {
    errors.push(`${relative}/${file}: ${firstLine(error)}`)
    return undefined
  }
  const tools: Record<string, ToolLevel> = {}
  for (const tool of ROLE_TOOLS) tools[tool.name] = 'no'
  for (const [tool, level] of Object.entries(isTable(data['tools']) ? data['tools'] : {})) {
    if (LEVELS.includes(level as ToolLevel)) tools[tool] = level as ToolLevel
  }
  const mcps: Record<string, ToolLevel> = {}
  for (const [server, level] of Object.entries(isTable(data['mcps']) ? data['mcps'] : {})) {
    if (LEVELS.includes(level as ToolLevel)) mcps[server] = level as ToolLevel
  }
  const bash = isTable(data['bash']) && isTable(data['bash']['rules']) ? data['bash']['rules'] : {}
  const rest: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data)) if (!ROLE_SHOWN.has(key)) rest[key] = value
  // [bash] may hold more than rules: kept.
  if (isTable(data['bash'])) {
    const other = { ...data['bash'] }
    delete other['rules']
    if (Object.keys(other).length) rest['bash'] = other
  }
  return {
    name,
    description: typeof data['description'] === 'string' ? data['description'] : '',
    prompt: typeof data['prompt'] === 'string' ? data['prompt'] : '',
    color: typeof data['color'] === 'string' ? data['color'] : '',
    require_sandbox: data['require_sandbox'] === true,
    preserve_thinking: typeof data['preserve_thinking'] === 'boolean' ? data['preserve_thinking'] : ROLE_DEFAULTS.preserve_thinking,
    tool_timeout: typeof data['tool_timeout'] === 'number' ? data['tool_timeout'] : ROLE_DEFAULTS.tool_timeout,
    instruction_files: strings(data['instruction_files']) ? data['instruction_files'] : [...ROLE_DEFAULTS.instruction_files],
    tools,
    mcps,
    bash_ask: strings(bash['ask']) ? bash['ask'] : [],
    bash_deny: strings(bash['deny']) ? bash['deny'] : [],
    rest,
  }
}

/** A role file written from the form; technical settings only when they differ from moka's defaults. */
export function roleToml(role: RoleEntry): string {
  const rules = {
    ...(role.bash_ask.length && { ask: role.bash_ask }),
    ...(role.bash_deny.length && { deny: role.bash_deny }),
  }
  const restBash = isTable(role.rest['bash']) ? role.rest['bash'] : {}
  const rest = { ...role.rest }
  delete rest['bash']
  const data = {
    description: role.description,
    prompt: role.prompt,
    ...(role.color && { color: role.color }),
    ...(role.require_sandbox && { require_sandbox: true }),
    ...(role.preserve_thinking !== ROLE_DEFAULTS.preserve_thinking && { preserve_thinking: role.preserve_thinking }),
    ...(role.tool_timeout !== ROLE_DEFAULTS.tool_timeout && { tool_timeout: role.tool_timeout }),
    ...(role.instruction_files.join('\0') !== ROLE_DEFAULTS.instruction_files.join('\0') && { instruction_files: role.instruction_files }),
    ...rest,
    tools: role.tools,
    ...(Object.keys(role.mcps).length && { mcps: role.mcps }),
    ...((Object.keys(rules).length || Object.keys(restBash).length) && {
      bash: { ...restBash, ...(Object.keys(rules).length && { rules }) },
    }),
  }
  return `## moka role "${role.name}"${role.scope === 'local' ? ' (this project\'s own)' : ''}, written by mokaccino (Settings › moka › Roles).\n## Your edits here are kept on the next save, but not your comments.\n\n${stringify(data)}\n`
}

/** Roles as the window sends them, checked (moka's name rule, levels, numbers). */
export function checkRoles(value: unknown): RoleEntry[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error('bad roles')
  const seen = new Set<string>()
  return value.map((item: unknown): RoleEntry => {
    if (!isTable(item)) throw new Error('bad role')
    const name = typeof item['name'] === 'string' ? item['name'].trim() : ''
    if (!NAME.test(name)) throw new Error(`a role's name is letters, digits, ".", "_" or "-": "${name}"`)
    if (hidden(name)) throw new Error(`a role's name cannot start with "." or "_" (moka hides those): "${name}"`)
    const local = item['scope'] === 'local'
    const project = item['project']
    if (local && (typeof project !== 'string' || !PROJECT_KEY.test(project))) throw new Error(`${name}: bad project`)
    // One name a place: a project's role may share a global one's name (it wins there).
    const place = local ? `${project as string}/${name}` : name
    if (seen.has(place)) throw new Error(`two roles are named "${name}"${local ? ' in one project' : ''}`)
    seen.add(place)
    const text = (key: string, most: number): string => {
      const field = item[key] ?? ''
      if (typeof field !== 'string' || field.length > most) throw new Error(`${name}: bad ${key}`)
      return field
    }
    const levels = (key: string): Record<string, ToolLevel> => {
      const field = item[key]
      if (!isTable(field)) throw new Error(`${name}: bad ${key}`)
      for (const level of Object.values(field)) if (!LEVELS.includes(level as ToolLevel)) throw new Error(`${name}: bad ${key}`)
      return field as Record<string, ToolLevel>
    }
    const lines = (key: string): string[] => {
      const field = item[key] ?? []
      if (!strings(field) || field.length > 200) throw new Error(`${name}: bad ${key}`)
      return field.map((line) => line.trim()).filter(Boolean)
    }
    const timeout = item['tool_timeout']
    if (typeof timeout !== 'number' || !Number.isFinite(timeout)) throw new Error(`${name}: the timeout is a number of seconds`)
    const color = text('color', 40).trim()
    if (color && !/^(#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?|[A-Z_]+)$/.test(color)) throw new Error(`${name}: a color is #rrggbb or a palette name`)
    const rest = isTable(item['rest']) ? item['rest'] : {}
    for (const key of ROLE_SHOWN) {
      if (!(key in rest)) continue
      if (key === 'bash' && isTable(rest['bash']) && !('rules' in rest['bash'])) continue
      throw new Error(`${name}: ${key} is edited by the form, not kept in rest`)
    }
    return {
      name,
      ...(local && { scope: 'local' as const, project: project as string }),
      description: text('description', 500).trim(),
      prompt: text('prompt', 100_000),
      color,
      require_sandbox: item['require_sandbox'] === true,
      preserve_thinking: item['preserve_thinking'] !== false,
      tool_timeout: timeout,
      instruction_files: lines('instruction_files'),
      tools: levels('tools'),
      mcps: levels('mcps'),
      bash_ask: lines('bash_ask'),
      bash_deny: lines('bash_deny'),
      rest,
    }
  })
}

/**
 * Writes the roles: each one's file (kept as `.bak` first), and removes the
 * files of the roles no longer listed (kept as `<name>.toml.removed`).
 */
export async function writeRoles(folder: string, roles: RoleEntry[]): Promise<void> {
  const before = await readRoles(folder)
  const projects = new Set(await projectKeys(folder))
  for (const role of roles) {
    if (role.scope === 'local' && !projects.has(role.project!)) throw new Error(`${role.name}: no such project in moka's config`)
  }
  const fileOf = (role: RoleEntry) => `${roleDir(role)}/${role.name}.toml`
  const kept = new Set(roles.map(fileOf))
  const removed = new Set(before.roles.filter((role) => !kept.has(fileOf(role))).map(fileOf))
  for (const role of roles) await writeConfigFile(folder, fileOf(role), roleToml(role))
  for (const relative of [ROLES_DIR, ...[...projects].map((project) => roleDir({ scope: 'local', project }))]) {
    const files = await readdir(join(folder, relative)).catch(() => [] as string[])
    for (const file of files) {
      if (!file.endsWith('.toml') || !removed.has(`${relative}/${file}`) || hidden(file)) continue
      const path = join(folder, relative, file)
      await rename(path, `${path}.removed`)
    }
  }
}

// -- context ----------------------------------------------------------------

export const CONTEXT_FILE = 'context.toml'

/** The shown `context.toml` values (moka's default where unset), and the other keys. */
export async function readContext(folder: string): Promise<{ values: ContextValues; rest: Record<string, unknown>; error?: string }> {
  const values = { ...CONTEXT_KEYS } as ContextValues
  let data: Record<string, unknown> = {}
  try {
    data = parse(await readFile(join(folder, CONTEXT_FILE), 'utf8')) as Record<string, unknown>
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      return { values, rest: {}, error: `context.toml: ${firstLine(error)}` }
    }
  }
  const rest: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data)) {
    if (key in CONTEXT_KEYS && typeof value === typeof CONTEXT_KEYS[key as keyof ContextValues]) {
      ;(values as Record<string, unknown>)[key] = value
    } else rest[key] = value
  }
  return { values, rest }
}

/** `context.toml`: the values that differ from moka's defaults, then the other keys (moka adds its help lines). */
export function contextToml(values: ContextValues, rest: Record<string, unknown>): string {
  const set: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(values)) {
    if (value !== CONTEXT_KEYS[key as keyof ContextValues]) set[key] = value
  }
  const kept = Object.fromEntries(Object.entries(rest).filter(([key]) => !(key in CONTEXT_KEYS)))
  return (
    '## moka context settings, written by mokaccino (Settings › moka › Context).\n' +
    "## Only what differs from moka's defaults is set.\n\n" +
    stringify({ ...kept, ...set }) +
    '\n'
  )
}

/** Context values as the window sends them, checked against their kind and range. */
export function checkContext(value: unknown): ContextValues {
  if (!isTable(value)) throw new Error('bad context')
  const values = { ...CONTEXT_KEYS } as ContextValues
  for (const [key, setting] of Object.entries(value)) {
    if (!(key in CONTEXT_KEYS)) throw new Error(`unknown context setting ${key}`)
    const wanted = CONTEXT_KEYS[key as keyof ContextValues]
    if (typeof setting !== typeof wanted) throw new Error(`bad ${key}`)
    if (typeof setting === 'number') {
      if (!Number.isFinite(setting) || setting < 0) throw new Error(`${key} is a number, 0 or more`)
      const tokens = key.endsWith('_tokens')
      if (key.startsWith('compact_') && !tokens && setting > 1) throw new Error(`${key} is a share of the context window, 0 to 1`)
      if ((key === 'max_files' || key === 'max_depth' || tokens) && !Number.isInteger(setting)) throw new Error(`${key} is a whole number`)
    }
    ;(values as Record<string, unknown>)[key] = setting
  }
  return values
}

// -- MCP --------------------------------------------------------------------

export const MCP_FILE = 'mcp.toml'
const MCP_SHOWN = new Set(['type', 'command', 'args', 'env', 'url', 'headers', 'tool_timeout'])

export async function readMcp(folder: string): Promise<{ servers: McpEntry[]; error?: string }> {
  let data: Record<string, unknown>
  try {
    data = parse(await readFile(join(folder, MCP_FILE), 'utf8')) as Record<string, unknown>
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { servers: [] }
    return { servers: [], error: `mcp.toml: ${firstLine(error)}` }
  }
  const servers: McpEntry[] = []
  for (const [name, table] of Object.entries(isTable(data['servers']) ? data['servers'] : {})) {
    if (!isTable(table)) continue
    const type = table['type'] === 'http' || (table['type'] === undefined && name === 'http') ? 'http' : 'stdio'
    const rest: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(table)) if (!MCP_SHOWN.has(key)) rest[key] = value
    servers.push({
      name,
      type,
      ...(typeof table['command'] === 'string' && { command: table['command'] }),
      ...(strings(table['args']) && { args: table['args'] }),
      ...(isStringTable(table['env']) && { env: table['env'] }),
      ...(typeof table['url'] === 'string' && { url: table['url'] }),
      ...(isStringTable(table['headers']) && { headers: table['headers'] }),
      ...(typeof table['tool_timeout'] === 'number' && { tool_timeout: table['tool_timeout'] }),
      rest,
    })
  }
  return { servers }
}

export function mcpToml(servers: McpEntry[]): string {
  const tables: Record<string, Record<string, unknown>> = {}
  for (const server of servers) {
    const stdio = server.type === 'stdio'
    tables[server.name] = {
      type: server.type,
      ...(stdio && server.command && { command: server.command }),
      ...(stdio && server.args?.length && { args: server.args }),
      ...(stdio && server.env && Object.keys(server.env).length && { env: server.env }),
      ...(!stdio && server.url && { url: server.url }),
      ...(!stdio && server.headers && Object.keys(server.headers).length && { headers: server.headers }),
      ...(server.tool_timeout !== undefined && { tool_timeout: server.tool_timeout }),
      ...server.rest,
    }
  }
  return (
    '## moka MCP servers, written by mokaccino (Settings › moka › MCP).\n' +
    "## A role sees a server's tools only when the role allows it.\n\n" +
    stringify({ servers: tables }) +
    '\n'
  )
}

export function checkMcp(value: unknown): McpEntry[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error('bad MCP servers')
  const seen = new Set<string>()
  return value.map((item: unknown): McpEntry => {
    if (!isTable(item)) throw new Error('bad MCP server')
    const name = typeof item['name'] === 'string' ? item['name'].trim() : ''
    if (!NAME.test(name)) throw new Error(`an MCP server's name is letters, digits, ".", "_" or "-": "${name}"`)
    if (seen.has(name)) throw new Error(`two MCP servers are named "${name}"`)
    seen.add(name)
    if (item['type'] !== 'stdio' && item['type'] !== 'http') throw new Error(`${name}: unknown type`)
    const type = item['type']
    const text = (key: string): string | undefined => {
      const field = item[key]
      if (field === undefined || field === '') return undefined
      if (typeof field !== 'string' || field.length > 4000) throw new Error(`${name}: bad ${key}`)
      return field.trim() || undefined
    }
    const pairs = (key: string): Record<string, string> | undefined => {
      const field = item[key]
      if (field === undefined) return undefined
      if (!isStringTable(field)) throw new Error(`${name}: bad ${key}`)
      return Object.keys(field).length ? field : undefined
    }
    const command = text('command')
    const url = text('url')
    if (type === 'stdio' && !command) throw new Error(`${name}: a local server needs its command`)
    if (type === 'http' && !(url && /^https?:\/\/\S+$/.test(url))) throw new Error(`${name}: a remote server needs its address (http:// or https://)`)
    const args = item['args']
    if (args !== undefined && !strings(args)) throw new Error(`${name}: bad args`)
    const timeout = item['tool_timeout']
    if (timeout !== undefined && (typeof timeout !== 'number' || !Number.isFinite(timeout) || !(timeout > 0)))
      throw new Error(`${name}: the timeout is a number of seconds`)
    const env = pairs('env')
    const headers = pairs('headers')
    const kept = (args ?? []).map((arg) => arg.trim()).filter(Boolean)
    const rest = isTable(item['rest']) ? item['rest'] : {}
    for (const key of MCP_SHOWN) if (key in rest) throw new Error(`${name}: ${key} is edited by the form, not kept in rest`)
    return {
      name,
      type,
      ...(command && { command }),
      ...(kept.length && { args: kept }),
      ...(env && { env }),
      ...(url && { url }),
      ...(headers && { headers }),
      ...(timeout !== undefined && { tool_timeout: timeout }),
      rest,
    }
  })
}

function isStringTable(value: unknown): value is Record<string, string> {
  return isTable(value) && Object.values(value).every((entry) => typeof entry === 'string')
}

// -- sandboxes --------------------------------------------------------------

const SANDBOXES_DIR = 'sandboxes'
const PROJECTS_DIR = 'projects'
/** A build file the form may write: a plain name next to the sandbox file. */
const BUILD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
/** A project's folder in moka's config (`<name>_<hash>`): one path part. */
const PROJECT_KEY = /^[^/\\.][^/\\]{0,255}$/

/** The folder of a scope's sandbox files, relative to moka's config folder. */
function sandboxDir(scope: 'global' | 'local', project?: string): string {
  return scope === 'global' ? SANDBOXES_DIR : `${PROJECTS_DIR}/${project}/${SANDBOXES_DIR}`
}

/** The sandbox files of a folder (not hidden ones), with their text. */
async function sandboxTexts(folder: string, relative: string): Promise<{ name: string; file: string; text: string }[]> {
  let names: string[]
  try {
    names = (await readdir(join(folder, relative))).filter((file) => file.endsWith('.toml') && !hidden(file)).sort()
  } catch {
    return []
  }
  const found = []
  for (const file of names) {
    const text = await readFile(join(folder, relative, file), 'utf8').catch(() => undefined)
    if (text !== undefined) found.push({ name: file.slice(0, -'.toml'.length), file: `${relative}/${file}`, text })
  }
  return found
}

/**
 * Every sandbox of moka's config: the global ones, and each project's own
 * (`projects/<key>/sandboxes/`). `files`: each as it is on disk, by name.
 * A file that is not TOML, or of no known type, is named in `errors` and
 * left out (saving never removes it).
 */
export async function readSandboxes(
  folder: string,
): Promise<{ sandboxes: SandboxEntry[]; files: Record<string, SandboxFile>; errors: string[] }> {
  const sandboxes: SandboxEntry[] = []
  const files: Record<string, SandboxFile> = {}
  const errors: string[] = []
  const places: { scope: 'global' | 'local'; project?: string; projectPath?: string }[] = [{ scope: 'global' }]
  for (const key of await projectKeys(folder)) {
    const projectPath = await projectPathOf(folder, key)
    places.push({ scope: 'local', project: key, ...(projectPath && { projectPath }) })
  }
  for (const place of places) {
    const relative = sandboxDir(place.scope, place.project)
    for (const { name, file, text } of await sandboxTexts(folder, relative)) {
      let data: Record<string, unknown>
      try {
        data = parse(text) as Record<string, unknown>
      } catch (error) {
        errors.push(`${file}: ${firstLine(error)}`)
        continue
      }
      const type = data['type']
      if (!SANDBOX_TYPES.includes(type as SandboxType)) {
        errors.push(`${file}: type is ${SANDBOX_TYPES.join(', ')}`)
        continue
      }
      const rest: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(data)) if (!SANDBOX_SHOWN.has(key)) rest[key] = value
      const dockerfile = typeof data['dockerfile'] === 'string' ? data['dockerfile'] : ''
      const container = type === 'podman' || type === 'docker'
      const nextTo = container && BUILD_NAME.test(dockerfile)
      const build = nextTo ? await readFile(join(folder, relative, dockerfile), 'utf8').catch(() => undefined) : undefined
      sandboxes.push({
        name,
        scope: place.scope,
        ...(place.project && { project: place.project }),
        type: type as SandboxType,
        description: typeof data['description'] === 'string' ? data['description'] : '',
        network: data['network'] === true,
        image: typeof data['image'] === 'string' ? data['image'] : '',
        dockerfile,
        run_args: strings(data['run_args']) ? data['run_args'] : [],
        ...(strings(data['base_args']) && { base_args: data['base_args'] }),
        instructions: typeof data['instructions'] === 'string' ? data['instructions'] : '',
        rest,
        ...(build !== undefined && { build }),
      })
      const buildFile = !container || !dockerfile ? undefined : dockerfile.startsWith('/') ? dockerfile : `${relative}/${dockerfile}`
      const modified = await stat(join(folder, file)).then((info) => info.mtimeMs, () => undefined)
      const buildModified = buildFile ? await stat(buildFile.startsWith('/') ? buildFile : join(folder, buildFile)).then((info) => info.mtimeMs, () => undefined) : undefined
      files[file] = {
        file,
        text,
        ...(place.projectPath && { projectPath: place.projectPath }),
        ...(buildFile && { buildFile }),
        ...(modified !== undefined && { modified }),
        ...(buildModified !== undefined && { buildModified }),
      }
    }
  }
  return { sandboxes, files, errors }
}

/** A sandbox file written from the form. */
function sandboxToml(sandbox: SandboxEntry): string {
  return (
    `## moka sandbox "${sandbox.name}", written by mokaccino (its tab: the Sandboxes panel).\n` +
    '## Your edits and comments here are kept when its tab saves a change.\n\n' +
    stringify(sandboxData(sandbox)) +
    '\n'
  )
}

/** Sandboxes as the window sends them, checked (moka's name rule, unique across scopes, known keys). */
export function checkSandboxes(value: unknown): SandboxEntry[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error('bad sandboxes')
  const seen = new Set<string>()
  return value.map((item: unknown): SandboxEntry => {
    if (!isTable(item)) throw new Error('bad sandbox')
    const name = typeof item['name'] === 'string' ? item['name'].trim() : ''
    if (CONTROL.test(name) || name.startsWith('-') || !SANDBOX_NAME.test(name)) {
      throw new Error(`a sandbox's name is letters, digits, "_" or "-", starting with a letter or digit: "${name}"`)
    }
    const scope = item['scope'] === 'local' ? 'local' : item['scope'] === 'global' ? 'global' : undefined
    if (!scope) throw new Error(`${name}: bad scope`)
    const project = item['project']
    if (scope === 'local' && (typeof project !== 'string' || !PROJECT_KEY.test(project))) throw new Error(`${name}: bad project`)
    // One name a place: a project's sandbox may share a global one's name (it wins there).
    const place = scope === 'local' ? `${project as string}/${name}` : name
    if (seen.has(place)) throw new Error(`two sandboxes are named "${name}"${scope === 'local' ? ' in one project' : ''}`)
    seen.add(place)
    const type = item['type']
    if (!SANDBOX_TYPES.includes(type as SandboxType)) throw new Error(`${name}: the type is ${SANDBOX_TYPES.join(', ')}`)
    const text = (key: string, most: number): string => {
      const field = item[key] ?? ''
      if (typeof field !== 'string' || field.length > most) throw new Error(`${name}: bad ${key}`)
      return field
    }
    const image = text('image', 300).trim()
    if (CONTROL.test(image) || image.startsWith('-')) throw new Error(`${name}: bad image`)
    if (/\s/.test(image)) throw new Error(`${name}: an image name has no spaces`)
    const dockerfile = text('dockerfile', 500).trim()
    if (CONTROL.test(dockerfile)) throw new Error(`${name}: bad dockerfile`)
    const args = item['run_args'] ?? []
    if (!strings(args) || args.length > 500 || args.some((arg) => arg.length > 4000)) throw new Error(`${name}: bad run_args`)
    const base = item['base_args']
    if (base !== undefined && (!strings(base) || base.length > 1000 || base.some((arg) => arg.length > 4000))) throw new Error(`${name}: bad base_args`)
    if (typeof item['network'] !== 'boolean') throw new Error(`${name}: bad network`)
    const build = item['build']
    if (build !== undefined && (typeof build !== 'string' || build.length > 200_000)) throw new Error(`${name}: bad build file`)
    const rest = isTable(item['rest']) ? item['rest'] : {}
    for (const key of Object.keys(rest)) if (SANDBOX_SHOWN.has(key)) throw new Error(`${name}: bad rest`)
    return {
      name,
      scope,
      ...(scope === 'local' && { project: project as string }),
      type: type as SandboxType,
      description: text('description', 500).trim(),
      network: item['network'],
      image,
      dockerfile,
      // One argument per line: blank lines go, spaces inside an argument stay.
      run_args: args.filter((arg) => arg.trim()),
      ...(base !== undefined && { base_args: base }),
      instructions: text('instructions', 20_000).trim(),
      rest,
      ...(typeof build === 'string' && { build }),
    }
  })
}

/**
 * Writes the sandboxes: each file whose keys changed (kept as `.bak` first;
 * an unchanged one is left alone, comments and all), each build file next
 * to its sandbox whose text changed, and removes the files of the sandboxes
 * no longer listed (kept as `<name>.toml.removed`). A file the form cannot
 * read is never touched.
 */
export async function writeSandboxes(folder: string, sandboxes: SandboxEntry[]): Promise<string[]> {
  const projects = new Set(await projectKeys(folder))
  for (const sandbox of sandboxes) {
    if (sandbox.scope === 'local' && !projects.has(sandbox.project!)) throw new Error(`${sandbox.name}: no such project in moka's config`)
  }
  const { sandboxes: before, files } = await readSandboxes(folder)
  /** The sandboxes written or removed: their sessions need a restart. */
  const changed = new Set<string>()
  for (const sandbox of sandboxes) {
    const relative = sandboxDir(sandbox.scope, sandbox.project)
    const file = `${relative}/${sandbox.name}.toml`
    const old = before.find((one) => `${sandboxDir(one.scope, one.project)}/${one.name}.toml` === file)
    if (!old || canonical(sandboxData(old)) !== canonical(sandboxData(sandbox))) {
      // A file there: its keys changed in place, its comments kept; else (or when that cannot be done) written anew.
      const there = old && files[file]?.text
      await writeConfigFile(folder, file, (there && patchToml(there, sandboxData(sandbox))) || sandboxToml(sandbox))
      changed.add(sandbox.name)
    }
    const container = sandbox.type !== 'bubblewrap'
    if (container && sandbox.build !== undefined && BUILD_NAME.test(sandbox.dockerfile)) {
      const path = `${relative}/${sandbox.dockerfile}`
      const current = await readFile(join(folder, path), 'utf8').catch(() => undefined)
      if (current !== sandbox.build) {
        await writeConfigFile(folder, path, sandbox.build)
        changed.add(sandbox.name)
      }
    }
  }
  // Gone from the list (removed or renamed): its file is set aside.
  for (const old of before) {
    const file = files[`${sandboxDir(old.scope, old.project)}/${old.name}.toml`]!.file
    if (sandboxes.some((one) => `${sandboxDir(one.scope, one.project)}/${one.name}.toml` === file)) continue
    await rename(join(folder, file), join(folder, `${file}.removed`)).catch(logged('set a file aside'))
    changed.add(old.name)
  }
  return [...changed]
}

/** The project a folder of moka's config is, as moka recorded it (`project.toml`'s `path`). */
async function projectPathOf(folder: string, key: string): Promise<string | undefined> {
  try {
    const meta = parse(await readFile(join(folder, PROJECTS_DIR, key, 'project.toml'), 'utf8'))
    return typeof meta['path'] === 'string' ? meta['path'] : undefined
  } catch {
    return undefined // no project.toml (yet), or a broken one: moka says so
  }
}

/**
 * A project's folder name in moka's config, as moka makes it
 * (`projects.project_key`): the folder's name, `_`, then the first 4 hex
 * digits of the SHA-256 of its resolved path (`resolved`: links followed).
 */
export function mokaProjectKey(resolved: string): string {
  const name = resolved.replace(/\/+$/, '').split('/').pop() || resolved
  return `${name}_${createHash('sha256').update(resolved, 'utf8').digest('hex').slice(0, 4)}`
}

/**
 * The project's folder in moka's config, made when missing (its
 * `project.toml` holding its path, as moka writes it), for a copy of a
 * role or a sandbox to go in. Its key.
 */
export async function ensureMokaProject(folder: string, resolved: string): Promise<string> {
  const key = mokaProjectKey(resolved)
  const meta = join(folder, PROJECTS_DIR, key, 'project.toml')
  await mkdir(dirname(meta), { recursive: true })
  const there = await readFile(meta, 'utf8').catch(() => undefined)
  if (there === undefined) await writeFile(meta, stringify({ path: resolved }) + '\n')
  return key
}

/** How long the config folder must be still before a change is told (ms): one save writes several files. */
const SETTLE = 300

/**
 * Calls `changed` when moka's config folder changes (a file written,
 * added, renamed or removed, anywhere in it: a role, a sandbox, a
 * project's own), once things settle. What moka writes for itself
 * (`state.toml`, its caches) is left out. Watching nothing (no folder, no
 * watcher) is no error. Returns the way to stop.
 */
export function watchConfig(folder: string, changed: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let watcher: FSWatcher | undefined
  try {
    watcher = watch(folder, { recursive: true }, (_, name) => {
      if (name && /(^|\/)state\.toml$|\.tmp$/.test(name)) return
      clearTimeout(timer)
      timer = setTimeout(changed, SETTLE)
    })
    watcher.on('error', () => watcher?.close())
  } catch {
    // no folder yet, or no way to watch it
  }
  return () => {
    clearTimeout(timer)
    watcher?.close()
  }
}
