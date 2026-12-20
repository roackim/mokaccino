/**
 * Drives the real app without a window on screen (the user may be playing):
 * Electron with `--ozone-platform=headless`, controlled over the Chrome
 * DevTools Protocol, against the real moka and the tests' fake model.
 *
 *     npx electron-vite build
 *     MOKA=~/Projects/moka-chat/.venv/bin/moka node scripts/my-check.mts
 *
 * (`scripts/_*` is out of the type check: a check of the moment goes
 * there, and is removed after.) The smoke tests kept (`npm run smoke`,
 * test/smoke/) use it the same way.
 *
 * where `my-check.mts` does, for example:
 *
 *     import { headless, words } from './headless.ts'
 *     const run = await headless({ projects: ['alpha'] })
 *     run.model.script([...words('Hello there. ')])
 *     const ui = await run.launch()
 *     await ui.click('button', 'New session in alpha')
 *     await ui.send('Hi')
 *     await ui.sleep(2000)
 *     await ui.shot('/tmp/somewhere/hello.png')
 *     await ui.quit()
 *     await run.dispose()
 *
 * Everything lives in a temporary folder: moka's config (a `fake` server,
 * the `careful` and `agent` roles; in mokaccino's own folder, or with
 * `toImport` as the user's to import), mokaccino's state and settings, the
 * projects.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { createServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { FakeModel, type Step } from '../test/fake-model.ts'

const ROOT = join(import.meta.dirname, '..')

/** A reply streamed word by word, `wait` ms apart. */
export function words(text: string, wait = 40): Step[] {
  return text.split(/(?<= )/).flatMap((word) => [{ text: word }, { wait }])
}

export interface HeadlessOptions {
  /** Project folders to create and list in the sidebar (names). */
  projects?: string[]
  /** The role moka starts with: `careful` (tools ask first) or `agent`. */
  role?: 'careful' | 'agent'
  /**
   * The test config is the user's own moka config (`MOKA_CONFIG_DIR`), not
   * yet in mokaccino's folder: the app offers to import it first.
   */
  toImport?: boolean
  /**
   * A packaged build to run (`dist/linux-unpacked/mokaccino`) instead of the
   * project's. Run with `--no-sandbox`: outside `/opt` no AppArmor profile
   * lets Chromium's sandbox start (Ubuntu 24+).
   */
  packaged?: string
  /**
   * Remote hosts go through `test/fake-ssh`: any host is a home folder of
   * its own (`<root>/host-home`), `unreachable` refuses.
   */
  remote?: boolean
}

