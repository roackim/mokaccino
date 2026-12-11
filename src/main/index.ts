/**
 * Electron's main process: a thin shell around the core (window, menu,
 * notifications, badge, IPC). Everything that matters lives in ../core.
 */
import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, Notification, protocol, screen, session, shell, type IpcMainInvokeEvent } from 'electron'
import { nextZoom } from './zoom'
import { MIN, readWindowState, windowBounds, writeWindowState } from './window-state'
import {
  checkContext,
  checkMcp,
  checkRoles,
  checkServers,
  CONTEXT_FILE,
  contextToml,
  Core,
  MCP_FILE,
  mcpToml,
  readContext,
  readMcp,
  readRoles,
  writeRoles,
  ensureMokaProject,
  mokaProjectKey,
  checkSandboxes,
  readSandboxes,
  writeSandboxes,
  freshMokaConfig,
  importMokaConfig,
  loginShellEnv,
  Moka,
  mokaCommand,
  RemoteMoka,
  sshHosts,
  mokaConfigDir,
  mokaSetup,
  PrefsStore,
  readServers,
  sizeUpTo,
  SERVERS_FILE,
  serversToml,
  userMokaConfigDir,
  log,
  logTo,
  watchConfig,
  writeConfigFile,
  withShellEnv,
  writeSetupRole,
  CHANGED_ON_DISK,
  type Attention,
  type ConfigProblem,
  type MokaSetup,
  type SessionInfo,
} from '../core'

// Every renderer runs sandboxed, whatever its own options say.
app.enableSandbox()

/** `XDG_STATE_HOME/mokaccino`, as moka keeps its own state. */
const stateDir = join(process.env['XDG_STATE_HOME'] || join(homedir(), '.local', 'state'), 'mokaccino')
// What failed, traced (core/log.ts); a rejection or an exception nothing caught too.
logTo(join(stateDir, 'mokaccino.log'))
process.on('unhandledRejection', (reason) => void log('main', reason))
// A monitor: Electron still does what it does with it (its dialog).
process.on('uncaughtExceptionMonitor', (error) => void log('main', error))
const configHome = process.env['XDG_CONFIG_HOME'] || join(homedir(), '.config')
/** mokaccino's own moka config (FOUNDATIONAL_DECISIONS.md), and the user's, to import from. */
const mokaFolder = mokaConfigDir(configHome)
const mokaSource = userMokaConfigDir(process.env)
/** mokaccino's own moka (the bundle): in the package's resources, or built in the project (`npm run moka`). */
const bundle = app.isPackaged ? join(process.resourcesPath, 'moka') : join(app.getAppPath(), 'build', 'moka')
/** The moka of this machine: `MOKA` first, else the bundle's. */
const moka = new Moka({
  command: mokaCommand(join(bundle, 'moka')),
  trash: (full) => shell.trashItem(full),
  terminal: join(bundle, 'terminal'),
})
const sshCommand = !app.isPackaged ? process.env['MOKACCINO_SSH']?.split(' ') : undefined
const core = new Core({
  moka,
  stateDir,
  // moka first fills the folder (its built-in roles only go in a folder with no role), then the setup role.
  prepareSetup: async () => {
    await checkConfig()
    await writeSetupRole(mokaFolder)
  },
  // The bundle is what gets installed on a remote host (FOUNDATIONAL_DECISIONS.md, remote projects).
  // MOKACCINO_SSH (not in the package): another ssh, the headless driver's fake host.
  remote: (host) => new RemoteMoka({ host, bundle, base: moka, ssh: sshCommand }),
})
/** mokaccino's own settings: `XDG_CONFIG_HOME/mokaccino/settings.json`. */
const prefs = new PrefsStore(join(configHome, 'mokaccino', 'settings.json'))

/**
 * Where the moka config folder stands; `offer` until the user chooses (the
 * window asks). `choose` is set while it waits.
 */
