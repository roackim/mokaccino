/** The folder picker's typing (FolderPicker.tsx): what a typed path lists, and which folders it keeps. */

/** The folder a typed path lists (up to its last `/`), and the start of a name after it. */
export function splitTyped(typed: string): { dir: string; part: string } {
  const text = typed.trim() || '~/'
  const full = text.startsWith('/') || text === '~' || text.startsWith('~/') ? text : `~/${text}`
  if (full === '~') return { dir: '~/', part: '' }
  const cut = full.lastIndexOf('/')
  return { dir: full.slice(0, cut + 1) || '/', part: full.slice(cut + 1) }
}

/** The folders whose name starts with what is typed, then those holding it; hidden ones once a `.` is typed. */
export function matchFolders(folders: string[], part: string): string[] {
  const query = part.toLowerCase()
  const visible = folders.filter((name) => !name.startsWith('.') || query.startsWith('.'))
  if (!query) return visible
  const starting = visible.filter((name) => name.toLowerCase().startsWith(query))
  const holding = visible.filter((name) => !name.toLowerCase().startsWith(query) && name.toLowerCase().includes(query))
  return [...starting, ...holding]
}
