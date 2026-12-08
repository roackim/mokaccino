import { describe, expect, it } from 'vitest'
import { firstBounds, windowBounds } from '../src/main/window-state'

const screen = { x: 0, y: 0, width: 2560, height: 1400 }
const laptop = { x: 0, y: 0, width: 1366, height: 740 }

describe('the window', () => {
  it('opens on most of the screen the first time, centered', () => {
    expect(firstBounds(screen)).toEqual({ width: 1800, height: 1120, x: 380, y: 140 })
    expect(firstBounds(laptop)).toEqual({ width: 1161, height: 629, x: 103, y: 56 })
    expect(windowBounds(undefined, [screen], screen)).toEqual(firstBounds(screen))
  })

  it('opens as it was left, when that place is still on a screen', () => {
    const saved = { width: 1500, height: 900, x: 100, y: 50, maximized: true }
    expect(windowBounds(saved, [screen], screen)).toEqual(saved)
  })

  it('keeps the size but centers it when its screen is gone, fitted to the one there is', () => {
    const saved = { width: 2400, height: 1300, x: 3000, y: 100 }
    expect(windowBounds(saved, [laptop], laptop)).toEqual({ width: 1366, height: 740, x: 0, y: 0, maximized: false })
  })
})