let setup: Promise<MokaSetup> = mokaSetup(mokaFolder, mokaSource)
let choose: ((how: 'import' | 'fresh') => Promise<void>) | undefined
// No moka starts before the shell's environment is read and the folder settled.
moka.hold(
  (async () => {
    const shell = process.env['MOKACCINO_SHELL_ENV'] === '0' ? undefined : loginShellEnv()
    const state = await setup
    if (state === 'fresh') await freshMokaConfig(mokaFolder)
    if (state === 'offer') {
      await new Promise<void>((resolve) => {
        choose = async (how) => {
          if (how === 'import') await importMokaConfig(mokaSource, mokaFolder)
          else await freshMokaConfig(mokaFolder)
          choose = undefined
          setup = Promise.resolve('ready')
          resolve()
        }
      })
    }
    return { ...withShellEnv(process.env, await shell), MOKA_CONFIG_DIR: mokaFolder }
  })(),
)
let window: BrowserWindow | undefined
/** How many files of the window have unsaved changes (`app:unsaved`). */
let unsaved = 0

function createWindow(): BrowserWindow {
  // The size and place it had last time (window-state.ts), else most of the screen.
  const bounds = windowBounds(
    readWindowState(stateDir),
    screen.getAllDisplays().map((display) => display.workArea),
  )
  const created = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    ...(bounds.x === undefined ? {} : { x: bounds.x, y: bounds.y }),
    minWidth: MIN.width,
    minHeight: MIN.height,
    show: false,
    backgroundColor: '#0c0c0d',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      // The notification sound plays without a click first.
      autoplayPolicy: 'no-user-gesture-required',
      // Chromium's own PDF viewer, for a PDF tab (a frame on a blob: of its bytes).
      plugins: true,
    },
  })
  created.once('ready-to-show', () => {
    if (bounds.maximized) created.maximize()
    created.show()
  })
  // Files with unsaved changes: asked first (the window's editors say how many, `app:unsaved`).
  created.on('close', (event) => {
    if (!unsaved) return
    const answer = dialog.showMessageBoxSync(created, {
      type: 'question',
      buttons: ['Cancel', 'Close without saving'],
      defaultId: 0,
      cancelId: 0,
      message: unsaved === 1 ? 'A file has unsaved changes.' : `${unsaved} files have unsaved changes.`,
    })
    if (answer === 0) event.preventDefault()
    else unsaved = 0
  })
  // Kept for the next run: the size and place it has when not maximized, and whether it is.
  created.on('close', () => {
    const normal = created.getNormalBounds()
    writeWindowState(stateDir, { ...normal, maximized: created.isMaximized() })
  })
  // Back in the window: the taskbar stops asking for it.
  created.on('focus', () => created.flashFrame(false))
  created.webContents.on('did-finish-load', () => created.setTitle(title()))
  // The window's page crashed (out of memory on a long transcript, a bug): traced, and loaded again,
  // the sessions running on meanwhile; not more than three times a minute (a page that crashes at once stays down).
  const crashes: number[] = []
  created.webContents.on('render-process-gone', (_event, details) => {
    void log('window', `the page is gone: ${details.reason} (exit ${details.exitCode})`)
    if (details.reason === 'clean-exit' || created.isDestroyed()) return
    const now = Date.now()
    crashes.push(now)
    while (crashes[0]! < now - 60_000) crashes.shift()
    if (crashes.length <= RELOADS) created.webContents.reload()
  })
  created.on('unresponsive', () => void log('window', 'the page does not answer'))
  created.on('responsive', () => void log('window', 'the page answers again'))
  // Zoom by 10 % steps of 100 % (90, 100, 110, 120…), not Chromium's own levels (×1.2 per step, or
  // 110, 125, 150…): Ctrl+= or Ctrl+Plus in, Ctrl+- out, and Ctrl+wheel.
  created.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return
    // Ctrl+W closes the tab on screen, as VS Code (the menu's own Ctrl+W would close the window).
    if (input.key.toLowerCase() === 'w' && !input.shift) {
      event.preventDefault()
      created.webContents.send('app:closeTab')
      return
    }
    const step = input.key === '=' || input.key === '+' ? 1 : input.key === '-' || input.key === '_' ? -1 : 0
    if (!step) return
    event.preventDefault()
    zoomBy(created, step)
  })
  created.webContents.on('zoom-changed', (_event, direction) => zoomBy(created, direction === 'in' ? 1 : -1))
  created.on('closed', () => {
    if (window === created) window = undefined
  })

  const devServer = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devServer) {
    void created.loadURL(devServer)
  } else {
    void created.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return created
}

/** The zoom, one 10 % step in or out (`nextZoom`). */
function zoomBy(target: BrowserWindow, step: 1 | -1): void {
  target.webContents.setZoomFactor(nextZoom(target.webContents.getZoomFactor(), step))
}

