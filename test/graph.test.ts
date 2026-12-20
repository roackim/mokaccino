import { describe, expect, it } from 'vitest'
import { layoutGraph, type GraphNode, type GraphRow } from '../src/shared/graph'

const node = (hash: string, ...parents: string[]): GraphNode => ({ hash, parents })
/** A row, drawn small: its lane, then its lines top and bottom as `from>to`. */
const drawn = (row: GraphRow) =>
  `${row.lane} ${row.top.map((line) => `${line.from}>${line.to}`).join(',')} | ${row.bottom.map((line) => `${line.from}>${line.to}`).join(',')}`

describe('the history lanes', () => {
  it('keeps a line of commits in one lane', () => {
    const rows = layoutGraph([node('c', 'b'), node('b', 'a'), node('a')])
    expect(rows.map(drawn)).toEqual(['0  | 0>0', '0 0>0 | 0>0', '0 0>0 | '])
    expect(new Set(rows.map((row) => row.color)).size).toBe(1)
    expect(rows.map((row) => row.width)).toEqual([1, 1, 1])
  })

  it('opens a lane for a merged branch, and closes it where the branch started', () => {
    // m merges f into main; f and b both come from a.
    const rows = layoutGraph([node('m', 'b', 'f'), node('f', 'a'), node('b', 'a'), node('a')])
    expect(rows.map(drawn)).toEqual([
      '0  | 0>0,0>1', // m: its first parent below, the branch to the right
      '1 0>0,1>1 | 0>0,1>1', // f, in the branch's lane
      '0 0>0,1>1 | 0>0,1>1', // b: both lanes now wait for a
      '0 0>0,1>0 | ', // a: the branch's lane ends in it
    ])
    expect(rows[1]!.color).not.toBe(rows[0]!.color)
  })

  it('gives two branch tips lanes of their own', () => {
    const rows = layoutGraph([node('x', 'a'), node('y', 'a'), node('a')])
    expect(rows.map(drawn)).toEqual(['0  | 0>0', '1 0>0 | 0>0,1>1', '0 0>0,1>0 | '])
  })

  it('joins a merge parent already waited for, and draws an octopus', () => {
    const rows = layoutGraph([node('o', 'a', 'b', 'c'), node('c', 'a'), node('b', 'a'), node('a')])
    expect(rows[0]!.bottom.map((line) => `${line.from}>${line.to}`)).toEqual(['0>0', '0>1', '0>2'])
    // c's first parent, a, is waited for in lane 0 too: the lanes meet at a, not before.
    expect(drawn(rows[1]!)).toBe('2 0>0,1>1,2>2 | 0>0,1>1,2>2')
    expect(rows.at(-1)!.top.every((line) => line.to === 0)).toBe(true)
  })

  it('keeps an occupied lane vertical when a merge joins it', () => {
    const rows = layoutGraph([node('x', 'b'), node('m', 'a', 'b'), node('b', 'a'), node('a')])
    expect(rows[1]!.bottom).toEqual(
      expect.arrayContaining([
        { from: 0, to: 0, color: 0 },
        { from: 1, to: 0, color: 0 },
      ]),
    )
  })

  it('leaves a lane open toward a parent not loaded yet (the next page)', () => {
    const rows = layoutGraph([node('b', 'a')])
    expect(drawn(rows[0]!)).toBe('0  | 0>0')
  })

  it('reuses a freed lane for the next tip, keeping the lanes in place', () => {
    const rows = layoutGraph([node('m', 'a', 'f'), node('f', 'a'), node('a'), node('z')])
    expect(rows.map((row) => row.lane)).toEqual([0, 1, 0, 0])
    expect(rows.map((row) => row.width)).toEqual([2, 2, 2, 1])
  })
})
