/**
 * Drives the real app without a window on screen (the user may be playing):
 * Electron with `--ozone-platform=headless`, controlled over the Chrome
 * DevTools Protocol, against the real moka and the tests' fake model.
 *
 *     npx electron-vite build
 *     MOKA=~/Projects/moka-chat/.venv/bin/moka node scripts/my-check.mts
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
import { tmpdir } from 'node:os'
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
  let port = 9400
  return {
    model,
    root,
    /** The fake remote host's home (`remote`). */
    hostHome,
    projects: projects.map((project) => project.path),
    /** Starts the app (again: the same state, as after quitting). */
    launch: () =>
      launch(++port, options.packaged, {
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
    async dispose() {
      await model.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function launch(port: number, packaged: string | undefined, env: NodeJS.ProcessEnv) {
  const flags = ['--ozone-platform=headless', `--remote-debugging-port=${port}`]
  const app: ChildProcess = packaged
    ? spawn(packaged, [...flags, '--no-sandbox'], { cwd: ROOT, env, stdio: 'ignore' })
    : spawn(join(ROOT, 'node_modules/.bin/electron'), [...flags, '.'], { cwd: ROOT, env, stdio: 'ignore' })
  let targets: { type: string; webSocketDebuggerUrl: string }[] = []
  for (let tries = 0; tries < 60 && !targets.some((target) => target.type === 'page'); tries++) {
    await sleep(250)
    try {
      targets = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as typeof targets
    } catch {
      // not up yet
    }
  }
  const page = targets.find((target) => target.type === 'page')
  if (!page) throw new Error('the app did not open a window')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve) => (socket.onopen = resolve))

  let id = 0
  /** Errors and console errors seen in the window. */
  const errors: string[] = []
  socket.addEventListener('message', (message) => {
    const data = JSON.parse(String(message.data)) as { method?: string; params?: { type?: string } }
    if (data.method === 'Runtime.exceptionThrown' || (data.method === 'Runtime.consoleAPICalled' && data.params?.type === 'error')) {
      errors.push(JSON.stringify(data.params).slice(0, 300))
    }
  })
  const call = (method: string, params: object = {}) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const sent = ++id
      socket.addEventListener('message', function reply(message) {
        const data = JSON.parse(String(message.data)) as { id?: number; result: Record<string, unknown> }
        if (data.id !== sent) return
        socket.removeEventListener('message', reply)
        resolve(data.result)
      })
      socket.send(JSON.stringify({ id: sent, method, params }))
    })
  await call('Runtime.enable')
  await call('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false })
  await sleep(1000)

  const evaluate = async <T = unknown>(expression: string): Promise<T> =>
    ((await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })) as { result: { value: T } })
      .result.value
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
    /** Types a message in the composer and sends it. */
    async send(text: string) {
      await evaluate('document.querySelector("textarea").focus()')
      await call('Input.insertText', { text })
      await key('Enter', 'Enter', 13)
    },
    /** Closes the window: the app quits, every moka saves and exits. */
    async quit() {
      const gone = new Promise((resolve) => app.once('exit', resolve))
      await evaluate('window.close()')
      await gone
    },
  }
}
