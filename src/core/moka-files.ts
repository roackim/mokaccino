/**
 * The files of mokaccino's own moka config that its forms edit
 * (FOUNDATIONAL_DECISIONS.md, moka's config): read into what the forms show,
 * written whole from it. A key a form does not show is kept as it was.
 */
import { copyFile, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { parse, stringify } from 'smol-toml'
import {
  CONTEXT_KEYS,
  ROLE_DEFAULTS,
  ROLE_TOOLS,
  SERVER_TYPES,
  type ContextValues,
  type McpEntry,
  type RoleEntry,
  type ServerEntry,
  type ServerType,
  type ToolLevel,
} from './events'

export { SERVER_TYPES, type ServerEntry, type ServerType }

/** A server's name: what `moka list` and the model picker show. */
const NAME = /^[A-Za-z0-9._-]{1,64}$/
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
  } catch {
    return { servers: [] }
  }
  let data: Record<string, unknown>
  try {
    data = parse(text) as Record<string, unknown>
  } catch (error) {
    return { servers: [], error: `servers.toml: ${(error as Error).message.split('\n')[0]}` }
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
  const path = join(folder, file)
  await mkdir(dirname(path), { recursive: true })
  await copyFile(path, `${path}.bak`).catch(() => undefined)
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, text, 'utf8')
  await rename(temporary, path)
}

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

// -- roles ------------------------------------------------------------------

export const ROLES_DIR = 'roles'
const ROLE_SHOWN = new Set([
  'description', 'prompt', 'color', 'require_sandbox', 'preserve_thinking', 'tool_timeout', 'tools', 'mcps', 'bash',
])
const LEVELS: readonly ToolLevel[] = ['no', 'ask', 'yes']

/** A file moka lists nowhere (`_` or `.` first): mokaccino's sandbox setup role. Neither shown nor removed. */
function hidden(file: string): boolean {
  return file.startsWith('_') || file.startsWith('.')
}

/** Every role file of the folder (but hidden ones); a file that is not TOML is named in `errors` and left out. */
export async function readRoles(folder: string): Promise<{ roles: RoleEntry[]; errors: string[] }> {
  let names: string[]
  try {
    names = (await readdir(join(folder, ROLES_DIR))).filter((file) => file.endsWith('.toml') && !hidden(file)).sort()
  } catch {
    return { roles: [], errors: [] }
  }
  const roles: RoleEntry[] = []
  const errors: string[] = []
  for (const file of names) {
    const name = file.slice(0, -'.toml'.length)
    let data: Record<string, unknown>
    try {
      data = parse(await readFile(join(folder, ROLES_DIR, file), 'utf8')) as Record<string, unknown>
    } catch (error) {
      errors.push(`roles/${file}: ${(error as Error).message.split('\n')[0]}`)
      continue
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
    roles.push({
      name,
      description: typeof data['description'] === 'string' ? data['description'] : '',
      prompt: typeof data['prompt'] === 'string' ? data['prompt'] : '',
      color: typeof data['color'] === 'string' ? data['color'] : '',
      require_sandbox: data['require_sandbox'] === true,
      preserve_thinking: typeof data['preserve_thinking'] === 'boolean' ? data['preserve_thinking'] : ROLE_DEFAULTS.preserve_thinking,
      tool_timeout: typeof data['tool_timeout'] === 'number' ? data['tool_timeout'] : ROLE_DEFAULTS.tool_timeout,
      tools,
      mcps,
      bash_ask: strings(bash['ask']) ? bash['ask'] : [],
      bash_deny: strings(bash['deny']) ? bash['deny'] : [],
      rest,
    })
  }
  return { roles, errors }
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
    ...rest,
    tools: role.tools,
    ...(Object.keys(role.mcps).length && { mcps: role.mcps }),
    ...((Object.keys(rules).length || Object.keys(restBash).length) && {
      bash: { ...restBash, ...(Object.keys(rules).length && { rules }) },
    }),
  }
  return `## moka role "${role.name}", written by mokaccino (Settings › moka › Roles).\n## Your edits here are kept on the next save, but not your comments.\n\n${stringify(data)}\n`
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
    if (seen.has(name)) throw new Error(`two roles are named "${name}"`)
    seen.add(name)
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
    return {
      name,
      description: text('description', 500).trim(),
      prompt: text('prompt', 100_000),
      color,
      require_sandbox: item['require_sandbox'] === true,
      preserve_thinking: item['preserve_thinking'] !== false,
      tool_timeout: timeout,
      tools: levels('tools'),
      mcps: levels('mcps'),
      bash_ask: lines('bash_ask'),
      bash_deny: lines('bash_deny'),
      rest: isTable(item['rest']) ? item['rest'] : {},
    }
  })
}

/**
 * Writes the roles: each one's file (kept as `.bak` first), and removes the
 * files of the roles no longer listed (kept as `<name>.toml.removed`).
 */
export async function writeRoles(folder: string, roles: RoleEntry[]): Promise<void> {
  const kept = new Set(roles.map((role) => `${role.name}.toml`))
  for (const role of roles) await writeConfigFile(folder, `${ROLES_DIR}/${role.name}.toml`, roleToml(role))
  let files: string[] = []
  try {
    files = await readdir(join(folder, ROLES_DIR))
  } catch {
    // none
  }
  for (const file of files) {
    if (!file.endsWith('.toml') || kept.has(file) || hidden(file)) continue
    const path = join(folder, ROLES_DIR, file)
    await rename(path, `${path}.removed`)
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
      return { values, rest: {}, error: `context.toml: ${(error as Error).message.split('\n')[0]}` }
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
  return (
    '## moka context settings, written by mokaccino (Settings › moka › Context).\n' +
    "## Only what differs from moka's defaults is set.\n\n" +
    stringify({ ...set, ...rest }) +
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
      if (key.startsWith('compact_') && setting > 1) throw new Error(`${key} is a share of the context window, 0 to 1`)
      if ((key === 'max_files' || key === 'max_depth') && !Number.isInteger(setting)) throw new Error(`${key} is a whole number`)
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
    return { servers: [], error: `mcp.toml: ${(error as Error).message.split('\n')[0]}` }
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
    if (timeout !== undefined && (typeof timeout !== 'number' || !(timeout > 0))) throw new Error(`${name}: the timeout is a number of seconds`)
    const env = pairs('env')
    const headers = pairs('headers')
    const kept = (args ?? []).map((arg) => arg.trim()).filter(Boolean)
    return {
      name,
      type,
      ...(command && { command }),
      ...(kept.length && { args: kept }),
      ...(env && { env }),
      ...(url && { url }),
      ...(headers && { headers }),
      ...(timeout !== undefined && { tool_timeout: timeout }),
      rest: isTable(item['rest']) ? item['rest'] : {},
    }
  })
}

function isStringTable(value: unknown): value is Record<string, string> {
  return isTable(value) && Object.values(value).every((entry) => typeof entry === 'string')
}

