/** Terminals: a login shell in a pty through the relay (scripts/terminal.py), driven as the window does. */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Moka } from '../src/core/moka'
import { terminalFrame, Terminals } from '../src/core/terminals'

const relay = join(__dirname, '..', 'scripts', 'terminal.py')
let folder: string
let terminals: Terminals

afterEach(() => {
  terminals?.closeAll()
  if (folder) rmSync(folder, { recursive: true, force: true })
})

/** A terminal running bash without its startup files, in a fresh folder; what it shows, gathered. */
async function open(cols = 80, rows = 24) {
  folder = mkdtempSync(join(tmpdir(), 'mokaccino-terminal-'))
  const moka = new Moka({ terminal: relay, env: { ...process.env, SHELL: '/bin/bash', PS1: '$ ', HOME: folder } })
  terminals = new Terminals()
  let shown = ''
  let ended: number | null | undefined
  terminals.on('data', (_, data) => (shown += Buffer.from(data).toString('utf8')))
  terminals.on('exit', (_, code) => (ended = code))
  const id = await terminals.open(moka, { host: 'local', path: folder }, cols, rows)
  return {
    id,
    shown: () => shown,
    ended: () => ended,
    type: (text: string) => terminals.write(id, text),
    until: (text: string) => vi.waitFor(() => expect(shown).toContain(text), { timeout: 5000 }),
  }
}

describe('terminals', () => {
  it('frame what is typed and resizes: a kind, a length, the bytes', () => {
    expect([...terminalFrame('d', 'é')]).toEqual([0x64, 0, 0, 0, 2, 0xc3, 0xa9])
    expect(terminalFrame('r', '80 24').subarray(5).toString()).toBe('80 24')
  })

  it('run a shell in a pty, in the project, at its size; it follows a resize; exit closes it', async () => {
    const term = await open(100, 30)
    term.type('echo "in $(pwd)"; stty size\r')
    await term.until(`in ${folder}`)
    await term.until('30 100')
    terminals.resize(term.id, 132, 40)
    term.type('stty size\r')
    await term.until('40 132')
    term.type('exit 7\r')
    await vi.waitFor(() => expect(term.ended()).toBe(7))
    expect(terminals.replay(term.id).exit).toBe(7)
  })

  it("in a sandbox: moka's shell, with moka's environment, in the pty", async () => {
    folder = mkdtempSync(join(tmpdir(), 'mokaccino-terminal-'))
    // A stand-in for moka: says what it was asked and where it reads its config.
    const command = ['/bin/sh', '-c', 'echo "asked: $* config=$MOKA_CONFIG_DIR tty=$(stty size)"', 'moka']
    const moka = new Moka({ terminal: relay, command, env: { ...process.env, MOKA_CONFIG_DIR: '/conf' } })
    terminals = new Terminals()
    let shown = ''
    terminals.on('data', (_, data) => (shown += Buffer.from(data).toString('utf8')))
    const id = await terminals.open(moka, { host: 'local', path: folder }, 90, 20, 'box')
    await vi.waitFor(() => expect(shown).toContain('asked: shell --sandbox=box config=/conf tty=20 90'), { timeout: 5000 })
    expect(terminals.list()[0]).toMatchObject({ id, sandbox: 'box' })
  })

  it('Ctrl+C reaches the program; the shell carries on', async () => {
    const term = await open()
    // The marker is computed: the line's echo does not hold it, only the shell's run of it.
    term.type('echo sl$((1+1))eeping; sleep 30; echo slept\r')
    await term.until('sl2eeping')
    term.type('\x03')
    term.type('echo after\r')
    await term.until('after')
    expect(term.shown()).not.toMatch(/\nslept\r\n/)
  })

  it('a big paste goes through whole while the program prints', async () => {
    const term = await open()
    const line = 'x'.repeat(200000)
    // Once the line runs, what is typed is cat's (the shell read the whole line before).
    term.type(`echo re$((1+1))ady; cat > big; wc -c big\r`)
    await term.until('re2ady')
    // In raw lines of 4000, so the tty's line limit does not cut them.
    for (let at = 0; at < line.length; at += 4000) term.type(`${line.slice(at, at + 4000)}\n`)
    term.type('\x04')
    await term.until(`${200000 + 50} big`)
  })

  it('closing one hangs up its shell and jobs; its output is kept for a window that reloads', async () => {
    const term = await open()
    term.type('echo marker-$((40+2))\r')
    await term.until('marker-42')
    expect(Buffer.from(terminals.replay(term.id).data).toString()).toContain('marker-42')
    terminals.close(term.id)
    expect(() => terminals.replay(term.id)).toThrow('no such terminal')
    expect(() => terminals.write('nope', 'x')).toThrow('no such terminal')
  })

  it('a shell that ignores the hangup is killed soon after', async () => {
    folder = mkdtempSync(join(tmpdir(), 'mokaccino-terminal-'))
    const pidFile = join(folder, 'pid')
    const child = spawn('python3', ['-I', relay, '80', '24', 'sh', '-c', `trap "" HUP; echo $$ > ${pidFile}; while :; do sleep 1; done`], { stdio: 'pipe' })
    await vi.waitFor(() => expect(existsSync(pidFile) && readFileSync(pidFile, 'utf8').trim()).toBeTruthy(), { timeout: 5000 })
    const pid = Number(readFileSync(pidFile, 'utf8'))
    const exited = new Promise((resolve) => child.once('exit', resolve))
    const started = Date.now()
    child.stdin.end()
    await exited
    expect(Date.now() - started).toBeLessThan(3000)
    expect(() => process.kill(pid, 0)).toThrow()
  })

  it('refuse a bad size', async () => {
    terminals = new Terminals()
    const moka = new Moka({ terminal: relay })
    await expect(terminals.open(moka, { host: 'local', path: tmpdir() }, 0, 24)).rejects.toThrow('bad cols')
    await expect(terminals.open(moka, { host: 'local', path: tmpdir() }, 80, 'x')).rejects.toThrow('bad rows')
  })
})