/** The window may not navigate, open windows, embed webviews or ask for permissions. */
function lockDown(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.on('will-redirect', (event) => event.preventDefault())
    contents.on('will-attach-webview', (event) => event.preventDefault())
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  })
  // Only the list of installed fonts (the font settings); nothing else.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(permission === 'local-fonts'),
  )
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => permission === 'local-fonts')
}

/** Only the app's own window, from its top frame, may talk to the core. */
function trusted(event: IpcMainInvokeEvent): boolean {
  return !!window && event.sender === window.webContents && event.senderFrame === event.sender.mainFrame
}

/** moka's word on its config (`moka check`); a check that cannot run is one problem. */
async function checkConfig(): Promise<{ file: string | null; message: string }[]> {
  try {
    return (await moka.check(homedir())).problems
  } catch (error) {
    return [{ file: null, message: `moka check failed: ${(error as Error).message}` }]
  }
}

/** Crashes of the window's page reloaded within a minute, at most. */
const RELOADS = 3

function handle(channel: string, listener: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!trusted(event)) throw new Error('refused')
    try {
      return await listener(...args)
    } catch (error) {
      // The window says it; the log keeps it, with where (a save refused over a change is expected, not traced).
      if ((error as Error | undefined)?.message !== CHANGED_ON_DISK) void log(channel, error)
      throw error
    }
  })
}

