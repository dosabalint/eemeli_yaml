import { parse, parseDocument } from 'yaml'

describe('!duration', () => {
  describe('valid inputs', () => {
    test.each([
      ['1w', 604_800_000],
      ['1d', 86_400_000],
      ['1h', 3_600_000],
      ['1m', 60_000],
      ['1s', 1_000],
      ['1ms', 1],
      ['1h30m', 5_400_000],
      ['1.5h', 5_400_000],
      ['1m500ms', 60_500],
      ['1w2d4m2s', 777_842_000],
      ['-30m', -1_800_000],
      ['0', 0],
      ['-0', 0]
    ])('!duration %s → %d ms', (input, expected) => {
      const doc = parseDocument(`!duration ${input}`, {
        customTags: ['duration']
      })
      expect(doc.errors).toEqual([])
      expect(doc.toJS()).toBe(expected)
    })
  })

  describe('invalid inputs', () => {
    test.each([
      ['1m1d'],
      ['1s1m'],
      ['1h1w'],
      ['1y'],
      ['1mo'],
      ['5x'],
      ['""'],
      ['"   "'],
      ['"1d 30m"'],
      ['"1d30m extra"'],
      ['--30m'],
      ['-+30m'],
      ['+30m'],
      ['42']
    ])('!duration %s → error + NaN', input => {
      const doc = parseDocument(`!duration ${input}`, {
        customTags: ['duration']
      })
      expect(doc.errors.length).toBeGreaterThan(0)
      expect(doc.errors[0]).toMatchObject({ code: 'TAG_RESOLVE_FAILED' })
      expect(Number.isNaN(doc.toJS())).toBe(true)
    })
  })

  describe('untagged scalars unaffected', () => {
    test('timeout: 1h30m stays a string when !duration is registered', () => {
      const doc = parseDocument('timeout: 1h30m', { customTags: ['duration'] })
      expect(doc.errors).toEqual([])
      expect(doc.toJS()).toEqual({ timeout: '1h30m' })
    })
  })

  describe('end-to-end smoke', () => {
    test('mixed durations in a map', () => {
      const src = `timeout:  !duration 1h30m\nretry:    !duration 500ms\nbackoff:  !duration -30m\n`
      expect(parse(src, { customTags: ['duration'] })).toEqual({
        timeout: 5_400_000,
        retry: 500,
        backoff: -1_800_000
      })
    })
  })

  describe('round-trip stringify', () => {
    test.each([
      ['1h30m'],
      ['0'],
      ['-30m']
    ])('parseDocument(!duration %s).toString() preserves canonical form', input => {
      const doc = parseDocument(`!duration ${input}`, {
        customTags: ['duration']
      })
      expect(doc.errors).toEqual([])
      const out = doc.toString().trim()
      expect(out).toContain('!duration')
      expect(out).toContain(input)
    })
  })
})
