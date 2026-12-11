/**
 * The core: a plain Node module, with no Electron imports (lint enforces it).
 * It owns the moka processes, each session's status, settings, attention and
 * the files on disk. This is main's list of what it takes from it; the
 * tests and the window import the modules themselves.
 */
export * from './events'
export { Core, type SessionInfo } from './core'
export { listedModels, Moka, mokaCommand } from './moka'
export { RemoteMoka, sshHosts } from './remote'
export { freshMokaConfig, importMokaConfig, mokaConfigDir, mokaSetup, userMokaConfigDir, type MokaSetup } from './moka-config'
export { loginShellEnv, withShellEnv } from './shell-env'
export {
  checkContext,
  checkMcp,
  checkRoles,
  checkSandboxes,
  checkServers,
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
  watchConfig,
  writeConfigFile,
  writeRoles,
  writeSandboxes,
} from './moka-files'
export { log, logTo } from './log'
export { PrefsStore } from './prefs'
export { sizeUpTo } from './project-files'
export { writeSetupRole } from './setup-role'
