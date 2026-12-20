import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sshHosts } from '../src/core/remote'
import { tempFolder } from './temp'

function config(home: string, text: string): void {
  const ssh = join(home, '.ssh')
  mkdirSync(ssh, { recursive: true })
  writeFileSync(join(ssh, 'config'), text)
}

describe('ssh config hosts', () => {
  it('lists Host aliases, not HostName values or patterns', async () => {
    const home = tempFolder('ssh-hosts')
    config(
      home,
      `Host alpha beta
  HostName actual.example.com
Host *.example.com wild?card bang!host local
Host gamma
`,
    )
    expect(await sshHosts(home)).toEqual(['alpha', 'beta', 'gamma'])
  })

  it('follows plain, home, absolute and folder Includes, ignoring missing files and cycles', async () => {
    const home = tempFolder('ssh-hosts')
    const ssh = join(home, '.ssh')
    mkdirSync(join(ssh, 'conf.d'), { recursive: true })
    const absolute = join(home, 'absolute.conf')
    writeFileSync(absolute, 'Host absolute\n')
    writeFileSync(join(home, 'extra.conf'), 'Host home\n')
    writeFileSync(join(ssh, 'conf.d', 'a.conf'), 'Include config\nHost a\n')
    writeFileSync(join(ssh, 'conf.d', 'b.conf'), 'Host b\n')
    config(home, `Include conf.d/*
Include ~/extra.conf
Include ${absolute}
Include missing.conf
Host main
`)
    expect((await sshHosts(home)).sort()).toEqual(['a', 'absolute', 'b', 'home', 'main'])
  })

  it('is empty when there is no config', async () => {
    expect(await sshHosts(tempFolder('ssh-hosts'))).toEqual([])
  })
})
