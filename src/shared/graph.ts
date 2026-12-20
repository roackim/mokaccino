/**
 * The history's lanes (FOUNDATIONAL_DECISIONS.md, 2026-12-12): where each
 * commit sits and the lines that join it to its parents, row by row, for
 * the History panel to draw. Pure, so it is tested on made-up histories.
 *
 * A lane waits for a commit (the parent of one above). A commit takes the
 * lane that waits for it (several waiting: the leftmost, the others end
 * there), else a free one (a branch's tip). Its first parent then waits in
 * its lane; another parent takes a lane of its own (a merge), or joins the
 * one already waiting for it. Lanes keep their place: lines only bend
 * into or out of a commit.
 */

/** A commit as the layout needs it: newest first, parents after children. */
export interface GraphNode {
  hash: string
  /** The first one first. */
  parents: string[]
}

/** A line in half a row: from lane `from` at one edge to lane `to` at the other. */
export interface GraphLine {
  from: number
  to: number
  /** The lane's color, a number to pick a color with. */
  color: number
}

export interface GraphRow {
  /** The commit's lane. */
  lane: number
  /** Its color. */
  color: number
  /** The top half: from a lane at the row's top edge to one at its middle. */
  top: GraphLine[]
  /** The bottom half: from the middle to the bottom edge. */
  bottom: GraphLine[]
  /** How many lanes the row spans. */
  width: number
}

export function layoutGraph(nodes: readonly GraphNode[]): GraphRow[] {
  /** What each lane waits for (null: free). */
  const lanes: (string | null)[] = []
  const colors: number[] = []
  let nextColor = 0
  const free = (): number => {
    const at = lanes.indexOf(null)
    return at < 0 ? lanes.length : at
  }
  const rows: GraphRow[] = []
  for (const node of nodes) {
    const before = [...lanes]
    const waiting = before.flatMap((hash, index) => (hash === node.hash ? [index] : []))
    let lane = waiting[0] ?? -1
    if (lane < 0) {
      lane = free()
      lanes[lane] = node.hash
      colors[lane] = nextColor++
    }
    const color = colors[lane]!
    const top: GraphLine[] = []
    for (const [index, hash] of before.entries()) {
      if (hash === null) continue
      top.push({ from: index, to: hash === node.hash ? lane : index, color: colors[index]! })
    }
    // The other lanes that waited for it end here.
    for (const index of waiting.slice(1)) lanes[index] = null

    /** The lanes this commit's lines go down into. */
    const into = new Map<number, number>()
    const [first, ...others] = node.parents
    // Its first parent waits in its lane, even when another lane waits for it
    // too: the two meet at the parent, so a branch keeps its lane to its start.
    if (first === undefined) lanes[lane] = null
    else {
      lanes[lane] = first
      into.set(lane, color)
    }
    // Lanes already continuing down here keep their vertical line, even when a merge joins one.
    const occupied = new Set(lanes.flatMap((hash, index) => (hash === null ? [] : [index])))
    for (const parent of others) {
      let at = lanes.indexOf(parent)
      if (at < 0) {
        at = free()
        lanes[at] = parent
        colors[at] = nextColor++
      }
      into.set(at, colors[at]!)
    }
    const bottom: GraphLine[] = []
    for (const [index, hash] of lanes.entries()) {
      if (hash === null) continue
      if (index !== lane && occupied.has(index)) bottom.push({ from: index, to: index, color: colors[index]! })
      const color = into.get(index)
      if (color !== undefined) bottom.push({ from: lane, to: index, color })
    }
    while (lanes.length && lanes.at(-1) === null) {
      lanes.pop()
      colors.pop()
    }
    rows.push({ lane, color, top, bottom, width: Math.max(before.length, lanes.length, lane + 1, ...bottom.map((line) => line.to + 1)) })
  }
  return rows
}