function serve(): void {
  // The window's own failures (a notice, a part that threw), to the same log.
  handle('app:log', (where, what) => log(`window: ${String(where).slice(0, 100)}`, String(what).slice(0, 4000)))
  handle('core:list', () => core.list())
  handle('core:projects', () => core.projects())
  // A folder of this machine, from the folder picker: it must be one.
  handle('core:openProject', async (path) => core.addProject((await core.folders('local', path)).path))
  handle('core:removeProject', (path, host) => core.removeProject(String(path), String(host ?? 'local')))
  handle('core:deleteProject', (path, host) => core.deleteProject(String(path), String(host ?? 'local')))
  handle('core:create', (path, host) => core.create({ host: String(host ?? 'local'), path: String(path) }))
  // Remote projects: the hosts of ~/.ssh/config, a host's folders, adding one, reaching it again.
  handle('core:sshHosts', () => sshHosts(homedir()))
  handle('core:hosts', () => core.hosts())
  handle('core:folders', (host, path) => core.folders(String(host), path ?? '~'))
  handle('core:addRemote', (host, path) => core.addProject(String(path), String(host)))
  handle('core:reach', (host) => core.reach(String(host)))
  handle('core:setup', (from, sandbox) => core.createSetup(from, typeof sandbox === 'string' ? sandbox : undefined))
  handle('core:useSandbox', (id, name) => core.useSandbox(String(id), String(name)))
  handle('core:rename', (id, title) => core.rename(String(id), String(title)))
  handle('core:delete', (id) => core.delete(String(id)))
  // The page's zoom, in percent (shown as it changes).
  handle('app:zoom', () => Math.round((window?.webContents.getZoomFactor() ?? 1) * 100))
  handle('app:copy', (text) => clipboard.writeText(String(text).slice(0, 16 * 1024 * 1024)))
  // The file tree's paste (Ctrl+V, its menu): the browser's own, so the page gets a paste event with
  // the clipboard's files (a screenshot, files copied in a file manager) as a paste in a field does.
  handle('app:paste', () => window?.webContents.paste())
  // A local project's folder, in the file manager: only a project's (nothing else opens from here).
  handle('app:unsaved', (count) => {
    unsaved = Math.max(0, Math.floor(Number(count) || 0))
  })
  handle('app:reveal', async (path) => {
    if (!core.projects().some((project) => project.host === 'local' && project.path === path)) throw new Error('not a project')
    const failure = await shell.openPath(String(path))
    if (failure) throw new Error(failure)
  })
  handle('core:edit', (id, message, text, images) => {
    if (typeof text !== 'string') throw new Error('a message is text')
    return core.edit(String(id), String(message), text, images ?? [])
  })
  handle('core:redo', (id, call) => core.redo(String(id), String(call)))
  handle('core:compact', (id) => core.compact(String(id)))
  handle('core:files', (where) => core.files(where))
  handle('core:entries', (where, path) => core.folder(where, String(path ?? '')))
  handle('core:bytes', (where, path) => core.bytes(where, String(path)))
  handle('core:change', (where, change) => core.change(where, change))
  handle('core:bring', (where, into, paths) => core.bring(where, String(into), paths))
  handle('files:size', (paths, limit) => {
    if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string' && isAbsolute(path))) throw new Error('full paths, to measure')
    return sizeUpTo(paths as string[], Number(limit) || 0)
  })
  handle('core:git', (where) => core.git(where))
  handle('core:projectSandbox', (where) => core.projectSandbox(where))
  handle('core:setProjectSandbox', (where, sandbox) => core.setProjectSandbox(where, sandbox))
  handle('core:diff', (where, path) => core.diff(where, String(path)))
  handle('core:choices', (where, what) => core.choices(where, String(what) as never))
  handle('core:configure', (id, change) => core.configure(String(id), change))
  handle('core:restart', (id) => core.restart(String(id)))
  handle('core:since', (id, after) => core.since(String(id), Number(after) || 0))
  handle('core:prompt', (id, text, images) => {
    if (typeof text !== 'string') throw new Error('a message is text')
    return core.prompt(String(id), text, images ?? [])
  })
  handle('core:stop', (id) => core.stop(String(id)))
  handle('core:approve', (id, call) => core.approve(String(id), String(call)))
  handle('core:deny', (id, call, reason) => core.deny(String(id), String(call), String(reason ?? '')))
  handle('core:answer', (id, answers) => core.answer(String(id), answers))
  core.on('event', (id, numbered) => window?.webContents.send('core:event', id, numbered))
  // Terminals: a shell per tab, in a project's folder (src/core/terminals.ts).
  handle('terminal:open', (project, cols, rows, sandbox) => core.openTerminal(project, cols, rows, sandbox))
  handle('terminal:write', (id, data) => core.terminals.write(String(id), data))
  handle('terminal:resize', (id, cols, rows) => core.terminals.resize(String(id), cols, rows))
  handle('terminal:close', (id) => core.terminals.close(String(id)))
  handle('terminal:replay', (id) => core.terminals.replay(String(id)))
  handle('terminal:list', () => core.terminals.list())
  core.terminals.on('data', (id, data) => window?.webContents.send('terminal:data', id, data))
  core.terminals.on('exit', (id, code) => window?.webContents.send('terminal:exit', id, code))
  // moka's config, as the settings' forms show it (FOUNDATIONAL_DECISIONS.md).
  handle('moka:config', async () => {
    await moka.ready()
    const [servers, roles, context, mcp, sandboxes, problems] = await Promise.all([
      readServers(mokaFolder),
      readRoles(mokaFolder),
      readContext(mokaFolder),
      readMcp(mokaFolder),
      readSandboxes(mokaFolder),
      checkConfig(),
    ])
    const unread = [servers.error, ...roles.errors, context.error, mcp.error, ...sandboxes.errors].filter(
      (error): error is string => !!error,
    )
    return {
      folder: mokaFolder,
      servers: servers.servers,
      roles: roles.roles,
      context: { values: context.values, rest: context.rest },
      mcp: mcp.servers,
      sandboxes: sandboxes.sandboxes,
      sandboxFiles: sandboxes.files,
      unread,
      problems,
    }
  })
  // The home page's checklist and the window's banner: the servers, the models moka reaches
  // (and why a server gives none: its key, its address), the config's problems. `fresh`: not the last one.
  handle('moka:status', (fresh) => mokaStatus(fresh === true))
  // What a machine (this one, or a remote host) says about the sandboxes: backends, images.
  handle('moka:machine', async (host) => {
    const where = String(host)
    if (where !== 'local') return core.sandboxMachine(where)
    const { files } = await readSandboxes(mokaFolder)
    const paths = [...new Set(Object.values(files).flatMap((file) => (file.projectPath ? [file.projectPath] : [])))]
    return core.sandboxMachine('local', paths)
  })
  // A project's folder in moka's config: its key; made when missing with `make` (for a copy of a role or a sandbox).
  handle('moka:project', async (path, host, make) => {
    await moka.ready()
    if (typeof path !== 'string' || !path.startsWith('/')) throw new Error('bad project')
    // moka keys a project by its resolved path; a remote one's is resolved there (taken as given here).
    const resolved = host === 'local' ? await realpath(path).catch(() => path) : path
    return make === true ? ensureMokaProject(mokaFolder, resolved) : mokaProjectKey(resolved)
  })
  /** A part of moka's config as the forms get it, read now. */
  const readPart = async (part: unknown): Promise<unknown> => {
    if (part === 'servers') return (await readServers(mokaFolder)).servers
    if (part === 'roles') return (await readRoles(mokaFolder)).roles
    if (part === 'context') return (await readContext(mokaFolder)).values
    if (part === 'mcp') return (await readMcp(mokaFolder)).servers
    if (part === 'sandboxes') return (await readSandboxes(mokaFolder)).sandboxes
    throw new Error('unknown part')
  }
  // `base`: the part as the form read it (JSON); the files changed since (the agent, a hand edit): refused, as an editor's save.
  handle('moka:save', async (part, value, base) => {
    await moka.ready()
    if (typeof base === 'string' && JSON.stringify(await readPart(part)) !== base) throw new Error(CHANGED_ON_DISK)
    const done = await savePart(part, value)
    // What is on disk now, the base of the next save.
    return { ...done, part: await readPart(part) }
  })
  const savePart = async (part: unknown, value: unknown): Promise<{ problems: ConfigProblem[] }> => {
    if (part === 'servers') await writeConfigFile(mokaFolder, SERVERS_FILE, serversToml(checkServers(value)))
    else if (part === 'roles') await writeRoles(mokaFolder, checkRoles(value))
    else if (part === 'mcp') await writeConfigFile(mokaFolder, MCP_FILE, mcpToml(checkMcp(value)))
    else if (part === 'sandboxes') {
      // Only the sessions of a changed sandbox need a restart.
      core.sandboxesChanged(await writeSandboxes(mokaFolder, checkSandboxes(value)))
      return { problems: await checkConfig() }
    }
    else if (part === 'context') {
      // The keys the form does not show stay as the file has them now.
      const { rest } = await readContext(mokaFolder)
      await writeConfigFile(mokaFolder, CONTEXT_FILE, contextToml(checkContext(value), rest))
    } else throw new Error('unknown part')
    core.configChanged()
    return { problems: await checkConfig() }
  }
  // moka's config changed on disk (a save, the agent of a setup session, a hand edit): the window reads it again.
  watchConfig(mokaFolder, () => window?.webContents.send('moka:changed'))
  handle('moka:setup', async () => ({ state: await setup, source: mokaSource, folder: mokaFolder }))
  handle('moka:choose', (how) => {
    if (how !== 'import' && how !== 'fresh') throw new Error('import or fresh')
    if (!choose) throw new Error('nothing to choose')
    return choose(how)
  })
  handle('app:prefs', () => prefs.get())
  handle('app:setPrefs', (change) => prefs.set(change))
  prefs.on('change', (current) => window?.webContents.send('app:prefs', current))
  handle('core:view', (id) => core.view(typeof id === 'string' ? id : null))
  core.on('session', (info) => {
    window?.webContents.send('core:session', info)
    badge()
  })
  core.on('hosts', (hosts) => window?.webContents.send('core:hosts', hosts))
  core.on('projects', (projects) => {
    window?.webContents.send('core:projects', projects)
    badge()
  })
  core.on('removed', (id, why) => {
    window?.webContents.send('core:removed', id, why)
    badge()
  })
  core.on('attention', notify)
}

