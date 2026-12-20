import { describe, expect, it } from 'vitest'
import { checkAnswers, checked, checkMessage, checkSettings } from '../src/core/checks'

const image = (n: number, data = 'QUJD', name = 'a.png') => ({ n, name, mime: 'image/png', data })

describe('checked values', () => {
  it('refuses flags and control characters', () => {
    expect(() => checked('-all', 'sandbox')).toThrow('bad sandbox')
    expect(() => checked('a\nb', 'sandbox')).toThrow('bad sandbox')
    expect(() => checked('a\0b', 'sandbox')).toThrow('bad sandbox')
    expect(checked('box', 'sandbox')).toBe('box')
  })
})

describe('settings', () => {
  it('refuse flags and control characters in every setting', () => {
    for (const key of ['server', 'model', 'effort', 'role', 'sandbox']) {
      expect(() => checkSettings({ [key]: '-x' })).toThrow(`bad ${key}`)
      expect(() => checkSettings({ [key]: 'a\nb' })).toThrow(`bad ${key}`)
    }
  })

  it('take ordinary names and model ids', () => {
    expect(checkSettings({ server: 'fake', model: 'org/model', effort: 'high', role: 'chat', sandbox: 'box' })).toEqual({
      server: 'fake',
      model: 'org/model',
      effort: 'high',
      role: 'chat',
      sandbox: 'box',
    })
  })
})

describe('images', () => {
  it('refuses duplicate image numbers', () => {
    expect(() => checkMessage('[image #1]', [image(1), image(1)])).toThrow('bad images')
  })

  it('refuses names with control characters or slashes', () => {
    expect(() => checkMessage('hi', [image(1, 'QUJD', 'a\nb.png')])).toThrow('bad image')
    expect(() => checkMessage('hi', [image(1, 'QUJD', 'a/b.png')])).toThrow('bad image')
  })

  it('refuses data whose length is not a multiple of four', () => {
    expect(() => checkMessage('hi', [image(1, 'QUJ')])).toThrow('bad image')
  })

  it('caps the total base64 payload', () => {
    const big = 'A'.repeat(40 * 1024 * 1024)
    expect(() => checkMessage('[image #1]', [image(1, big), image(2, big), image(3, big)])).toThrow('bad images')
  })
})

describe('answers', () => {
  it('refuse oversized choices', () => {
    expect(() => checkAnswers({ q: { choices: Array(101).fill('a'), text: '' } })).toThrow('bad answers')
    expect(() => checkAnswers({ q: { choices: ['x'.repeat(2001)], text: '' } })).toThrow('bad answers')
  })

  it('refuse prototype-polluting ids', () => {
    const polluted: Record<string, unknown> = {}
    Object.defineProperty(polluted, '__proto__', { value: { choices: [], text: '' }, enumerable: true })
    expect(() => checkAnswers(polluted)).toThrow('bad answers')
  })
})
