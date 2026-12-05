import { describe, expect, it } from 'vitest'
import { fromShown, hasMarker, marker, markerAt, nextNumber, refusal, segments, shown, toDraft, toSent } from '../src/renderer/src/images'

describe('image markers', () => {
  it('split the text', () => {
    expect(segments('see [image #1] and [image #12]!')).toEqual([
      { text: 'see ' },
      { text: '[image #1]', n: 1 },
      { text: ' and ' },
      { text: '[image #12]', n: 12 },
      { text: '!' },
    ])
    expect(segments('')).toEqual([])
    expect(hasMarker('[image #x]')).toBe(false)
    expect(hasMarker('a[image #3]')).toBe(true)
  })

  it('are taken whole by Backspace and Delete', () => {
    const text = 'a [image #2] b'
    expect(markerAt(text, 12, 'before')).toEqual({ start: 2, end: 12 })
    expect(markerAt(text, 2, 'after')).toEqual({ start: 2, end: 12 })
    expect(markerAt(text, 11, 'before')).toBeNull()
    expect(markerAt(text, 12, 'after')).toBeNull()
  })

  it('keep a no-break space in a draft, a plain one when sent', () => {
    expect(marker(3)).toBe('[image\u00a0#3]')
    expect(segments(`a${marker(3)}`)).toEqual([{ text: 'a' }, { text: marker(3), n: 3 }])
    expect(toSent(`see ${marker(1)} and [image #2]`)).toBe('see [image #1] and [image #2]')
    expect(toDraft('see [image #1]')).toBe(`see ${marker(1)}`)
  })

  it('number the next image past every one in use', () => {
    expect(nextNumber([], '')).toBe(1)
    expect(nextNumber([{ n: 2 }], 'x [image #5]')).toBe(6)
  })

  it('go back and forth between shown and sent', () => {
    const image = { n: 1, name: 'a.png', mime: 'image/png' as const, data: 'AAAA' }
    expect(fromShown(shown(image))).toEqual(image)
    expect(fromShown({ n: 1, name: 'gone', url: '' })).toBeUndefined()
    expect(fromShown({ n: 1, name: 'x', url: 'data:image/svg+xml;base64,AAAA' })).toBeUndefined()
  })

  it('are refused by a model that reads no images, as in moka TUI', () => {
    const text = `look ${marker(1)}`
    expect(refusal(text, { name: 'pro', images: false })).toBe("pro can't read images. Remove the image, or pick a vision model.")
    expect(refusal(text, { name: 'flash', images: true })).toBeUndefined()
    expect(refusal(text, { name: 'local', images: null })).toBeUndefined()
    expect(refusal(text, undefined)).toBeUndefined()
    expect(refusal('no image', { name: 'pro', images: false })).toBeUndefined()
  })
})
