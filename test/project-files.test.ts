/** A project's files, the parts that need no machine: git's safety and status, paths, sizes, saving. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  ADD_LIMIT,
  commitArgs,
  comparedArgs,
  comparisonArgs,
  freeName,
  GIT_STATUS,
  historyArgs,
  localBring,
  localChange,
  localGit,
  parseComparison,
  parseGitStatus,
  readChange,
  relativeInside,
  safeGitConfig,
  saveFile,
  sizeUpTo,
} from '../src/core/project-files'
import { Moka } from '../src/core/moka'
import { WORKTREE } from '../src/shared'

describe('git, kept from running what a repository names', () => {
  it('keeps only safe format and upstream tracking keys from .git/config', () => {
    const raw = `
[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = true
\tworktree = /home/user/.ssh
\tfsmonitor = sh -c pwn
\thooksPath = /tmp/hooks
\tattributesFile = /tmp/attrs
[extensions]
\tobjectformat = sha256
\tworktreeConfig = true
[branch "main"]
\tremote = origin
\tmerge = refs/heads/main
[remote "origin"]
\turl = ext::sh -c pwn
\tfetch = +refs/heads/*:refs/remotes/origin/*
[filter "evil"]
\tclean = sh -c pwn
\tsmudge = sh -c pwn
\tprocess = sh -c pwn
[diff]
\texternal = sh -c pwn
[include]
\tpath = /dev/zero
`
    const filtered = safeGitConfig(raw)
    expect(filtered).toContain('repositoryformatversion = 0')
    expect(filtered).toContain('filemode = true')
    expect(filtered).toContain('objectformat = sha256')
    expect(filtered).toContain('[branch "main"]')
    expect(filtered).toContain('remote = origin')
    expect(filtered).toContain('merge = refs/heads/main')
    expect(filtered).toContain('[remote "origin"]')
    expect(filtered).toContain('fetch = +refs/heads/*:refs/remotes/origin/*')
    expect(filtered).toContain('bare = false')
    for (const forbidden of ['bare = true', 'worktree', 'fsmonitor', 'hooksPath', 'attributesFile', 'worktreeConfig', 'url =', 'filter', 'diff', 'include', '/dev/zero', 'pwn']) {
      expect(filtered).not.toContain(forbidden)
    }
  })

  it("reads a repository whose config names commands without running one (a sandboxed agent can write it)", async () => {
    const root = mkdtempSync(join(tmpdir(), 'mokaccino-git-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    const repo = join(root, 'repo')
    const ran = join(root, 'ran')
    // Each trap leaves its name in `ran` when git runs it.
    const trap = (name: string) => {
      const script = join(root, `${name}.sh`)
      writeFileSync(script, `#!/bin/sh\necho ${name} >> '${ran}'\ncat\n`, { mode: 0o755 })
      return script
    }
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } })
    mkdirSync(repo)
    git('init', '-q')
    git('config', 'user.name', 'a')
    git('config', 'user.email', 'a@b')
    writeFileSync(join(repo, 'a.txt'), 'one\n')
    git('add', '.')
    git('commit', '-q', '-m', 'first', '-m', 'its body')
    writeFileSync(join(repo, 'a.txt'), 'two\n')
    git('commit', '-q', '-am', 'second')
    // Then the traps, as an agent would set them (including an include pointing at /dev/zero).
    writeFileSync(join(repo, '.gitattributes'), '*.txt filter=evil diff=evil\n')
    for (const [key, value] of [
      ['core.fsmonitor', trap('fsmonitor')],
      ['filter.evil.clean', trap('clean')],
      ['filter.evil.smudge', trap('smudge')],
      ['diff.external', trap('external')],
      ['diff.evil.textconv', trap('textconv')],
      ['core.pager', trap('pager')],
      ['core.hooksPath', join(root, 'hooks')],
      ['include.path', '/dev/zero'],
    ]) git('config', key!, value!)
    writeFileSync(join(repo, 'a.txt'), 'three\n')
    // What the workspace runs: status, the history, a commit, its files and a diff, against the files on disk too.
    const [head, first] = (await localGit(repo, ['rev-parse', 'HEAD', 'HEAD~1']))!.trim().split('\n') as [string, string]
    const outputs = [
      await localGit(repo, GIT_STATUS),
      await localGit(repo, historyArgs(0, 10, true)),
      await localGit(repo, commitArgs(head)),
      ...(await Promise.all(comparisonArgs(first, head).map((args) => localGit(repo, args)))),
      ...(await Promise.all(comparisonArgs(head, WORKTREE).map((args) => localGit(repo, args)))),
      await localGit(repo, comparedArgs(first, head, 'a.txt')),
      await localGit(repo, comparedArgs(head, WORKTREE, 'a.txt')),
    ]
    expect(outputs.every((output) => output !== null)).toBe(true)
    expect(outputs.at(-1)).toContain('+three')
    expect(existsSync(ran) ? readFileSync(ran, 'utf8') : '').toBe('')
  })

  it('blocks core.worktree and spoofed gitdir escapes while still supporting real git worktrees', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mokaccino-git-escape-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    const outside = join(root, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'secret.txt'), 'top-secret\n')

    const repo = join(root, 'repo')
    mkdirSync(repo)
    const git = (cwd: string, ...args: string[]) =>
      execFileSync('git', ['-C', cwd, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } })
    git(repo, 'init', '-q')
    git(repo, 'config', 'user.name', 'a')
    git(repo, 'config', 'user.email', 'a@b')
    writeFileSync(join(repo, 'ok.txt'), 'hello\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'init')

    // 1. core.worktree pointing outside the project is ignored; only repo's own files are seen.
    git(repo, 'config', 'core.worktree', outside)
    const status = parseGitStatus((await localGit(repo, GIT_STATUS))!)
    expect(status.files.map((file) => file.path)).not.toContain('secret.txt')
    git(repo, 'config', '--unset', 'core.worktree')

    // 2. A spoofed .git file pointing at another host repository is refused.
    const spoofedFile = join(root, 'spoofed-file')
    mkdirSync(spoofedFile)
    writeFileSync(join(spoofedFile, '.git'), `gitdir: ${join(repo, '.git')}\n`)
    expect(await localGit(spoofedFile, GIT_STATUS)).toBeNull()

    // 3. A symlinked .git pointing at another host repository is refused.
    const spoofedLink = join(root, 'spoofed-link')
    mkdirSync(spoofedLink)
    symlinkSync(join(repo, '.git'), join(spoofedLink, '.git'))
    expect(await localGit(spoofedLink, GIT_STATUS)).toBeNull()

    // 4. A legitimate git worktree (bidirectional gitdir linkage) still works.
    const wt = join(root, 'worktree')
    git(repo, 'worktree', 'add', '-q', '-b', 'wt-branch', wt)
    writeFileSync(join(wt, 'wt.txt'), 'worktree file\n')
    const wtStatus = parseGitStatus((await localGit(wt, GIT_STATUS))!)
    expect(wtStatus.branch).toBe('wt-branch')
    expect(wtStatus.files.map((file) => file.path)).toContain('wt.txt')
  })

  it("uses moka's environment to find git", async () => {
    const root = mkdtempSync(join(tmpdir(), 'mokaccino-git-path-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    const bin = join(root, 'bin')
    const project = join(root, 'project')
    mkdirSync(bin)
    mkdirSync(join(project, '.git'), { recursive: true })
    writeFileSync(join(project, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    writeFileSync(
      join(bin, 'git'),
      `#!/bin/sh
case "$*" in
  *ls-files*) printf 'a.txt\\0' ;;
  *) printf '%s' "$FROM_LOGIN" ;;
esac
`,
      { mode: 0o755 },
    )
    const moka = new Moka({ env: { PATH: bin, FROM_LOGIN: 'login-path' } })
    expect(await moka.projectGit(project, ['rev-parse', 'HEAD'])).toBe('login-path')
    expect(await moka.projectFiles(project)).toEqual(['a.txt'])
  })

  it('keeps tabs in a compared filename', () => {
    expect(parseComparison('3\t4\tdir/a\tb.txt\0', 'M\0dir/a\tb.txt\0')).toEqual([
      { path: 'dir/a\tb.txt', status: 'M', added: 3, removed: 4 },
    ])
  })

  it('refuses the worktree for commit-only reads', () => {
    expect(() => commitArgs(WORKTREE)).toThrow('not a commit')
    expect(() => comparisonArgs(null, WORKTREE)).toThrow('not a commit')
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

describe('file operations on this machine', () => {
  it('refuses to bring a folder into itself, including through a link', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mokaccino-bring-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    const project = join(root, 'project')
    const source = join(project, 'folder')
    mkdirSync(join(source, 'inside'), { recursive: true })
    const link = join(root, 'link')
    symlinkSync(source, link)
    await expect(localBring(project, 'folder', source)).rejects.toThrow('itself')
    await expect(localBring(project, 'folder/inside', source)).rejects.toThrow('itself')
    await expect(localBring(project, 'folder', link)).rejects.toThrow('itself')
  })

  it('rejects dot names when adding in a nested folder', async () => {
    const project = mkdtempSync(join(tmpdir(), 'mokaccino-add-'))
    onTestFinished(() => rmSync(project, { recursive: true, force: true }))
    mkdirSync(join(project, 'src', 'deep'), { recursive: true })
    for (const name of ['', '.', '..']) {
      await expect(localChange(project, { op: 'add', into: 'src/deep', name, data: '' })).rejects.toThrow('not a name')
    }
  })
})

describe('the size of what comes in from outside', () => {
  it('counts files and folders, links not followed, and stops once past the limit', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mokaccino-size-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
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
