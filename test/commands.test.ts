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
    expect(ids('stop')).toEqual([])
  })

  it('lists the ones used last first when nothing is typed', () => {
    expect(ids('')).toEqual(['panel.files', 'terminal.new', 'tour', 'settings.servers'])
    expect(ids('', ['tour', 'settings.servers'])).toEqual(['tour', 'settings.servers', 'panel.files', 'terminal.new'])
  })
})
