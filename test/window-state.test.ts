import { describe, expect, it } from 'vitest'
import { tempFolder } from './temp'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { firstBounds, readWindowState, windowBounds, writeWindowState } from '../src/main/window-state'

const screen = { x: 1080, y: 0, width: 2560, height: 1400 }
const portrait = { x: 0, y: 0, width: 1080, height: 1920 }
const laptop = { x: 0, y: 0, width: 1366, height: 740 }

describe('the window', () => {
  it('opens on most of the widest screen the first time, centered', () => {
    expect(firstBounds(screen)).toEqual({ width: 2304, height: 1260, x: 1208, y: 70 })
    expect(firstBounds(laptop)).toEqual({ width: 1229, height: 666, x: 69, y: 37 })
    // A portrait screen listed first (or "primary") does not make it narrow.
    expect(windowBounds(undefined, [portrait, screen])).toEqual(firstBounds(screen))
  })

  it('uses a default work area when no displays are available', () => {
    const fallback = { x: 0, y: 0, width: 1280, height: 800 }
    expect(windowBounds(undefined, [])).toEqual(firstBounds(fallback))
    expect(windowBounds({ width: 2400, height: 1400, x: 20, y: 30 }, [])).toEqual({
      width: 1280,
      height: 800,
      x: 0,
      y: 0,
      maximized: false,
    })
  })

  it('opens as it was left, when that place is still on a screen', () => {
    const saved = { width: 2400, height: 1300, x: 1100, y: 50, maximized: true }
    expect(windowBounds(saved, [portrait, screen])).toEqual(saved)
  })

  it('fits an oversized saved window to the screen it is on', () => {
    const area = { x: 0, y: 0, width: 1366, height: 768 }
    expect(windowBounds({ width: 2400, height: 1400, x: 20, y: 30 }, [area])).toEqual({
      width: 1366,
      height: 768,
      x: 20,
      y: 30,
      maximized: false,
    })
  })

  it('ignores saved fields that are not finite numbers', () => {
    expect(windowBounds({ width: Infinity, height: 1400, x: 20, y: 30 }, [screen])).toEqual(firstBounds(screen))
    expect(windowBounds({ width: 1000, height: 800, x: NaN, y: 30 }, [screen])).toEqual({
      width: 1000,
      height: 800,
      x: 1860,
      y: 300,
      maximized: false,
    })
  })

  it('keeps the size but centers it when its screen is gone, fitted to the widest there is', () => {
    const saved = { width: 2400, height: 1300, x: 5000, y: 100 }
    expect(windowBounds(saved, [laptop])).toEqual({ width: 1366, height: 740, x: 0, y: 0, maximized: false })
    expect(windowBounds(saved, [portrait, screen])).toEqual({ width: 2400, height: 1300, x: 1160, y: 50, maximized: false })
  })

  it('forgets a size saved before this version (squeezed by Wayland)', () => {
    const folder = tempFolder('window')
    writeFileSync(join(folder, 'window.json'), '{"x":22,"y":19,"width":1672,"height":960}')
    expect(readWindowState(folder)).toBeUndefined()
    writeWindowState(folder, { width: 2000, height: 1200, x: 1200, y: 60, version: 1 })
    expect(readWindowState(folder)).toMatchObject({ version: 2, width: 2000, height: 1200, x: 1200, y: 60 })
  })

  it('is kept on a first run, before any session made the state folder', () => {
    const folder = join(tempFolder('window'), 'state', 'mokaccino')
    writeWindowState(folder, { width: 1500, height: 900, x: 10, y: 20 })
    expect(readWindowState(folder)).toMatchObject({ width: 1500, height: 900, x: 10, y: 20 })
  })
})