/** The number of sessions that need the user. */
let needed = 0

function title(): string {
  return needed ? `(${needed}) mokaccino` : 'mokaccino'
}

/** The count on the app icon (where the desktop shows one) and in the window title. */
function badge(): void {
  const count = core.needsYou().length
  if (count === needed) return
  needed = count
  app.setBadgeCount(count)
  window?.setTitle(title())
}

/** A notification's title (its largest line on most desktops): the app, then what happened, short. */
const HEADLINE: Record<Attention, string> = {
  approval: 'Mokaccino: Approval',
  question: 'Mokaccino: Question',
  done: 'Mokaccino: Done',
  failed: 'Mokaccino: Failed',
}

const shown = new Set<Notification>()

/** A desktop notification; clicking it brings the window to the session. */
function notify(info: SessionInfo, why: Attention): void {
  const settings = prefs.get()
  if (!settings.notify[why]) return
  // Waiting for the user: the taskbar asks for the window too, until it is focused.
  if ((why === 'approval' || why === 'question') && window && !window.isFocused()) window.flashFrame(true)
  // The window plays the sound (Linux notifications are silent): the same on every desktop.
  if (settings.sound) window?.webContents.send('app:chime', why, settings.sounds[why], settings.volume)
  if (!settings.notifications || !Notification.isSupported()) return
  const notification = new Notification({
    title: HEADLINE[why],
    // Where first, then which conversation.
    body: `${basename(info.project.path)} · ${info.title || 'New session'}`,
    silent: true,
  })
  // Kept until it goes: a collected notification loses its click.
  shown.add(notification)
  notification.on('close', () => shown.delete(notification))
  notification.on('click', () => {
    shown.delete(notification)
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    window.webContents.send('app:show', info.id)
  })
  notification.show()
}

