/**
 * The window's size and place, kept between runs (`window.json` in
 * mokaccino's state folder), as VS Code does. The first time: most of the
 * widest screen. A saved place on no screen any more (a monitor unplugged)
 * is dropped, the size kept. The widest screen, not the "primary" one:
 * under Wayland Electron's primary can be any (a portrait one beside the
 * main one made a narrow window). mokaccino runs through XWayland
 * (`--ozone-platform=x11`: `npm run dev`, the menu entry), where the
 * window is placed where it is asked to be; under Wayland the compositor
 * places it, and squeezes it onto the screen it picks.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Bumped when what was saved before cannot be trusted: 2, the window
 * placed through XWayland (sizes saved under Wayland were the compositor's
 * squeeze onto a narrow screen).
 */
const STATE_VERSION = 2

export interface WindowState {
  version?: number
  width: number
  height: number
  x?: number
  y?: number
  maximized?: boolean
}

/** The smallest window kept or made. */
export const MIN = { width: 800, height: 560 }

/** The screen to size the window for: the widest. */
function widest(areas: Rect[]): Rect {
  return areas.reduce((best, area) => (area.width > best.width ? area : best))
}

/** The first window: 90 % of the screen's work area, at most 2400 × 1400, centered. */
export function firstBounds(area: Rect): WindowState {
  const width = Math.round(Math.min(2400, area.width * 0.9))
  const height = Math.round(Math.min(1400, area.height * 0.9))
  return { width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2) }
}

/** The bounds to open with: the saved ones fitted to the screens there are now, else the first ones. */
export function windowBounds(saved: WindowState | undefined, areas: Rect[]): WindowState {
  const primary = widest(areas)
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
    const state = JSON.parse(readFileSync(join(folder, 'window.json'), 'utf8')) as WindowState
    return state.version === STATE_VERSION ? state : undefined
  } catch {
    return undefined
  }
}

export function writeWindowState(folder: string, state: WindowState): void {
  try {
    // The state folder: made by the session store, unless no session was kept yet (a first run).
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'window.json'), JSON.stringify({ version: STATE_VERSION, ...state }) + '\n')
  } catch {
    // Not kept this time: the next run opens as the first.
  }
}