export async function headless(options: HeadlessOptions = {}) {
  const model = new FakeModel()
  const url = await model.start()
  const root = mkdtempSync(join(tmpdir(), 'mokaccino-headless-'))
  // mokaccino's own moka config folder (XDG_CONFIG_HOME/mokaccino/moka), or the "user's" to import.
  const config = options.toImport ? join(root, 'user-moka') : join(root, 'xdg-config', 'mokaccino', 'moka')
  mkdirSync(join(config, 'roles'), { recursive: true })
  writeFileSync(
    join(config, 'servers.toml'),
    `[servers.fake]\ntype = "openai-compatible"\nbase_url = "${url}"\nretry_attempts = 1\n`,
  )
  writeFileSync(
    join(config, 'state.toml'),
    `last_server = "fake"\nlast_role = "${options.role ?? 'careful'}"\n\n[last_model]\nfake = "fake-model"\n`,
  )
  const role = (description: string, tools: string) =>
    `description = "${description}"\nprompt = "test"\n\n[tools]\n${tools}`
  writeFileSync(
    join(config, 'roles', 'careful.toml'),
    role('Asks before writing or running', 'read = "yes"\nwrite = "ask"\nedit = "ask"\nbash = "ask"\nask = "yes"\n'),
  )
  writeFileSync(
    join(config, 'roles', 'agent.toml'),
    role('All tools auto-approved', 'read = "yes"\nwrite = "yes"\nedit = "yes"\nbash = "yes"\nask = "yes"\n'),
  )
  const projects = (options.projects ?? ['alpha']).map((name) => {
    const path = join(root, name)
    mkdirSync(path)
    return { host: 'local', path }
  })
  mkdirSync(join(root, 'state', 'mokaccino'), { recursive: true })
  writeFileSync(join(root, 'state', 'mokaccino', 'projects.json'), JSON.stringify({ projects }))

  const hostHome = join(root, 'host-home')
  if (options.remote) mkdirSync(join(hostHome, 'code', 'webshop'), { recursive: true })
  const apps: ChildProcess[] = []
  return {
    model,
    root,
    /** The fake remote host's home (`remote`). */
    hostHome,
    projects: projects.map((project) => project.path),
    /** Starts the app (again: the same state, as after quitting). */
    launch: async () =>
      launch(await freePort(), options.packaged, apps, {
        ...process.env,
        // The user's own moka config: what mokaccino may import (its own folder is under XDG_CONFIG_HOME).
        MOKA_CONFIG_DIR: join(root, 'user-moka'),
        // Not the user's shell: the runs depend on nothing outside.
        MOKACCINO_SHELL_ENV: '0',
        XDG_STATE_HOME: join(root, 'state'),
        XDG_CACHE_HOME: join(root, 'cache'),
        XDG_CONFIG_HOME: join(root, 'xdg-config'),
        // No way to the desktop's notifications: none pops up on the user's screen.
        DBUS_SESSION_BUS_ADDRESS: 'disabled:',
        ...(options.remote && { MOKACCINO_SSH: join(ROOT, 'test', 'fake-ssh'), FAKE_SSH_HOME: hostHome }),
      }),
    /** Stops what it started: an app still running (a run that failed) is killed. */
    async dispose() {
      await Promise.all(apps.map(stop))
      await model.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** An app still running asked to quit (SIGTERM: its mokas save and exit), killed if it has not after 5 s. */
async function stop(app: ChildProcess): Promise<void> {
  if (app.exitCode !== null || app.signalCode !== null) return
  const gone = new Promise((resolve) => app.once('exit', resolve))
  app.kill('SIGTERM')
  const timer = setTimeout(() => app.kill('SIGKILL'), 5000)
  await gone
  clearTimeout(timer)
}

/** The longest a CDP command may take (ms): a page that hangs fails the run, with the command's name. */
const CALL_TIME = 15_000

/** A port free on this machine now (the OS's pick), for DevTools. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
  })
}

async function launch(port: number, packaged: string | undefined, apps: ChildProcess[], env: NodeJS.ProcessEnv) {
  const flags = ['--ozone-platform=headless', `--remote-debugging-port=${port}`]
  const app: ChildProcess = packaged
    ? spawn(packaged, [...flags, '--no-sandbox'], { cwd: ROOT, env, stdio: 'ignore' })
    : // Electron itself, not its node wrapper: a signal reaches the app.
      spawn(createRequire(import.meta.url)('electron') as string, [...flags, '.'], { cwd: ROOT, env, stdio: 'ignore' })
  apps.push(app)
  let targets: { type: string; webSocketDebuggerUrl: string }[] = []
  for (let tries = 0; tries < 60 && !targets.some((target) => target.type === 'page'); tries++) {
    await sleep(250)
    if (app.exitCode !== null) throw new Error(`the app exited before opening a window (code ${app.exitCode})`)
    if (app.signalCode !== null) throw new Error(`the app was killed before opening a window (${app.signalCode})`)
    try {
      targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as typeof targets
    } catch {
      // not up yet
    }
  }
  const page = targets.find((target) => target.type === 'page')
  if (!page) throw new Error('the app did not open a window')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.onopen = null
      socket.onerror = null
      socket.onclose = null
      if (!error) {
        resolve()
        return
      }
      reject(error)
      try {
        socket.close()
      } catch {
        // Already closed: there is nothing else to clean up.
      }
    }
    const timer = setTimeout(() => finish(new Error('the DevTools socket did not connect in 10 s')), 10_000)
    socket.onopen = () => finish()
    socket.onerror = () => finish(new Error('the DevTools socket could not connect'))
    socket.onclose = () => finish(new Error('the DevTools socket closed before connecting'))
  })

  let id = 0
  /** Errors and console errors seen in the window. */
  const errors: string[] = []
  socket.addEventListener('message', (message) => {
    const data = JSON.parse(String(message.data)) as { method?: string; params?: { type?: string } }
    if (data.method === 'Runtime.exceptionThrown' || (data.method === 'Runtime.consoleAPICalled' && data.params?.type === 'error')) {
      errors.push(JSON.stringify(data.params).slice(0, 300))
    }
  })
  /** A CDP command; rejects when it fails, or has no answer within `CALL_TIME`. */
  const call = (method: string, params: object = {}) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const sent = ++id
      const timer = setTimeout(() => {
        socket.removeEventListener('message', reply)
        reject(new Error(`${method}: no answer in ${CALL_TIME / 1000} s`))
      }, CALL_TIME)
      function reply(message: MessageEvent) {
        const data = JSON.parse(String(message.data)) as { id?: number; result: Record<string, unknown>; error?: { message: string } }
        if (data.id !== sent) return
        socket.removeEventListener('message', reply)
        clearTimeout(timer)
        if (data.error) reject(new Error(`${method}: ${data.error.message}`))
        else resolve(data.result)
      }
      socket.addEventListener('message', reply)
      socket.send(JSON.stringify({ id: sent, method, params }))
    })
  await call('Runtime.enable')
  await call('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  await sleep(1000)

  const evaluate = async <T = unknown>(expression: string): Promise<T> => {
    const response = (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })) as {
      result: { value: T }
      exceptionDetails?: { text: string; exception?: { description?: string } }
    }
    if (response.exceptionDetails)
      throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text)
    return response.result.value
  }
  const key = async (key: string, code: string, keyCode: number, modifiers = 0) => {
    for (const type of ['keyDown', 'keyUp']) {
      await call('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, modifiers })
    }
  }

  return {
    errors,
    call,
    evaluate,
    key,
    sleep,
    /** A PNG of the window. */
    async shot(path: string) {
      const { data } = (await call('Page.captureScreenshot', { format: 'png' })) as { data: string }
      writeFileSync(path, Buffer.from(data, 'base64'))
    },
    /** Clicks the first `selector` whose aria-label or text includes `text`. */
    click: (selector: string, text?: string) =>
      evaluate<boolean>(`(() => {
        const all = [...document.querySelectorAll(${JSON.stringify(selector)})]
        const found = ${text ? `all.find((e) => (e.getAttribute('aria-label') || e.textContent).includes(${JSON.stringify(text)}))` : 'all[0]'}
        found?.click()
        return !!found
      })()`),
    /** Waits until `expression` (run in the window) is truthy; throws after `timeout` ms, saying which. */
    async until(expression: string, timeout = 10_000): Promise<void> {
      const end = Date.now() + timeout
      while (!(await evaluate<boolean>(`!!(${expression})`))) {
        if (Date.now() > end) {
          const text = await evaluate<string>('document.body.innerText.replace(/\\s+/g, " ").slice(0, 400)').catch(() => '?')
          throw new Error(`not seen in ${timeout / 1000} s: ${expression}\n  the window shows: ${text}`)
        }
        await sleep(100)
      }
    },
    /** Whether the window's text shows `text`. */
    shows: (text: string) => evaluate<boolean>(`document.body.innerText.includes(${JSON.stringify(text)})`),
    /** Types a message in the composer and sends it. */
    async send(text: string) {
      await evaluate('document.querySelector("textarea").focus()')
      await call('Input.insertText', { text })
      await key('Enter', 'Enter', 13)
    },
    /** Closes the window: the app quits, every moka saves and exits. */
    async quit() {
      const gone = new Promise<void>((resolve) => app.once('exit', () => resolve()))
      const closing = (async () => {
        await evaluate('window.close()')
        await gone
      })()
      let timer: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          app.kill('SIGKILL')
          reject(new Error('the app did not quit in 5 s'))
        }, 5000)
      })
      try {
        await Promise.race([closing, timeout])
      } finally {
        if (timer) clearTimeout(timer)
        socket.close()
      }
    },
  }
}
