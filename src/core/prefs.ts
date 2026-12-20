/**
 * mokaccino's own settings (moka's stay in moka's config), in
 * `XDG_CONFIG_HOME/mokaccino/settings.json`. Read once, checked key by key: a
 * missing, unknown or wrong value is the default, so a hand-edited file
 * never breaks the app. Written whole, atomically, on each change.
 */
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import { ACCENTS, CODE_THEMES, DEFAULT_PREFS, LINE_MAX, LINE_MIN, TEXT_MAX, TEXT_MIN, TERMINAL_COLORS, TEXT_PARTS, TONES, type TerminalColor, type Accent, type CodeTheme, type Attention, type Prefs, type Tone } from '../shared'
import { writeAtomic } from './atomic'

const REASONS: Attention[] = ['approval', 'question', 'done', 'failed']

/** `value` made valid: each key checked, the default where it is not. */
export function checkPrefs(value: unknown, base: Prefs = DEFAULT_PREFS): Prefs {
  const given = isObject(value) ? { ...value } : {}
  // "coffee", the accent's name before 2026-12-10, is orange now (its own color with it).
  if (given['accent'] === 'coffee') given['accent'] = 'orange'
  if (isObject(given['accentColors']) && 'coffee' in given['accentColors']) {
    const { coffee, ...rest } = given['accentColors']
    given['accentColors'] = { orange: coffee, ...rest }
  }
  // `sidebarSize`, before the text sizes (2026-12-10): compact, normal, large are 14, 16, 18 px.
  const sizes = isObject(given['textSizes']) ? { ...given['textSizes'] } : {}
  const old = ({ compact: 14, normal: 16, large: 18 } as Record<string, number>)[String(given['sidebarSize'])]
  if (sizes['sidebar'] === undefined && old) sizes['sidebar'] = old
  // A terminal had the file viewer's size before its own (2026-12-11).
  if (sizes['terminal'] === undefined && sizes['file'] !== undefined) sizes['terminal'] = sizes['file']
  const notify = isObject(given['notify']) ? given['notify'] : {}
  const sounds = isObject(given['sounds']) ? given['sounds'] : {}
  const colors = isObject(given['accentColors']) ? given['accentColors'] : {}
  const terminal = isObject(given['terminalColors']) ? given['terminalColors'] : {}
  const names = Object.keys(ACCENTS) as Accent[]
  return {
    notifications: bool(given['notifications'], base.notifications),
    sound: bool(given['sound'], base.sound),
    volume: whole(given['volume'], 0, 100, base.volume),
    notify: Object.fromEntries(REASONS.map((why) => [why, bool(notify[why], base.notify[why])])) as Prefs['notify'],
    sounds: Object.fromEntries(
      REASONS.map((why) => [why, oneOf<Tone>(sounds[why], TONES, base.sounds[why])]),
    ) as Prefs['sounds'],
    accent: oneOf<Accent>(given['accent'], names, base.accent),
    accentColors: Object.fromEntries(
      names.flatMap((name) => {
        const color = colors[name]
        return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? [[name, color.toLowerCase()]] : []
      }),
    ),
    sidebarSessions: whole(given['sidebarSessions'], 1, 50, base.sidebarSessions),
    recentSessions: whole(given['recentSessions'], 0, 20, base.recentSessions),
    hiddenModels: hiddenModels(given['hiddenModels'], base.hiddenModels),
    fontUi: family(given['fontUi'], base.fontUi),
    fontMono: family(given['fontMono'], base.fontMono),
    terminalBold: bool(given['terminalBold'], base.terminalBold),
    terminalColors: Object.fromEntries(
      (Object.keys(TERMINAL_COLORS) as TerminalColor[]).flatMap((name) => {
        const color = terminal[name]
        return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? [[name, color.toLowerCase()]] : []
      }),
    ),
    codeTheme: oneOf<CodeTheme>(given['codeTheme'], Object.keys(CODE_THEMES) as CodeTheme[], base.codeTheme),
    textSizes: Object.fromEntries(
      TEXT_PARTS.map((part) => [part, whole(sizes[part], TEXT_MIN, TEXT_MAX, base.textSizes[part])]),
    ) as Prefs['textSizes'],
    chatWidth: oneOf<Prefs['chatWidth']>(given['chatWidth'], ['narrow', 'wide', 'full'], base.chatWidth),
    dividerColor: hex(given['dividerColor'], base.dividerColor),
    dividerWidth: oneOf<Prefs['dividerWidth']>(given['dividerWidth'], [1, 2, 3], base.dividerWidth),
    sideColor: hex(given['sideColor'], base.sideColor),
    sidebarSide: oneOf<Prefs['sidebarSide']>(given['sidebarSide'], ['left', 'right'], base.sidebarSide),
    expandEdits: bool(given['expandEdits'], base.expandEdits),
    previewImages: bool(given['previewImages'], base.previewImages),
    previewTabs: bool(given['previewTabs'], base.previewTabs),
    deleteToTrash: bool(given['deleteToTrash'], base.deleteToTrash),
    confirmPermanentDelete: bool(given['confirmPermanentDelete'], base.confirmPermanentDelete),
    bringWarn: bool(given['bringWarn'], base.bringWarn),
    bringWarnMb: whole(given['bringWarnMb'], 1, 1_000_000, base.bringWarnMb),
    codeLineHeight: whole(given['codeLineHeight'], LINE_MIN, LINE_MAX, base.codeLineHeight),
    stopSandboxesOnQuit: bool(given['stopSandboxesOnQuit'], base.stopSandboxesOnQuit),
    pruneOldImages: bool(given['pruneOldImages'], base.pruneOldImages),
    newSandboxType: oneOf<Prefs['newSandboxType']>(given['newSandboxType'], ['', 'bubblewrap', 'podman', 'docker'], base.newSandboxType),
  }
}

