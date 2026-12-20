/** mokaccino's own settings, their defaults and the palettes they pick from. */

import type { Attention } from './session'

/** A model's stable key in mokaccino's own settings. */
export const modelKey = (server: string, name: string): string => `${server}/${name}`

/** The tones a call can play (`chime.ts` has their notes). */
export const TONES = ['rise', 'tap', 'fall', 'bell', 'arpeggio', 'soft', 'none'] as const
export type Tone = (typeof TONES)[number]

/**
 * The accent colors to choose from, as they come (each can be adjusted, and
 * `custom` is the user's own). The defaults are the user's picks (2026-12-06);
 * orange (once "coffee"; its value the user's, 2026-12-10) is the default.
 */
export const ACCENTS = {
  green: '#57ff81',
  teal: '#3fd4c0',
  blue: '#5aa9ff',
  violet: '#906bff',
  pink: '#da2b76',
  orange: '#ffaf24',
  custom: '#9ab8ff',
} as const
export type Accent = keyof typeof ACCENTS

/** A color as mokaccino takes it (a role's, the accent's): `#rrggbb`, nothing more. */
export const isHex = (color: string): boolean => /^#[0-9a-f]{6}$/i.test(color)

/** moka's palette names (its built-in roles' colors, the terminal's) as mokaccino draws them. */
const PALETTE: Record<string, string> = { WARNING: ACCENTS.orange, SUCCESS: ACCENTS.green, ERROR: '#ff6464' }
/** The colors another role gets by default, by its name: the accents but agent's and chat's. */
const ROLE_COLORS = [ACCENTS.pink, ACCENTS.blue, ACCENTS.violet, ACCENTS.teal]

/**
 * A role's color as mokaccino shows it: its own `#rrggbb`; a moka palette
 * name (WARNING: agent's, SUCCESS: chat's) as the accent it is close to;
 * none, a color of its own all the same, the same each time for its name.
 * Every role is colored (the user, 2026-12-13).
 */
export function roleHex(name: string, color?: string | null): string {
  if (color && isHex(color)) return color.toLowerCase()
  const named = color && PALETTE[color.toUpperCase()]
  if (named) return named
  if (name === 'agent') return ACCENTS.orange
  if (name === 'chat') return ACCENTS.green
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return ROLE_COLORS[hash % ROLE_COLORS.length]!
}

/** Each accent's name, as the settings show it. */
export const ACCENT_NAMES: Record<Accent, string> = {
  green: 'Green',
  teal: 'Teal',
  blue: 'Blue',
  violet: 'Violet',
  pink: 'Pink',
  orange: 'Orange',
  custom: 'Your own',
}

/** The code highlighting themes to choose from (Shiki's names), all dark, with their labels. */
export const CODE_THEMES = {
  'vitesse-black': 'Vitesse Black',
  'github-dark': 'GitHub Dark',
  'one-dark-pro': 'One Dark Pro',
  'tokyo-night': 'Tokyo Night',
  'catppuccin-mocha': 'Catppuccin Mocha',
} as const
export type CodeTheme = keyof typeof CODE_THEMES

/**
 * A terminal's colors as they come (`terminalColors` changes any of them):
 * mokaccino's own (STYLE.md), as the 16 ANSI colors, its text and its
 * background. The cursor is the accent.
 */
export const TERMINAL_COLORS = {
  background: '#000000',
  foreground: '#f2f2f2',
  selection: '#f2f2f2',
  black: '#5c5c5c',
  red: '#ff5c33',
  green: '#5aff57',
  yellow: '#f4bc15',
  blue: '#3573ed',
  magenta: '#a56bff',
  cyan: '#3fe0c8',
  white: '#f2f2f2',
  brightBlack: '#8a8a8a',
  brightRed: '#ff7347',
  brightGreen: '#8fff1f',
  brightYellow: '#ffe433',
  brightBlue: '#4b8ce2',
  brightMagenta: '#ff4f9a',
  brightCyan: '#3dffe6',
  brightWhite: '#ffffff',
} as const
export type TerminalColor = keyof typeof TERMINAL_COLORS

/** A terminal's colors with the user's changes. */
export function terminalColors(prefs: Pick<Prefs, 'terminalColors'>): Record<TerminalColor, string> {
  return { ...TERMINAL_COLORS, ...prefs.terminalColors }
}

/** The color an accent has with the user's adjustments. */
export function accentColor(prefs: Pick<Prefs, 'accent' | 'accentColors'>, name: Accent = prefs.accent): string {
  return prefs.accentColors[name] ?? ACCENTS[name]
}

