/**
 * A project's files, read for the workspace: the same answers on this
 * machine and on a remote host (through the fake ssh), never outside the
 * project's folder.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Moka } from '../src/core/moka'
import { gitDiffArgs, parseGitStatus, READ_LIMIT, relativeInside } from '../src/core/project-files'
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

const machines: [string, () => Moka][] = [
  ['this machine', () => new Moka()],
  [
    'a remote host',
    () => {
      const moka = new RemoteMoka({ host: 'buddy', bundle: BUNDLE, ssh: SSH, env: { ...process.env, FAKE_SSH_HOME: join(root, 'host-home') } })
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

  it.skipIf(where === 'a remote host' && !existsSync(join(BUNDLE, 'start')))('says null for a folder out of any repository', async () => {
    rmSync(join(project, '.git'), { recursive: true })
    expect(await make().projectGit(project, ['status', '--porcelain=v2', '-z'])).toBeNull()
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