export class PrefsStore extends EventEmitter<{ change: [Prefs] }> {
  private prefs: Prefs = DEFAULT_PREFS
  private writing: Promise<void> = Promise.resolve()

  constructor(private readonly file: string) {
    super()
  }

  async load(): Promise<Prefs> {
    try {
      this.prefs = checkPrefs(JSON.parse(await readFile(this.file, 'utf8')))
    } catch {
      this.prefs = DEFAULT_PREFS // none yet, or not JSON
    }
    return this.get()
  }

  get(): Prefs {
    return structuredClone(this.prefs)
  }

  /** Waits for every settings write already queued. */
  flush(): Promise<void> {
    return this.writing
  }

  /**
   * Applies a change (any subset; `notify`, `sounds`, `accentColors`,
   * `terminalColors` and `textSizes` merged, a null color back to as it
   * came), saves, and tells listeners.
   */
  async set(change: unknown): Promise<Prefs> {
    if (!isObject(change)) throw new Error('bad settings')
    const merged = (key: 'notify' | 'sounds' | 'accentColors' | 'terminalColors' | 'textSizes') =>
      isObject(change[key]) ? { ...this.prefs[key], ...change[key] } : this.prefs[key]
    this.prefs = checkPrefs(
      {
        ...this.prefs,
        ...change,
        notify: merged('notify'),
        sounds: merged('sounds'),
        accentColors: merged('accentColors'),
        terminalColors: merged('terminalColors'),
        textSizes: merged('textSizes'),
      },
      this.prefs,
    )
    const text = `${JSON.stringify(this.prefs, null, 2)}\n`
    // One write at a time, each of the latest settings.
    const write = this.writing.then(() => writeAtomic(this.file, text))
    this.writing = write.catch(() => {})
    await write
    this.emit('change', this.get())
    return this.get()
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function oneOf<T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

/** A font family's name, as it goes in CSS between quotes: no quotes, backslashes or CSS punctuation. */
function family(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  return value.replace(/["'\\;{}<>\r\n]/g, '').trim().slice(0, 80)
}

function whole(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback
}

/** Model keys, in their given order, with malformed entries and repeats dropped. */
function hiddenModels(value: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(value)) return [...fallback]
  const valid = value.filter(
    (key): key is string => typeof key === 'string' && key.trim().length > 0 && key.includes('/'),
  )
  return [...new Set(valid)]
}

/** A color as `#rrggbb` (lower case), else the default. */
function hex(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback
}
