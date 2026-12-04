/**
 * Electron's main process: a thin shell around the core (window, menu,
 * notifications, badge, IPC). Everything that matters lives in ../core.
 */
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, session, type IpcMainInvokeEvent } from 'electron'
import { Core, Moka } from '../core'

// Every renderer runs sandboxed, whatever its own options say.
app.enableSandbox()

const core = new Core(new Moka({ command: process.env['MOKA'] ? [process.env['MOKA']] : undefined }))
let window: BrowserWindow | undefined

function createWindow(): BrowserWindow {
  const created = new BrowserWindow({
    width: 1200,
    height: 800,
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
    },
  })
  created.once('ready-to-show', () => created.show())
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

/** The window may not navigate, open windows, embed webviews or ask for permissions. */
function lockDown(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.on('will-redirect', (event) => event.preventDefault())
    contents.on('will-attach-webview', (event) => event.preventDefault())
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  })
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  )
  session.defaultSession.setPermissionCheckHandler(() => false)
}

/** Only the app's own window, from its top frame, may talk to the core. */
function trusted(event: IpcMainInvokeEvent): boolean {
  return !!window && event.sender === window.webContents && event.senderFrame === event.sender.mainFrame
}

function handle(channel: string, listener: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!trusted(event)) throw new Error('refused')
    return listener(...args)
  })
}

function serve(): void {
  handle('core:list', () => core.list())
  handle('core:since', (id, after) => core.since(String(id), Number(after) || 0))
  handle('core:prompt', (id, text) => {
    if (typeof text !== 'string') throw new Error('a message is text')
    return core.prompt(String(id), text)
  })
  handle('core:stop', (id) => core.stop(String(id)))
  handle('core:approve', (id, call) => core.approve(String(id), String(call)))
  handle('core:deny', (id, call, reason) => core.deny(String(id), String(call), String(reason ?? '')))
  handle('core:answer', (id, answers) => core.answer(String(id), answers))
  core.on('event', (id, numbered) => window?.webContents.send('core:event', id, numbered))
  core.on('status', (info) => window?.webContents.send('core:status', info))
}

void app.whenReady().then(() => {
  lockDown()
  serve()
  // One session until the sidebar comes (phase 5).
  core.create(process.env['MOKACCINO_PROJECT'] ?? process.cwd())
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
