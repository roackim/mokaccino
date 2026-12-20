/** moka's config, as the settings' forms edit it: sandboxes, servers, roles, context, MCP. */

/** moka's sandbox backends (`projects.SANDBOX_TYPES`). */
export const SANDBOX_TYPES = ['bubblewrap', 'podman', 'docker'] as const
export type SandboxType = (typeof SANDBOX_TYPES)[number]

/** A sandbox's name, as moka takes it (`projects.validate_name`). */
export const SANDBOX_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

/** One sandbox file, as its tab shows and edits it. */
export interface SandboxEntry {
  name: string
  /** `global`: `sandboxes/`, any project; `local`: one project's own (`projects/<key>/sandboxes/`). */
  scope: 'global' | 'local'
  /** A local sandbox's project folder in moka's config (`projects/<key>`). */
  project?: string
  type: SandboxType
  description: string
  network: boolean
  /** podman and docker: the image run (and built). */
  image: string
  /** podman and docker: what the image is built from, relative to the sandbox file. */
  dockerfile: string
  /** Runtime flags, one argument each, appended last. */
  run_args: string[]
  /**
   * In place of moka's own flags (`sandbox-access.ts`: the folders the
   * tools see, their environment, the rest); none: moka's own.
   */
  base_args?: string[]
  /** Told to the model while the sandbox is on. */
  instructions: string
  /** The keys the form does not show, kept as they are. */
  rest: Record<string, unknown>
  /**
   * The build file's text, when `dockerfile` is a file next to the sandbox
   * file (the form edits it); undefined: no such file (yet).
   */
  build?: string
}

/** A sandbox file as it is on disk, beside what the form edits. */
export interface SandboxFile {
  /** Relative to moka's config folder. */
  file: string
  /** The whole text, comments included. */
  text: string
  /** A local sandbox's project, as moka recorded it (`project.toml`'s `path`). Keyed by `file`. */
  projectPath?: string
  /** The build file, relative to moka's config folder (or absolute, outside it). */
  buildFile?: string
  /** When the file, and its build file, were last changed (ms since the epoch). */
  modified?: number
  buildModified?: number
}

/** A sandbox's image on one machine, as moka lists it (`moka list sandboxes --json`). */
export interface SandboxImage {
  /** Built (or pulled): the runtime has it. */
  present: boolean
  /** In bytes (layers shared with other images included). */
  size?: number
  /** When it was built (ms since the epoch). */
  created?: number
  /** Its build file changed since it was built: a build applies it. */
  stale?: boolean
}

/** What one machine (this one, or a remote host) says about the sandboxes. */
export interface SandboxMachine {
  /** The backends installed there. */
  backends: Record<SandboxType, boolean>
  /** Each sandbox's image, by name; null: none to build (bubblewrap). */
  images: Record<string, SandboxImage | null>
  /** Where moka's config is there. */
  folder?: string
  /** It could not be asked. */
  error?: string
}

/** An image a sandbox's rebuild left behind (`moka sandbox prune --json`). */
export interface OldImage {
  id: string
  sandbox: string
  runtime: string
  /** In bytes; shared layers counted in each. */
  size?: number
  /** ms since the epoch. */
  created?: number
}

/** moka's server types (its `providers.REGISTRY`), as the form offers them. */
export const SERVER_TYPES = [
  { type: 'deepseek', label: 'DeepSeek', fixedUrl: 'https://api.deepseek.com' },
  { type: 'mistral', label: 'Mistral', fixedUrl: 'https://api.mistral.ai/v1' },
  { type: 'openrouter', label: 'OpenRouter', fixedUrl: 'https://openrouter.ai/api/v1' },
  { type: 'llamacpp', label: 'llama.cpp', defaultUrl: 'http://localhost:8080/v1' },
  { type: 'openai-compatible', label: 'OpenAI-compatible' },
] as const satisfies readonly { type: string; label: string; fixedUrl?: string; defaultUrl?: string }[]

export type ServerType = (typeof SERVER_TYPES)[number]['type']

/** One `[servers.<name>]` table, as the form edits it. */
export interface ServerEntry {
  name: string
  type: ServerType
  /** The server's address; none for a type with a fixed one. */
  base_url?: string
  /** `$NAME` (an environment variable) or the key itself. */
  api_key?: string
  /** OpenRouter: the models offered, and the providers tried, in order (only these). */
  models?: string[]
  providers?: string[]
  /** The keys the form does not show (timeout, retries, providers_by_model…), kept as they are. */
  rest: Record<string, unknown>
}

/** A problem `moka check` found: `file` relative to the config folder, null when none is to blame. */
export interface ConfigProblem {
  file: string | null
  /** The table it is about (`servers.<name>`, as its message starts `[servers.<name>]`); null or none: none. */
  section?: string | null
  message: string
}