/** mokaccino's own settings (`settings.json`); see `CONFIG_KEYS.md`. */
export interface Prefs {
  /** Desktop notifications. */
  notifications: boolean
  /** A tone with each call. */
  sound: boolean
  /** The tone's volume, 0–100. */
  volume: number
  /** Which reasons call the user at all (notification, sound, taskbar hint). */
  notify: Record<Attention, boolean>
  /** The tone each reason plays. */
  sounds: Record<Attention, Tone>
  /** The color of focus, the send box, switches and checks (done stays green). */
  accent: Accent
  /** The user's own color for an accent, `#rrggbb` (the others are as they come). */
  accentColors: Partial<Record<Accent, string>>
  /** Sessions shown per project in the sidebar before "more…". */
  sidebarSessions: number
  /** Recent sessions on the home page (0: none). */
  recentSessions: number
  /** Models kept out of the picker, as `modelKey(server, name)` keys. */
  hiddenModels: string[]
  /**
   * An installed font's family for the interface, and for code (monospace);
   * empty (the default), or not installed: the bundled one (Ubuntu, Ubuntu
   * Mono).
   */
  fontUi: string
  fontMono: string
  /** A terminal's text all in bold (its font's bold face). */
  terminalBold: boolean
  /** The user's own colors for a terminal, `#rrggbb` (the others as `TERMINAL_COLORS`). */
  terminalColors: Partial<Record<TerminalColor, string>>
  /** The code highlighting theme. */
  codeTheme: CodeTheme
  /**
   * Text sizes, in px (Settings › Appearance): the chat (replies, your
   * messages, the composer), the trail (thoughts, tool lines, questions),
   * code in markdown, a file in a tab, a terminal, the sidebar and the project panel
   * (their text and rows, scaled together).
   */
  textSizes: TextSizes
  /**
   * The chat's column: `narrow` (860 px), `wide` (with the chat's width: 70 %
   * of it, 860 to 1280 px), or `full` (all of it).
   */
  chatWidth: 'narrow' | 'wide' | 'full'
  /** The lines between the window's panes (sidebar, project panel, strip, side-by-side groups): color, then width in px. */
  dividerColor: string
  dividerWidth: 1 | 2 | 3
  /** The background of the sidebar, the project panel and its strip (the chat stays black). */
  sideColor: string
  /** Which side the sidebar (projects and sessions) is on; the project panel (files, changes…) takes the other. */
  sidebarSide: 'left' | 'right'
  /** An edit's diff shows open in the chat once decided; off: folded, a click opens it. */
  expandEdits: boolean
  /** An image a tool read shows in the chat, small; off: a click on its line shows it. */
  previewImages: boolean
  /** A tab opens as a preview, replaced by the next one opened in its group until used; off: every tab is kept. */
  previewTabs: boolean
  /** The file tree's delete goes to the system's trash (this machine only: a remote host has none). */
  deleteToTrash: boolean
  /** The file tree asks once more before deleting for good. */
  confirmPermanentDelete: boolean
  /** Asks before copying in from outside (paste, drop) more than `bringWarnMb`. */
  bringWarn: boolean
  /** In MB: what is big enough to ask first. */
  bringWarnMb: number
  /** Code's line height (a file in a tab, diffs, code blocks), in % of its text size. */
  codeLineHeight: number
  /** When mokaccino quits, the sandboxes' containers it used stop (else each stops 10 minutes after its last use). */
  stopSandboxesOnQuit: boolean
  /** A sandbox's previous image is removed once it is rebuilt (moka sandbox prune). */
  pruneOldImages: boolean
  /** What a new sandbox runs with; empty: the first installed (podman, docker, then bubblewrap). */
  newSandboxType: '' | 'bubblewrap' | 'podman' | 'docker'
}

/** The parts of the window whose text has its own size. */
export const TEXT_PARTS = ['chat', 'trail', 'code', 'file', 'terminal', 'sidebar', 'panel'] as const
export type TextPart = (typeof TEXT_PARTS)[number]
type TextSizes = Record<TextPart, number>
/** The text sizes' bounds, in px. */
export const TEXT_MIN = 10
export const TEXT_MAX = 28
/** Code's line height's bounds, in %. */
export const LINE_MIN = 100
export const LINE_MAX = 200

/** The settings before any change (`CONFIG_KEYS.md` lists them). */
export const DEFAULT_PREFS: Prefs = {
  notifications: true,
  sound: true,
  volume: 50,
  notify: { approval: true, question: true, done: true, failed: true },
  sounds: { approval: 'fall', question: 'fall', done: 'soft', failed: 'fall' },
  accent: 'orange',
  accentColors: {},
  sidebarSessions: 5,
  recentSessions: 6,
  hiddenModels: [],
  fontUi: '',
  fontMono: '',
  terminalBold: false,
  terminalColors: {},
  codeTheme: 'github-dark',
  textSizes: { chat: 17, trail: 16, code: 16, file: 17, terminal: 17, sidebar: 16, panel: 16 },
  sidebarSide: 'right',
  chatWidth: 'wide',
  dividerColor: '#2a2a2a',
  dividerWidth: 3,
  sideColor: '#000000',
  expandEdits: true,
  previewImages: true,
  previewTabs: true,
  deleteToTrash: true,
  confirmPermanentDelete: true,
  bringWarn: true,
  bringWarnMb: 100,
  codeLineHeight: 115,
  stopSandboxesOnQuit: true,
  pruneOldImages: true,
  newSandboxType: '',
}
