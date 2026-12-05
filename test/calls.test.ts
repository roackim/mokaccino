/** Which call gets a sound: one per burst, the most urgent; only a more urgent one cuts a ringing tone. */
import { describe, expect, it } from 'vitest'
import { BURST, Calls } from '../src/renderer/src/calls'
import type { Tone } from '../src/core/events'

/** A fake clock: `pass(ms)` runs what is due. Every tone rings 500 ms. */
function setup() {
  let time = 0
  const timers: [number, () => void][] = []
  const played: [number, Tone][] = []
  const calls = new Calls({
    play: (tone) => (played.push([time, tone]), 500),
    now: () => time,
    later: (run, ms) => void timers.push([time + ms, run]),
  })
  const pass = (ms: number) => {
    const end = time + ms
    for (;;) {
      timers.sort(([a], [b]) => a - b)
      if (!timers.length || timers[0]![0] > end) break
      const [at, run] = timers.shift()!
      time = at
      run()
    }
    time = end
  }
  return { calls, played, pass }
}

describe('call sounds', () => {
  it('make one sound per burst: the most urgent', () => {
    const { calls, played, pass } = setup()
    calls.call('done', 'rise', 50)
    calls.call('failed', 'fall', 50)
    calls.call('approval', 'tap', 50)
    calls.call('done', 'rise', 50)
    pass(BURST)
    expect(played).toEqual([[BURST, 'tap']])
  })

  it('never ring together: only a more urgent call cuts a ringing tone', () => {
    const { calls, played, pass } = setup()
    calls.call('done', 'rise', 50)
    pass(200)
    calls.call('done', 'bell', 50) // as urgent, while ringing: silent
    pass(200)
    calls.call('question', 'tap', 50) // more urgent: cuts it
    pass(200)
    expect(played.map(([, tone]) => tone)).toEqual(['rise', 'tap'])
    pass(1000)
    calls.call('done', 'rise', 50) // nothing rings any more
    pass(200)
    expect(played.map(([, tone]) => tone)).toEqual(['rise', 'tap', 'rise'])
  })

  it('skip silent tones; previews play at once', () => {
    const { calls, played, pass } = setup()
    calls.call('approval', 'none', 50)
    calls.call('done', 'rise', 0)
    pass(BURST)
    expect(played).toEqual([])
    calls.preview('bell', 50)
    expect(played).toEqual([[BURST, 'bell']])
  })
})
