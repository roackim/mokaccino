/** The window's zoom steps: 10 % of 100 % each, whatever the zoom was. */
import { describe, expect, it } from 'vitest'
import { nextZoom } from '../src/main/zoom'

describe('zoom', () => {
  it('moves by 10 % of 100 %', () => {
    const ins = [1]
    for (let i = 0; i < 5; i++) ins.push(nextZoom(ins.at(-1)!, 1))
    expect(ins).toEqual([1, 1.1, 1.2, 1.3, 1.4, 1.5])
    const outs = [1]
    for (let i = 0; i < 3; i++) outs.push(nextZoom(outs.at(-1)!, -1))
    expect(outs).toEqual([1, 0.9, 0.8, 0.7])
  })

  it('goes to the next step from a zoom between steps', () => {
    expect(nextZoom(1.25, 1)).toBe(1.3)
    expect(nextZoom(1.25, -1)).toBe(1.2)
    expect(nextZoom(1.0999999, 1)).toBe(1.2)
  })

  it('stays between 50 % and 300 %', () => {
    expect(nextZoom(0.5, -1)).toBe(0.5)
    expect(nextZoom(3, 1)).toBe(3)
  })
})
