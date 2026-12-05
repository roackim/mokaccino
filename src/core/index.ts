/**
 * The core: a plain Node module, with no Electron imports (lint enforces it).
 * It owns the moka processes, each session's status, settings, attention and
 * the files on disk.
 */
export * from './events'
export { Moka, type MokaOptions } from './moka'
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
export { readConversation } from './reader'
export { checkPrefs, PrefsStore } from './prefs'
