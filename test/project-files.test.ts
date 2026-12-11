/**
 * A project's files, read for the workspace: the same answers on this
 * machine and on a remote host (through the fake ssh), never outside the
 * project's folder.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Moka } from '../src/core/moka'
import { MOKA_COMMAND } from './moka-env'
import { ADD_LIMIT, CHANGED_ON_DISK, freeName, saveFile, GIT_STATUS, gitDiffArgs, gitSafety, parseGitStatus, READ_LIMIT, readChange, relativeInside, sandboxGitArgs, sha256, sizeUpTo } from '../src/core/project-files'
import { RemoteMoka } from '../src/core/remote'

const BUNDLE = join(process.cwd(), 'build', 'moka')
const SSH = [join(process.cwd(), 'test', 'fake-ssh')]

let root: string
let project: string
let remotes: RemoteMoka[] = []

function git(...args: string[]): void {
  execFileSync('git', ['-C', project, ...args], { stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'mokaccino-files-'))
  project = join(root, 'host-home', 'alpha')
  mkdirSync(join(project, 'src'), { recursive: true })
  mkdirSync(join(project, 'build'))
  writeFileSync(join(project, 'src', 'b.ts'), 'export const b = 1\n')
  writeFileSync(join(project, 'a.md'), '# A\n')
  writeFileSync(join(project, '.gitignore'), 'build/\n')
  writeFileSync(join(project, 'build', 'out.js'), '')
  writeFileSync(join(root, 'secret'), 'not yours\n')
  // moka's config: one sandbox, bubblewrap.
  mkdirSync(join(root, 'config', 'sandboxes'), { recursive: true })
  writeFileSync(join(root, 'config', 'sandboxes', 'wrap.toml'), 'type = "bubblewrap"\n')
  symlinkSync(join(root, 'secret'), join(project, 'escape'))
  git('init', '-q', '-b', 'main')
  git('add', 'src', 'a.md', '.gitignore')
  git('commit', '-q', '-m', 'one')
  writeFileSync(join(project, 'a.md'), '# A, changed\n')
  writeFileSync(join(project, 'new.txt'), 'new\n')
})

afterEach(() => {
  for (const remote of remotes) remote.close()
  remotes = []
  rmSync(root, { recursive: true, force: true })
})

const hasBwrap = (() => {
  try {
    execFileSync('bwrap', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

const machines: [string, () => Moka][] = [
  ['this machine', () => new Moka({ command: MOKA_COMMAND, env: { ...process.env, MOKA_CONFIG_DIR: join(root, 'config') } })],
  [
    'a remote host',
    () => {
      const moka = new RemoteMoka({ host: 'buddy', bundle: BUNDLE, ssh: SSH, env: { ...process.env, MOKA_CONFIG_DIR: join(root, 'config'), FAKE_SSH_HOME: join(root, 'host-home') } })
      remotes.push(moka)
      return moka
    },
  ],
]

describe.each(machines)('on %s', (where, make) => {
  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('lists, reads, and says what git says', async () => {
    const moka = make()
    expect(await moka.projectEntries(project, '')).toEqual([
      { name: 'build', dir: true },
      { name: 'src', dir: true },
      { name: '.gitignore', dir: false },
      { name: 'a.md', dir: false },
      { name: 'escape', dir: false },
      { name: 'new.txt', dir: false },
    ])
    expect(await moka.projectEntries(project, 'src/')).toEqual([{ name: 'b.ts', dir: false }])

    const read = await moka.projectBytes(project, 'src/b.ts')
    expect(read.size).toBe(19)
    expect(Buffer.from(read.data!, 'base64').toString('utf8')).toBe('export const b = 1\n')

    const state = parseGitStatus((await moka.projectGit(project, ['status', '--porcelain=v2', '--branch', '-z', '--ignored=matching']))!)
    expect(state.branch).toBe('main')
    expect(state.files).toEqual([
      { path: 'a.md', status: 'M' },
      { path: 'escape', status: '?' },
      { path: 'new.txt', status: '?' },
    ])
    expect(state.ignored).toEqual(['build/'])

    const diff = await moka.projectGit(project, gitDiffArgs('a.md'))
    expect(diff).toContain('-# A\n+# A, changed')
    expect(await moka.projectGit(project, gitDiffArgs('new.txt'))).toBe('')
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('never reads outside the project', async () => {
    const moka = make()
    await expect(moka.projectBytes(project, '../../secret')).rejects.toThrow('outside the project')
    await expect(moka.projectBytes(project, 'escape')).rejects.toThrow('outside the project')
    await expect(moka.projectBytes(project, '/etc/passwd')).rejects.toThrow('not a path in the project')
    await expect(moka.projectEntries(project, '..')).rejects.toThrow('outside the project')
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('gives only the size of a file too big', async () => {
    writeFileSync(join(project, 'big.bin'), Buffer.alloc(READ_LIMIT + 1))
    expect(await make().projectBytes(project, 'big.bin')).toEqual({ size: READ_LIMIT + 1 })
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('creates, moves, copies and deletes, never overwriting', async () => {
    const moka = make()
    expect(await moka.projectChange(project, { op: 'create', path: 'docs', dir: true })).toBe('docs')
    expect(await moka.projectChange(project, { op: 'create', path: 'docs/notes.md', dir: false })).toBe('docs/notes.md')
    expect(readFileSync(join(project, 'docs', 'notes.md'), 'utf8')).toBe('')
    await expect(moka.projectChange(project, { op: 'create', path: 'a.md', dir: false })).rejects.toThrow('a.md already exists')

    // Rename, then move into a folder; never onto a name taken, never into itself.
    expect(await moka.projectChange(project, { op: 'move', from: 'new.txt', to: 'fresh.txt' })).toBe('fresh.txt')
    expect(await moka.projectChange(project, { op: 'move', from: 'fresh.txt', to: 'docs/fresh.txt' })).toBe('docs/fresh.txt')
    await expect(moka.projectChange(project, { op: 'move', from: 'a.md', to: 'docs/notes.md' })).rejects.toThrow('already exists')
    await expect(moka.projectChange(project, { op: 'move', from: 'docs', to: 'docs/inner' })).rejects.toThrow('into itself')
    expect(existsSync(join(project, 'a.md'))).toBe(true)

    // A copy takes a free name; a folder is copied whole.
    expect(await moka.projectChange(project, { op: 'copy', from: 'a.md', into: '' })).toBe('a copy.md')
    expect(await moka.projectChange(project, { op: 'copy', from: 'a.md', into: '' })).toBe('a copy 2.md')
    expect(await moka.projectChange(project, { op: 'copy', from: 'a.md', into: 'docs' })).toBe('docs/a.md')
    expect(await moka.projectChange(project, { op: 'copy', from: 'docs', into: '' })).toBe('docs copy')
    expect(readFileSync(join(project, 'docs copy', 'fresh.txt'), 'utf8')).toBe('new\n')
    await expect(moka.projectChange(project, { op: 'copy', from: 'docs', into: 'docs' })).rejects.toThrow('into itself')

    // A file from outside: its bytes, under a free name; never git's folder or a path for a name.
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255]).toString('base64')
    expect(await moka.projectChange(project, { op: 'add', into: 'docs', name: 'shot.png', data: png })).toBe('docs/shot.png')
    expect(await moka.projectChange(project, { op: 'add', into: 'docs', name: 'shot.png', data: png })).toBe('docs/shot copy.png')
    expect(readFileSync(join(project, 'docs', 'shot.png')).toString('base64')).toBe(png)
    await expect(moka.projectChange(project, { op: 'add', into: '', name: '.git', data: png })).rejects.toThrow('.git is left alone')
    await expect(moka.projectChange(project, { op: 'add', into: '', name: '../x', data: png })).rejects.toThrow('not a name')
    await expect(moka.projectChange(project, { op: 'add', into: '..', name: 'x', data: png })).rejects.toThrow('outside the project')

    // From this machine, by path: a folder whole (links as links), a file; under a free name.
    const outside = join(root, 'outside', 'notes')
    mkdirSync(join(outside, 'deep', 'er'), { recursive: true })
    writeFileSync(join(outside, 'one.txt'), 'one\n')
    writeFileSync(join(outside, 'deep', 'er', 'two.bin'), Buffer.from([0, 255]))
    expect(await moka.projectBring(project, 'docs', outside)).toBe('docs/notes')
    expect(await moka.projectBring(project, 'docs', outside)).toBe('docs/notes copy')
    expect(readFileSync(join(project, 'docs', 'notes', 'one.txt'), 'utf8')).toBe('one\n')
    expect([...readFileSync(join(project, 'docs', 'notes', 'deep', 'er', 'two.bin'))]).toEqual([0, 255])
    expect(await moka.projectBring(project, '', join(outside, 'one.txt'))).toBe('one.txt')
    expect(readdirSync(join(project, 'docs')).filter((name) => name.startsWith('.'))).toEqual([])
    await expect(moka.projectBring(project, '..', join(outside, 'one.txt'))).rejects.toThrow('outside the project')

    // Delete (no trash given: for good); a link goes, not what it points to.
    expect(await moka.projectChange(project, { op: 'delete', path: 'docs copy' })).toBe('docs copy')
    expect(existsSync(join(project, 'docs copy'))).toBe(false)
    await moka.projectChange(project, { op: 'delete', path: 'escape' })
    expect(existsSync(join(root, 'secret'))).toBe(true)
    await expect(moka.projectChange(project, { op: 'delete', path: 'docs copy' })).rejects.toThrow('is gone')
  })

  it.skipIf(where === 'a remote host')('deletes to the trash when asked, and only with one', async () => {
    const trashed: string[] = []
    const moka = new Moka({ trash: async (full) => void trashed.push(full) })
    expect(await moka.projectChange(project, { op: 'delete', path: 'a.md', trash: true })).toBe('a.md')
    expect(trashed).toEqual([join(realpathSync(project), 'a.md')])
    await expect(new Moka().projectChange(project, { op: 'delete', path: 'a.md', trash: true })).rejects.toThrow('no trash here')
    expect(existsSync(join(project, 'a.md'))).toBe(true)
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('never changes anything outside the project', async () => {
    const moka = make()
    symlinkSync(root, join(project, 'out'))
    await expect(moka.projectChange(project, { op: 'delete', path: '../../secret' })).rejects.toThrow('outside the project')
    await expect(moka.projectChange(project, { op: 'delete', path: 'out/secret' })).rejects.toThrow('outside the project')
    await expect(moka.projectChange(project, { op: 'create', path: '/tmp/x', dir: false })).rejects.toThrow('not a path in the project')
    await expect(moka.projectChange(project, { op: 'move', from: 'a.md', to: '../a.md' })).rejects.toThrow('outside the project')
    await expect(moka.projectChange(project, { op: 'copy', from: 'a.md', into: 'out' })).rejects.toThrow('outside the project')
    await expect(moka.projectChange(project, { op: 'delete', path: '' })).rejects.toThrow('not an entry of the project')
    await expect(moka.projectChange(project, { op: 'delete', path: '.git' })).rejects.toThrow('.git is left alone')
    expect(existsSync(join(root, 'secret'))).toBe(true)
    expect(existsSync(join(project, '.git'))).toBe(true)
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))("lists the project's files: git's, else a walk", async () => {
    const moka = make()
    // git's: tracked, and new files not ignored (build/ is).
    expect((await moka.projectFiles(project)).sort()).toEqual(['.gitignore', 'a.md', 'escape', 'new.txt', 'src/b.ts'].sort())
    // Out of a repository: a walk, the usual heavy folders left out.
    rmSync(join(project, '.git'), { recursive: true })
    mkdirSync(join(project, 'node_modules', 'x'), { recursive: true })
    writeFileSync(join(project, 'node_modules', 'x', 'i.js'), '')
    const walked = await moka.projectFiles(project)
    expect(walked).toContain('src/b.ts')
    expect(walked).toContain('build/out.js')
    expect(walked.some((path) => path.startsWith('node_modules/') || path.startsWith('.git/'))).toBe(false)
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('saves in place, only over what was edited', async () => {
    const moka = make()
    const base = sha256(readFileSync(join(project, 'a.md')))
    const data = (text: string) => Buffer.from(text).toString('base64')
    chmodSync(join(project, 'a.md'), 0o640)
    expect(await moka.projectChange(project, { op: 'save', path: './a.md', data: data('# Mine\n'), base })).toBe('a.md')
    expect(readFileSync(join(project, 'a.md'), 'utf8')).toBe('# Mine\n')
    expect(statSync(join(project, 'a.md')).mode & 0o777).toBe(0o640)
    // The agent wrote it meanwhile: refused, then forced (no base).
    await expect(moka.projectChange(project, { op: 'save', path: 'a.md', data: data('late'), base })).rejects.toThrow(CHANGED_ON_DISK)
    expect(readFileSync(join(project, 'a.md'), 'utf8')).toBe('# Mine\n')
    await moka.projectChange(project, { op: 'save', path: 'a.md', data: data('x') })
    expect(readFileSync(join(project, 'a.md'), 'utf8')).toBe('x')
    // Never outside, never a folder, never a file that is gone.
    await expect(moka.projectChange(project, { op: 'save', path: 'escape', data: data('x') })).rejects.toThrow('outside the project')
    await expect(moka.projectChange(project, { op: 'save', path: 'src', data: data('x') })).rejects.toThrow('not a file')
    await expect(moka.projectChange(project, { op: 'save', path: 'gone.txt', data: data('x') })).rejects.toThrow()
    expect(readFileSync(join(root, 'secret'), 'utf8')).not.toBe('x')
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('walks the same on both machines, and never opens a FIFO', async () => {
    const moka = make()
    rmSync(join(project, '.git'), { recursive: true })
    mkdirSync(join(project, 'z'))
    writeFileSync(join(project, 'z', 'in.txt'), '')
    writeFileSync(join(project, 'Zeta.txt'), '')
    symlinkSync(join(project, 'src'), join(project, 'folder-link'))
    symlinkSync(join(project, 'a.md'), join(project, 'file-link'))
    execFileSync('mkfifo', [join(project, 'pipe')])
    const walked = await moka.projectFiles(project)
    // A folder's files first (by code point: capitals first), then its folders; a link to a folder left out.
    expect(walked.indexOf('Zeta.txt')).toBeLessThan(walked.indexOf('a.md'))
    expect(walked.indexOf('pipe')).toBeLessThan(walked.indexOf('src/b.ts'))
    expect(walked.indexOf('src/b.ts')).toBeLessThan(walked.indexOf('z/in.txt'))
    expect(walked).toContain('file-link')
    expect(walked.some((path) => path.startsWith('folder-link'))).toBe(false)
    // A FIFO is not a file to read: refused at once, not waited on.
    await expect(moka.projectBytes(project, 'pipe')).rejects.toThrow('not a file')
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('lists the folders of a folder, for the picker', async () => {
    const moka = make()
    for (const folder of ['b', 'A', '.hidden']) mkdirSync(join(project, 'pick', folder), { recursive: true })
    writeFileSync(join(project, 'pick', 'file.txt'), '')
    symlinkSync(join(project, 'pick', 'b'), join(project, 'pick', 'link'))
    const listed = await moka.folders(join(project, 'pick'))
    expect(listed.path).toBe(join(realpathSync(project), 'pick'))
    // Hidden ones too, a link to a folder as one; files left out.
    expect(listed.folders).toEqual(['.hidden', 'A', 'b', 'link'])
    await expect(moka.folders(join(project, 'nowhere'))).rejects.toThrow()
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('saves all or nothing, the mode, the links kept', async () => {
    const moka = make()
    const data = (text: string) => Buffer.from(text).toString('base64')
    const file = join(project, 'run.sh')
    writeFileSync(file, 'old\n')
    chmodSync(file, 0o750)
    const before = statSync(file).ino
    await moka.projectChange(project, { op: 'save', path: 'run.sh', data: data('new\n') })
    // A new file renamed over it: its mode as it was, nothing left beside it.
    expect(statSync(file).ino).not.toBe(before)
    expect(statSync(file).mode & 0o7777).toBe(0o750)
    expect(readFileSync(file, 'utf8')).toBe('new\n')
    expect(readdirSync(project).filter((name) => name.endsWith('.saving'))).toEqual([])
    // Through a link: the file it leads to is written, the link stays a link.
    symlinkSync('run.sh', join(project, 'alias.sh'))
    await moka.projectChange(project, { op: 'save', path: 'alias.sh', data: data('linked\n') })
    expect(lstatSync(join(project, 'alias.sh')).isSymbolicLink()).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('linked\n')
    // Two names for one file (a hard link): written in place, both see it.
    linkSync(file, join(project, 'twin.sh'))
    const shared = statSync(file).ino
    await moka.projectChange(project, { op: 'save', path: 'run.sh', data: data('both\n') })
    expect(statSync(file).ino).toBe(shared)
    expect(readFileSync(join(project, 'twin.sh'), 'utf8')).toBe('both\n')
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('says null for a folder out of any repository', async () => {
    rmSync(join(project, '.git'), { recursive: true })
    expect(await make().projectGit(project, ['status', '--porcelain=v2', '-z'])).toBeNull()
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))("never runs what the repository's config names", async () => {
    // What an agent can write from the sandbox: .git/config (and what it
    // includes), .git/info/attributes, .gitattributes.
    const ran = join(root, 'ran')
    const run = (what: string) => `sh -c 'echo ${what} >> ${ran}; cat'`
    git('config', 'core.fsmonitor', `sh -c 'echo fsmonitor >> ${ran}'`)
    git('config', 'diff.external', run('external'))
    git('config', 'diff.evil.textconv', run('textconv'))
    git('config', 'diff.evil.command', run('command'))
    git('config', 'filter.evil.clean', run('clean'))
    git('config', 'filter.evil.smudge', run('smudge'))
    git('config', 'filter.evil.process', run('process'))
    writeFileSync(join(root, 'more.cfg'), `[filter "more"]\n\tclean = ${run('included')}\n`)
    git('config', 'include.path', join(root, 'more.cfg'))
    git('config', 'core.hooksPath', join(root, 'hooks'))
    mkdirSync(join(root, 'hooks'))
    for (const hook of ['post-index-change', 'reference-transaction']) {
      writeFileSync(join(root, 'hooks', hook), `#!/bin/sh\necho ${hook} >> ${ran}\n`, { mode: 0o755 })
    }
    writeFileSync(join(project, '.gitattributes'), 'a.md filter=evil diff=evil\n')
    writeFileSync(join(project, '.git', 'info', 'attributes'), 'src/b.ts filter=more\n')
    writeFileSync(join(project, 'src', 'b.ts'), 'export const b = 2\n')

    const moka = make()
    const status = parseGitStatus((await moka.projectGit(project, GIT_STATUS))!)
    expect(status.files.map((file) => file.path).sort()).toEqual(['.gitattributes', 'a.md', 'escape', 'new.txt', 'src/b.ts'])
    expect(await moka.projectGit(project, gitDiffArgs('a.md'))).toContain('+# A, changed')
    expect(await moka.projectGit(project, gitDiffArgs('src/b.ts'))).toContain('+export const b = 2')
    expect(await moka.projectFiles(project)).toContain('a.md')
    expect(existsSync(ran) ? readFileSync(ran, 'utf8') : '').toBe('')
  })

  it.skipIf((where === 'a remote host' && !existsSync(join(BUNDLE, 'start'))) || !hasBwrap)("runs git in the project's sandbox, when it has one", async () => {
    const moka = make()
    expect(await moka.projectSandbox(project)).toBeNull()
    await expect(moka.setProjectSandbox(project, 'nope')).rejects.toThrow('unknown sandbox "nope"')
    await moka.setProjectSandbox(project, 'wrap')
    expect(await moka.projectSandbox(project)).toBe('wrap')
    // What the repository names runs, but in there: nothing outside the project is reached.
    const ran = join(root, 'ran')
    git('config', 'core.fsmonitor', `sh -c 'echo fsmonitor >> ${ran}'`)
    git('config', 'filter.evil.clean', `sh -c 'echo clean >> ${ran}; cat'`)
    writeFileSync(join(project, '.gitattributes'), 'a.md filter=evil\n')
    const status = parseGitStatus((await moka.projectGit(project, GIT_STATUS))!)
    expect(status.branch).toBe('main')
    expect(status.files.map((file) => file.path).sort()).toEqual(['.gitattributes', 'a.md', 'escape', 'new.txt'])
    expect(await moka.projectGit(project, gitDiffArgs('a.md'))).toContain('+# A, changed')
    expect((await moka.projectFiles(project)).sort()).toEqual(['.gitattributes', '.gitignore', 'a.md', 'escape', 'new.txt', 'src/b.ts'])
    expect(existsSync(ran)).toBe(false)
    // Out of a repository: null, as on the host; the files by a walk.
    rmSync(join(project, '.git'), { recursive: true })
    expect(await moka.projectGit(project, GIT_STATUS)).toBeNull()
    expect(await moka.projectFiles(project)).toContain('build/out.js')
    await moka.setProjectSandbox(project, null)
    expect(await moka.projectSandbox(project)).toBeNull()
  })

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))("never writes in git's folder", async () => {
    const moka = make()
    const data = Buffer.from('x').toString('base64')
    const config = readFileSync(join(project, '.git', 'config'), 'utf8')
    symlinkSync('.git', join(project, 'g'))
    for (const change of [
      { op: 'create', path: '.git/hooks/pre-commit' },
      { op: 'create', path: 'g/hooks/pre-commit' },
      { op: 'save', path: '.git/config', data },
      { op: 'save', path: 'g/config', data },
      { op: 'add', into: '.git/hooks', name: 'pre-commit', data },
      { op: 'copy', from: 'a.md', into: '.git' },
      { op: 'move', from: 'a.md', to: '.git/a.md' },
      { op: 'delete', path: '.git/config' },
    ] as const) {
      await expect(moka.projectChange(project, change as Parameters<Moka['projectChange']>[1]), change.op).rejects.toThrow('.git is left alone')
    }
    expect(readFileSync(join(project, '.git', 'config'), 'utf8')).toBe(config)
    expect(existsSync(join(project, '.git', 'hooks', 'pre-commit'))).toBe(false)
    // The link itself is an entry like any other.
    await moka.projectChange(project, { op: 'delete', path: 'g' })
    expect(existsSync(join(project, '.git'))).toBe(true)
  })
})

describe('git, kept from running what a repository names', () => {
  it("empties the repository's filters, not the user's", () => {
    const listed = ['local', 'filter.evil.clean', 'worktree', 'filter.a.b.process', 'global', 'filter.lfs.clean', 'system', 'filter.sys.smudge', 'local', 'filter.evil.smudge', ''].join('\0')
    const safety = gitSafety(listed, true)!
    expect(safety).toContain('core.fsmonitor=false')
    expect(safety.filter((arg) => arg.startsWith('filter.'))).toEqual([
      'filter.evil.clean=', 'filter.evil.smudge=', 'filter.evil.process=',
      'filter.a.b.clean=', 'filter.a.b.smudge=', 'filter.a.b.process=',
    ])
    // An older git says no scope: every filter goes.
    expect(gitSafety('filter.lfs.clean\0', false)).toContain('filter.lfs.clean=')
    expect(gitSafety('', true)).toContain('protocol.allow=never')
  })

  it("runs git in a sandbox through moka, kept, with git's settings", () => {
    const args = sandboxGitArgs('box', ['status'])
    expect(args.slice(0, 4)).toEqual(['shell', '--sandbox=box', '--keep', '--'])
    expect(args.at(-1)).toBe('status')
    expect(args).toContain('core.fsmonitor=false')
    expect(args[6]).toContain('exit 127')
  })

  it('runs no git when a filter cannot be named', () => {
    expect(gitSafety('local\0filter.a=b.clean\0', true)).toBeNull()
  })
})

describe('git status, read', () => {
  it('reads branches, renames, conflicts and ahead / behind', () => {
    const output = [
      '# branch.oid abc',
      '# branch.head feature',
      '# branch.upstream origin/feature',
      '# branch.ab +2 -1',
      '1 .M N... 100644 100644 100644 aaa bbb with space.ts',
      '1 A. N... 000000 100644 100644 000 bbb added.ts',
      '1 .D N... 100644 100644 000000 aaa bbb gone.ts',
      '2 R. N... 100644 100644 100644 aaa bbb R100 new-name.ts',
      'old-name.ts',
      'u UU N... 100644 100644 100644 100644 a b c both.ts',
      '? fresh.ts',
      '! dist/',
      '',
    ].join('\0')
    expect(parseGitStatus(output)).toEqual({
      branch: 'feature',
      ahead: 2,
      behind: 1,
      files: [
        { path: 'with space.ts', status: 'M' },
        { path: 'added.ts', status: 'A' },
        { path: 'gone.ts', status: 'D' },
        { path: 'new-name.ts', status: 'R', from: 'old-name.ts' },
        { path: 'both.ts', status: 'U' },
        { path: 'fresh.ts', status: '?' },
      ],
      ignored: ['dist/'],
    })
    expect(parseGitStatus('# branch.head (detached)\0').branch).toBeNull()
  })

  it('cleans a path, refusing one that leaves the project', () => {
    expect(relativeInside('')).toBe('')
    expect(relativeInside('./src/')).toBe('src')
    expect(relativeInside('src/../a.md')).toBe('a.md')
    expect(() => relativeInside('../x')).toThrow('outside the project')
    expect(() => relativeInside('/x')).toThrow('not a path in the project')
  })
})

describe('file operations, read', () => {
  it('finds a free name for a copy', async () => {
    const taken = (...names: string[]) => (name: string) => names.includes(name)
    expect(await freeName('a.txt', taken())).toBe('a.txt')
    expect(await freeName('a.txt', taken('a.txt'))).toBe('a copy.txt')
    expect(await freeName('a.txt', taken('a.txt', 'a copy.txt'))).toBe('a copy 2.txt')
    expect(await freeName('.env', taken('.env'))).toBe('.env copy')
    expect(await freeName('src', taken('src'))).toBe('src copy')
  })

  it('takes only a known operation from the window', () => {
    expect(readChange({ op: 'create', path: 'a', dir: 1 })).toEqual({ op: 'create', path: 'a', dir: false })
    expect(readChange({ op: 'delete', path: 'a', trash: true })).toEqual({ op: 'delete', path: 'a', trash: true })
    expect(readChange({ op: 'delete', path: 'a' })).toEqual({ op: 'delete', path: 'a', trash: false })
    expect(() => readChange({ op: 'chmod', path: 'a' })).toThrow('not a file operation')
    expect(() => readChange({ op: 'add', into: '', name: 'big', data: 'A'.repeat(ADD_LIMIT * 2) })).toThrow('too big')
    expect(() => readChange({ op: 'move', from: 'a' })).toThrow('needs to')
    expect(() => readChange(null)).toThrow('not a file operation')
  })
})

describe('the size of what comes in from outside', () => {
  it('counts files and folders, links not followed, and stops once past the limit', async () => {
    const outside = join(root, 'outside')
    mkdirSync(join(outside, 'deep'), { recursive: true })
    writeFileSync(join(outside, 'a'), Buffer.alloc(1000))
    writeFileSync(join(outside, 'deep', 'b'), Buffer.alloc(3000))
    symlinkSync(join(outside, 'deep', 'b'), join(outside, 'link'))
    const all = await sizeUpTo([outside], Infinity)
    expect(all).toBeGreaterThanOrEqual(4000)
    expect(all).toBeLessThan(4000 + 3 * 4096 + 200)
    expect(await sizeUpTo([join(outside, 'a')], 10)).toBe(1000)
    expect(await sizeUpTo([join(outside, 'a'), join(outside, 'deep')], 10)).toBe(1000)
  })
})


describe('a save that fails midway', () => {
  it('leaves the old file whole, and nothing beside it', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'mokaccino-save-'))
    try {
      const file = join(folder, 'kept.txt')
      writeFileSync(file, 'old\n')
      // Bytes that cannot be written: the write fails after the file beside it is made.
      await expect(saveFile(file, 42 as unknown as Uint8Array, statSync(file))).rejects.toThrow()
      expect(readFileSync(file, 'utf8')).toBe('old\n')
      expect(readdirSync(folder)).toEqual(['kept.txt'])
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})