/**
 * A project's PDF, for the viewer in its tab (a frame): `mokaccino-pdf://pdf/<project key>/<path>`.
 * A URL, not a blob: the viewer's title is the file's name, and the read limit is the PDF's own.
 */
protocol.registerSchemesAsPrivileged([{ scheme: 'mokaccino-pdf', privileges: { standard: true, secure: true, stream: true } }])

function servePdfs(): void {
  protocol.handle('mokaccino-pdf', async (request) => {
    const [key = '', ...parts] = new URL(request.url).pathname.slice(1).split('/').map(decodeURIComponent)
    try {
      const read = await core.pdf(key, parts.join('/'))
      if (!read) return new Response('Not found', { status: 404 })
      if (!('data' in read)) return new Response(`Too big to show (${Math.round(read.size / 1024 / 1024)} MB).`, { status: 413 })
      return new Response(new Uint8Array(read.data), { headers: { 'content-type': 'application/pdf' } })
    } catch (error) {
      return new Response(`Cannot read it: ${(error as Error).message}`, { status: 500 })
    }
  })
}

void app.whenReady().then(async () => {
  lockDown()
  serve()
  servePdfs()
  await Promise.all([core.load(), prefs.load()])
  window = createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) window = createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// Each moka stops, saves and exits before the app does.
let closing = false
app.on('before-quit', (event) => {
  if (closing) return
  closing = true
  event.preventDefault()
  void core.close().finally(() => app.quit())
})

/**
 * The last status, for 30 s: asked on each focus of the window, it would
 * otherwise ask every server for its models each time. `fresh` (Check
 * again, moka's config saved) asks now.
 */
let statusAsked: { at: number; status: Promise<unknown> } | undefined
function mokaStatus(fresh: boolean): Promise<unknown> {
  if (!fresh && statusAsked && Date.now() - statusAsked.at < 30_000) return statusAsked.status
  const status = readStatus()
  statusAsked = { at: Date.now(), status }
  status.catch(() => (statusAsked = undefined))
  return status
}

async function readStatus() {
  await moka.ready()
  const failed = (error: unknown) => ({ items: [] as unknown[], error: (error as Error).message })
  const [servers, problems, listed, models] = await Promise.all([
    readServers(mokaFolder),
    checkConfig(),
    moka.list(['servers'], homedir()).catch(failed),
    moka.list(['models'], homedir()).catch(failed),
  ])
  // `moka list servers --json`: each server, whether it answers, and why not (`cannot connect`,
  // `HTTP 401 (check the API key)`); `moka list models --json`: what each offers. A server is
  // usable when it answers with at least one model. Only model lists are asked for: no prompt is sent.
  const listedModels = models.items.flatMap((item) => {
    const one = item as { server?: unknown; name?: unknown; default?: unknown } | null
    return typeof one?.server === 'string' && typeof one.name === 'string'
      ? [{ server: one.server, name: one.name, ...(one.default === true ? { default: true } : {}) }]
      : []
  })
  const offered = new Map<string, number>()
  for (const model of listedModels) offered.set(model.server, (offered.get(model.server) ?? 0) + 1)
  const reached = listed.items.flatMap((item) => {
    const one = item as { name?: unknown; reachable?: unknown; error?: unknown }
    if (typeof one.name !== 'string') return []
    const count = offered.get(one.name) ?? 0
    const error = typeof one.error === 'string' && one.error ? one.error : one.reachable === true && !count ? 'lists no models' : undefined
    return [{ name: one.name, reachable: one.reachable === true && count > 0, models: count, ...(error ? { error } : {}) }]
  })
  return {
    servers: reached,
    models: listedModels,
    checked: new Date().toISOString(),
    problems: problems.length,
    unread: !!servers.error,
    ...(listed.error && !reached.length && servers.servers.length ? { failure: listed.error } : {}),
  }
}
