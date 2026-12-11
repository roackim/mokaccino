/**
 * The core: a plain Node module, with no Electron imports (lint enforces it).
 * It owns the moka processes, each session's status, settings, attention and
 * the files on disk.
 */
export * from './events'
export { Moka, mokaCommand, type MokaCheck, type MokaOptions } from './moka'
export { checkHost, RemoteMoka, sshHosts, type RemoteOptions } from './remote'
export {
  freshMokaConfig,
  importMokaConfig,
  IMPORTED,
  mokaConfigDir,
  mokaSetup,
  userMokaConfigDir,
  type MokaSetup,
} from './moka-config'
export { loginShellEnv, parseEnv, withShellEnv } from './shell-env'
export {
  checkContext,
  checkMcp,
  checkRoles,
  CONTEXT_FILE,
  contextToml,
  MCP_FILE,
  mcpToml,
  readContext,
  readMcp,
  readRoles,
  roleToml,
  ensureMokaProject,
  mokaProjectKey,
  writeRoles,
  checkSandboxes,
  readSandboxes,
  sandboxToml,
  writeSandboxes,
  checkServers,
  readServers,
  SERVER_TYPES,
  SERVERS_FILE,
  serversToml,
  watchConfig,
  writeConfigFile,
  type ServerEntry,
  type ServerType,
} from './moka-files'
export { ConnectionClosed, RpcError } from './rpc'
export {
  Session,
  StartError,
  type Numbered,
  type SessionOptions,
  type Settings,
  type Status,
} from './session'
export { Core, MAX_PROMPT, type CoreOptions, type SessionInfo } from './core'
export { log, logged, logTo } from './log'
export { readConversation } from './reader'
export { checkPrefs, PrefsStore } from './prefs'
export { sizeUpTo } from './project-files'
export { SETUP_ROLE, setupPrompt, setupRoleToml, writeSetupRole } from './setup-role'