/** Whether `problem` is about the `[servers.<name>]` table (or a table inside it). */
export const aboutServer = (problem: ConfigProblem, name: string): boolean =>
  problem.section === `servers.${name}` || !!problem.section?.startsWith(`servers.${name}.`)

/** A problem's message without its section, which the form shows by its place. */
export const withoutSection = (problem: ConfigProblem): string =>
  problem.section && problem.message.startsWith(`[${problem.section}]`)
    ? problem.message.slice(problem.section.length + 2).replace(/^\.?\s*/, '')
    : problem.message

/** A tool's setting in a role: hidden from the model, confirmed first, or run at once. */
export type ToolLevel = 'no' | 'ask' | 'yes'

/** moka's built-in tools (`registered_tool_names`), in its order. */
export const ROLE_TOOLS = [
  { name: 'read', label: 'Read files' },
  { name: 'write', label: 'Write files' },
  { name: 'edit', label: 'Edit files' },
  { name: 'bash', label: 'Run commands' },
  { name: 'ask', label: 'Ask you questions' },
] as const

/**
 * One role file, as the form edits it: global (`roles/<name>.toml`), or a
 * project's own (`projects/<key>/roles/<name>.toml`), which moka takes over
 * a global one of the same name in that project.
 */
export interface RoleEntry {
  name: string
  /** `local`: one project's own; absent: global. */
  scope?: 'local'
  /** A local role's project folder in moka's config (`projects/<key>`). */
  project?: string
  description: string
  prompt: string
  /** A palette name or `#rrggbb`; empty: none. */
  color: string
  require_sandbox: boolean
  preserve_thinking: boolean
  /** Seconds a command may run; 0 or less: no limit. */
  tool_timeout: number
  /** Files added to the system prompt: a path in the project, or `~/…`, `/…` outside it. */
  instruction_files: string[]
  tools: Record<string, ToolLevel>
  /** MCP servers (from mcp.toml): every tool of a server shares its level. */
  mcps: Record<string, ToolLevel>
  /** `[bash.rules]`: commands that ask first, and that are refused (globs). */
  bash_ask: string[]
  bash_deny: string[]
  rest: Record<string, unknown>
}

/** moka's defaults for a role's technical settings. */
export const ROLE_DEFAULTS = { preserve_thinking: true, tool_timeout: 0, instruction_files: ['AGENTS.md'] } as const

/** The `context.toml` keys mokaccino shows, with moka's defaults (its `_CONTEXT_SPEC`). */
export const CONTEXT_KEYS = {
  agents_md: true,
  max_files: 500,
  max_depth: 4,
  ignore_gitignore: false,
  ignore_dotfiles: false,
  max_image_mb: 5,
  compact_at: 0.8,
  compact_stop_at: 0.85,
  compact_at_tokens: 0,
  compact_stop_at_tokens: 0,
  compact_keep: 0.1,
  compact_filter_thoughts: true,
  compact_filter_tool_calls: true,
} as const

export type ContextValues = { -readonly [Key in keyof typeof CONTEXT_KEYS]: (typeof CONTEXT_KEYS)[Key] extends boolean ? boolean : number }

/** One `[servers.<name>]` of `mcp.toml`. */
export interface McpEntry {
  name: string
  type: 'stdio' | 'http'
  /** stdio: the command, its arguments, its environment. */
  command?: string
  args?: string[]
  env?: Record<string, string>
  /** http: the address and headers. */
  url?: string
  headers?: Record<string, string>
  tool_timeout?: number
  rest: Record<string, unknown>
}

// The workspace: a project's files, read (src/core/project-files.ts).

/** The parts of moka's config the settings edit, as saved. */
export interface MokaParts {
  servers: ServerEntry[]
  roles: RoleEntry[]
  context: ContextValues
  mcp: McpEntry[]
  sandboxes: SandboxEntry[]
}

export interface MokaStatus {
  /**
   * The servers of moka's config: `reachable` when it answers with at least one model; else why
   * (`cannot connect`, `HTTP 401 (check the API key)`, `lists no models`).
   */
  servers: { name: string; reachable: boolean; models: number; error?: string }[]
  /** Every model moka lists, by server; `default`: moka's default. */
  models: { server: string; name: string; default?: boolean }[]
  /** When this was asked (ISO). */
  checked: string
  /** `moka list servers` itself failed: its last word. */
  failure?: string
  problems: number
  /** servers.toml is not valid TOML. */
  unread: boolean
}

export interface MokaConfig {
  folder: string
  servers: ServerEntry[]
  roles: RoleEntry[]
  context: { values: ContextValues; rest: Record<string, unknown> }
  mcp: McpEntry[]
  sandboxes: SandboxEntry[]
  /** Each sandbox's file as it is on disk, by name. */
  sandboxFiles: Record<string, SandboxFile>
  unread: string[]
  problems: ConfigProblem[]
}
