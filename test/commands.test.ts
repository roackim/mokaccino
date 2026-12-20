import { describe, expect, it } from 'vitest'
import { commandScore, rankCommands, type Command } from '../src/renderer/src/commands'

const command = (id: string, group: string, label: string, extra: Partial<Command> = {}): Command => ({ id, group, label, run: () => {}, ...extra })

const COMMANDS = [
  command('panel.files', 'Panel', 'Files'),
  command('terminal.new', 'Terminal', 'New terminal'),
  command('tour', 'Help', 'Start the tour', { also: 'tutorial guide' }),
  command('settings.servers', 'Settings', 'Servers'),
  command('session.stop', 'Session', 'Stop the turn', { when: () => false }),
]
const ids = (query: string, recent?: string[]) => rankCommands(COMMANDS, query, recent).map((one) => one.id)

describe('commands', () => {
  it('finds words by their start, then inside, then letters in order', () => {
    expect(commandScore('Terminal New terminal', 'new')).toBeGreaterThan(commandScore('Terminal New terminal', 'erm')!)
    expect(commandScore('Terminal New terminal', 'erm')).toBeGreaterThan(commandScore('Terminal New terminal', 'ntrm')!)
    expect(commandScore('Terminal New terminal', 'xyz')).toBeNull()
    // Letters strewn anywhere are no match.
    expect(commandScore('Settings Sidebar and home', 'term')).toBeNull()
    // Every word must be found.
    expect(commandScore('Panel Files', 'panel tour')).toBeNull()
  })

  it('ranks what can run, by its group and label or its other words', () => {
    expect(ids('files')[0]).toBe('panel.files')
    expect(ids('tuto')).toEqual(['tour'])
    expect(ids('set serv')).toEqual(['settings.servers'])
    // One that cannot run now: still found, after those that can.
    expect(ids('stop')).toEqual(['session.stop'])
    expect(ids('s').at(-1)).toBe('session.stop')
  })

  it('matches queries spanning the group, label, and other words', () => {
    const commands = [
      command('session.new', 'Session', 'New session', { also: 'chat' }),
      command('git.history', 'Git', 'History', { also: 'log commits' }),
    ]
    expect(rankCommands(commands, 'new chat').map((one) => one.id)).toEqual(['session.new'])
    expect(rankCommands(commands, 'git log').map((one) => one.id)).toEqual(['git.history'])
  })

  it('checks whether each command can run only once', () => {
    let calls = 0
    const commands = [
      command('yes', 'Group', 'Yes', {
        when: () => {
          calls++
          return true
        },
      }),
      command('no', 'Group', 'No', {
        when: () => {
          calls++
          return false
        },
      }),
    ]
    rankCommands(commands, '')
    expect(calls).toBe(2)
  })

  it('lists the ones used last first when nothing is typed', () => {
    expect(ids('')).toEqual(['panel.files', 'terminal.new', 'tour', 'settings.servers', 'session.stop'])
    expect(ids('', ['tour', 'settings.servers'])).toEqual(['tour', 'settings.servers', 'panel.files', 'terminal.new', 'session.stop'])
  })
})
