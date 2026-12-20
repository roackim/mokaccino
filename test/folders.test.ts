import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { localFolders } from '../src/core/project-files'
import { matchFolders, splitTyped } from '../src/renderer/src/folders'

describe('the folder picker', () => {
  it('splits a typed path into the folder listed and a name started', () => {
    expect(splitTyped('')).toEqual({ dir: '~/', part: '' })
    expect(splitTyped('~')).toEqual({ dir: '~/', part: '' })
    expect(splitTyped('~/so')).toEqual({ dir: '~/', part: 'so' })
    expect(splitTyped('~/software/')).toEqual({ dir: '~/software/', part: '' })
    expect(splitTyped('/')).toEqual({ dir: '/', part: '' })
    expect(splitTyped('/ho')).toEqual({ dir: '/', part: 'ho' })
    expect(splitTyped('/home/me/mo')).toEqual({ dir: '/home/me/', part: 'mo' })
    // Relative: from the home.
    expect(splitTyped('software/mo')).toEqual({ dir: '~/software/', part: 'mo' })
  })

  it('keeps names starting with what is typed first, hidden ones once a dot is typed', () => {
    const folders = ['.cache', '.config', 'Documents', 'moka', 'mokaccino', 'promo']
    expect(matchFolders(folders, '')).toEqual(['Documents', 'moka', 'mokaccino', 'promo'])
    expect(matchFolders(folders, 'mo')).toEqual(['moka', 'mokaccino', 'promo'])
    expect(matchFolders(folders, 'doc')).toEqual(['Documents'])
    expect(matchFolders(folders, '.c')).toEqual(['.cache', '.config'])
  })
})

describe('local folders', () => {
  const made: string[] = []
  afterAll(() => Promise.all(made.map((path) => rm(path, { recursive: true, force: true }))))

  it('lists the folders of a folder, links to folders with them, resolved', async () => {
    const root = await mkdtemp(join(tmpdir(), 'folders-'))
    made.push(root)
    await mkdir(join(root, 'b'))
    await mkdir(join(root, 'a'))
    await writeFile(join(root, 'file.txt'), 'x')
    await symlink(join(root, 'a'), join(root, 'link'))
    await symlink(join(root, 'file.txt'), join(root, 'filelink'))
    const listed = await localFolders(root, '/nowhere')
    expect(listed.folders).toEqual(['a', 'b', 'link'])
    expect((await localFolders(join(root, 'link'), '/nowhere')).path).toBe(listed.path + '/a')
    expect((await localFolders('~/b', root)).path).toBe(listed.path + '/b')
    expect((await localFolders('~', root)).folders).toEqual(['a', 'b', 'link'])
  })

  it('says why a folder cannot be listed', async () => {
    const root = await mkdtemp(join(tmpdir(), 'folders-'))
    made.push(root)
    await writeFile(join(root, 'file.txt'), 'x')
    await expect(localFolders(join(root, 'none'), '/')).rejects.toThrow('no such folder')
    await expect(localFolders(join(root, 'file.txt'), '/')).rejects.toThrow('not a folder')
  })
})
