/**
 * The window's size and place, kept between runs (`window.json` in
 * mokaccino's state folder), as VS Code does. The first time: most of the
 * screen. A saved place on no screen any more (a monitor unplugged) is
 * dropped, the size kept.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface WindowState {
  width: number
  height: number
  x?: number
  y?: number
  maximized?: boolean
}

/** The smallest window kept or made. */
export const MIN = { width: 800, height: 560 }

/** The first window: 85 % of the screen's work area, at most 1800 × 1120, centered. */
export function firstBounds(area: Rect): WindowState {
  const width = Math.round(Math.min(1800, area.width * 0.85))
  const height = Math.round(Math.min(1120, area.height * 0.85))
  return { width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2) }
}

/** The bounds to open with: the saved ones fitted to the screens there are now, else the first ones. */
export function windowBounds(saved: WindowState | undefined, areas: Rect[], primary: Rect): WindowState {
  if (!saved || !(saved.width > 0) || !(saved.height > 0)) return firstBounds(primary)
  const width = Math.max(MIN.width, Math.round(saved.width))
  const height = Math.max(MIN.height, Math.round(saved.height))
  const placed = typeof saved.x === 'number' && typeof saved.y === 'number'
  // On a screen still: its title bar (the top 40 px) at least partly on one.
  const onScreen =
    placed &&
    areas.some(
      (area) =>
        saved.x! < area.x + area.width - 40 &&
        saved.x! + width > area.x + 40 &&
        saved.y! >= area.y - 10 &&
        saved.y! < area.y + area.height - 40,
    )
  const fitted = {
    width: Math.min(width, Math.max(MIN.width, primary.width)),
    height: Math.min(height, Math.max(MIN.height, primary.height)),
  }
  if (onScreen) return { width, height, x: saved.x, y: saved.y, maximized: !!saved.maximized }
  return {
    ...fitted,
    x: primary.x + Math.round((primary.width - fitted.width) / 2),
    y: primary.y + Math.round((primary.height - fitted.height) / 2),
    maximized: !!saved.maximized,
  }
}

export function readWindowState(folder: string): WindowState | undefined {
  try {
    return JSON.parse(readFileSync(join(folder, 'window.json'), 'utf8')) as WindowState
  } catch {
    return undefined
  }
}

export function writeWindowState(folder: string, state: WindowState): void {
  try {
    writeFileSync(join(folder, 'window.json'), JSON.stringify(state) + '\n')
  } catch {
    // Not kept this time: the next run opens as the first.
  }
}
