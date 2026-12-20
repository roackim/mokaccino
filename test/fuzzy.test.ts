import { describe, expect, it } from 'vitest'
import { fuzzyFilter, fuzzyScore } from '../src/renderer/src/fuzzy'

describe('fuzzyScore', () => {
  it('matches case-insensitive subsequences and rejects missing characters', () => {
    expect(fuzzyScore('Mistral-Codestral', 'mcs')).not.toBeNull()
    expect(fuzzyScore('Mistral-Codestral', 'MCS')).toBe(fuzzyScore('mistral-codestral', 'mcs'))
    expect(fuzzyScore('mistral', 'xyz')).toBeNull()
    expect(fuzzyScore('abc', 'acb')).toBeNull()
    expect(fuzzyScore('', 'a')).toBeNull()
  })

  it('treats an empty or whitespace query as a neutral match', () => {
    expect(fuzzyScore('anything', '')).toBe(0)
    expect(fuzzyScore('anything', '  \t ')).toBe(0)
    expect(fuzzyScore('', '')).toBe(0)
  })

  it('ranks exact and prefix matches above boundary and scattered matches', () => {
    const exact = fuzzyScore('flash', 'flash')!
    const prefix = fuzzyScore('flash-lite', 'flash')!
    const boundary = fuzzyScore('mistral-flash', 'flash')!
    const scattered = fuzzyScore('fXlXaXsXh', 'flash')!
    expect(exact).toBeGreaterThan(prefix)
    expect(prefix).toBeGreaterThan(boundary)
    expect(boundary).toBeGreaterThan(scattered)
  })

  it.each(['/', '-', '_', '.', ':', ' '])('rewards a match after the %s separator', (separator) => {
    const bounded = fuzzyScore(`mistral${separator}flash`, 'flash')!
    const embedded = fuzzyScore('mistralxflash', 'flash')!
    expect(bounded).toBeGreaterThan(embedded)
  })

  it('rewards consecutive runs, including a run after an earlier partial match', () => {
    const run = fuzzyScore('xxabc', 'abc')!
    const scattered = fuzzyScore('aXbXc', 'abc')!
    expect(run).toBeGreaterThan(scattered)
    expect(fuzzyScore('aXxabc', 'abc')!).toBeGreaterThan(fuzzyScore('aXxaXbXc', 'abc')!)
  })

  it('puts a shorter candidate slightly ahead on an otherwise equal match', () => {
    expect(fuzzyScore('xflash', 'flash')!).toBeGreaterThan(fuzzyScore('xxflash', 'flash')!)
    expect(fuzzyScore('flash', 'flash')!).toBeGreaterThan(fuzzyScore('flash-longer', 'flash')!)
  })

  it('requires every word and sums their scores without depending on word order', () => {
    const both = fuzzyScore('mistral/flash-lite', 'mis flash')!
    expect(both).not.toBeNull()
    expect(fuzzyScore('mistral/flash-lite', 'mis missing')).toBeNull()
    expect(fuzzyScore('deepseek/openrouter', 'or deepseek')).not.toBeNull()
    expect(fuzzyScore('deepseek/openrouter', 'or deepseek')).toBe(fuzzyScore('deepseek/openrouter', 'deepseek or'))
    expect(fuzzyScore('foo bar', 'foo bar')!).toBeGreaterThan(fuzzyScore('foo barista', 'foo bar')!)
    const text = 'xxfoo/yybar'
    expect(fuzzyScore(text, 'foo bar')!).toBeCloseTo(
      fuzzyScore(text, 'foo')! + fuzzyScore(text, 'bar')! + text.length * 0.01,
    )
  })
})

describe('fuzzyFilter', () => {
  const models = [
    { server: 'mistral', name: 'codestral-2508' },
    { server: 'openrouter', name: 'deepseek/chat' },
    { server: 'mistral', name: 'mistral-small-flash' },
    { server: 'mistral', name: 'mistral-flash' },
  ]
  const key = (model: (typeof models)[number]) => `${model.server} ${model.name}`

  it('filters by a key and returns the best-ranked matches first', () => {
    expect(fuzzyFilter(models, 'mistral flash', key).map((model) => model.name)).toEqual([
      'mistral-flash',
      'mistral-small-flash',
    ])
    expect(fuzzyFilter(models, 'or deepseek', key).map((model) => model.name)).toEqual(['deepseek/chat'])
    const numbered = [
      { server: 'mistral', name: 'codestral-2508' },
      { server: 'mistral', name: 'mistral-5-flash' },
    ]
    expect(fuzzyFilter(numbered, '5-flash', key)[0]?.name).toBe('mistral-5-flash')
  })

  it('keeps the input order for an empty query and does not mutate the input', () => {
    const original = [...models]
    expect(fuzzyFilter(models, ' ', key)).toEqual(models)
    expect(fuzzyFilter(models, '', key, 2)).toEqual(models.slice(0, 2))
    expect(models).toEqual(original)
  })

  it('applies the limit after ranking and handles a zero limit', () => {
    const ranked = fuzzyFilter(models, 'mistral', key)
    expect(fuzzyFilter(models, 'mistral', key, 1)).toEqual(ranked.slice(0, 1))
    expect(fuzzyFilter(models, 'mistral', key, 0)).toEqual([])
    expect(fuzzyFilter(models, 'mistral', key, -2)).toEqual([])
  })

  it('keeps ties stable', () => {
    const items = [{ name: 'same' }, { name: 'same' }, { name: 'same' }]
    expect(fuzzyFilter(items, 'same', (item) => item.name)).toEqual(items)
  })
})
