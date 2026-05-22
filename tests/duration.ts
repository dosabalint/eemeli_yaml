import {
  Document,
  type DocumentOptions,
  type DocValue,
  parseDocument as origParseDocument,
  type ParseOptions,
  type SchemaOptions
} from 'yaml'

// Typed wrapper, matching the precedent in tests/doc/types.ts
const parseDocument = <T extends DocValue = DocValue>(
  source: string,
  options?: ParseOptions & DocumentOptions & SchemaOptions
) => origParseDocument<T, false>(source, options)

describe('!duration tag', () => {
  test("is registered under 'duration' identifier and does not affect untagged scalars", () => {
    const doc = parseDocument('timeout: 1h30m', {
      customTags: ['duration']
    })
    expect(doc.errors).toHaveLength(0)
    expect(doc.toJS()).toEqual({ timeout: '1h30m' })
  })

  describe('resolve — single units', () => {
    test.for([
      ['0', 0],
      ['1w', 604_800_000],
      ['1d', 86_400_000],
      ['1h', 3_600_000],
      ['1m', 60_000],
      ['1s', 1_000],
      ['1ms', 1],
      ['500ms', 500]
    ] as const)('"%s" → %i', ([src, expected]) => {
      const doc = parseDocument(`d: !duration ${src}`, {
        customTags: ['duration']
      })
      expect(doc.errors).toHaveLength(0)
      expect(doc.toJS().d).toBe(expected)
    })
  })

  describe('resolve — multi-unit and decimals', () => {
    test.for([
      ['1h30m', 5_400_000],
      ['1.5h', 5_400_000],
      ['1w2d3h4m5s6ms', 788_645_006],
      ['2h45m30s', 9_930_000],
      ['1m500ms', 60_500]
    ] as const)('"%s" → %i', ([src, expected]) => {
      const doc = parseDocument(`d: !duration ${src}`, {
        customTags: ['duration']
      })
      expect(doc.errors).toHaveLength(0)
      expect(doc.toJS().d).toBe(expected)
    })
  })

  describe('resolve — negative sign', () => {
    test.for([
      ['-30m', -1_800_000],
      ['-1h30m', -5_400_000],
      ['-500ms', -500]
    ] as const)('"%s" → %i', ([src, expected]) => {
      const doc = parseDocument(`d: !duration ${src}`, {
        customTags: ['duration']
      })
      expect(doc.errors).toHaveLength(0)
      expect(doc.toJS().d).toBe(expected)
    })
  })

  describe('resolve — invalid ordering and uniqueness', () => {
    test.for([
      '1m1d', // out of order
      '1d1d', // repeated
      '1ms1s', // out of order (ms before s)
      '1h1h' // repeated
    ] as const)('"%s" is rejected', src => {
      const doc = parseDocument(`d: !duration ${src}`, {
        customTags: ['duration']
      })
      expect(doc.errors.length).toBeGreaterThan(0)
      expect(doc.toJS().d).toBeNaN()
    })
  })

  describe('resolve — invalid characters and signs', () => {
    test.for([
      '', // empty
      '5x', // unknown unit
      '1y', // unknown unit
      '1mo', // 'mo' is not a unit; 'm' then trailing 'o'
      '--30m', // double sign
      '-+30m', // mixed sign
      '+30m', // explicit plus not allowed
      '1d 30m', // whitespace
      '1d30m extra' // trailing text
    ] as const)('"%s" is rejected', src => {
      const doc = parseDocument(`d: !duration ${JSON.stringify(src)}`, {
        customTags: ['duration']
      })
      expect(doc.errors.length).toBeGreaterThan(0)
      expect(doc.toJS().d).toBeNaN()
    })
  })

  describe('stringify — canonical decomposition', () => {
    test.for([
      [0, '0'],
      [500, '500ms'],
      [1_000, '1s'],
      [60_000, '1m'],
      [5_400_000, '1h30m'],
      [604_800_000, '1w'],
      [788_645_006, '1w2d3h4m5s6ms'],
      [-1_800_000, '-30m'],
      [-5_400_000, '-1h30m']
    ] as const)('%i → "!duration %s"', ([value, expected]) => {
      const doc = new Document(undefined, { customTags: ['duration'] })
      doc.value = doc.createNode(value, { tag: '!duration' })
      expect(String(doc).trim()).toBe(`!duration ${expected}`)
    })

    test('round-trip preserves canonical form', () => {
      const src = 'd: !duration 1h30m\n'
      const doc = parseDocument(src, { customTags: ['duration'] })
      expect(doc.errors).toHaveLength(0)
      expect(String(doc)).toBe(src)
    })

    test('decimal input is decomposed (lossy form, lossless value)', () => {
      const doc = parseDocument('d: !duration 1.5h', {
        customTags: ['duration']
      })
      expect(doc.toJS().d).toBe(5_400_000)
      expect(String(doc).trim()).toBe('d: !duration 1h30m')
    })
  })

  describe('stringify — edge cases', () => {
    test('NaN falls back to default number stringify', () => {
      const doc = new Document(undefined, {
        customTags: ['duration', 'floatNaN']
      })
      doc.value = doc.createNode(NaN, { tag: '!duration' })
      // floatNaN renders NaN as ".nan"; without it the default renderer
      // would emit "NaN", which we still accept as a valid fallback.
      expect(String(doc).trim()).toMatch(/^!duration (\.nan|NaN)$/)
    })

    test('non-integer ms is rounded to nearest integer', () => {
      const doc = new Document(undefined, { customTags: ['duration'] })
      doc.value = doc.createNode(1500.7, { tag: '!duration' })
      expect(String(doc).trim()).toBe('!duration 1s501ms')
    })
  })

  describe('integration — schema wiring', () => {
    test('customTags as function adds the duration tag', () => {
      const doc = parseDocument('d: !duration 1h', {
        customTags: tags => tags.concat('duration')
      })
      expect(doc.errors).toHaveLength(0)
      expect(doc.toJS().d).toBe(3_600_000)
    })

    test('untagged scalars are not auto-resolved', () => {
      const doc = parseDocument('a: 1h30m\nb: !duration 1h30m', {
        customTags: ['duration']
      })
      expect(doc.errors).toHaveLength(0)
      expect(doc.toJS()).toEqual({ a: '1h30m', b: 5_400_000 })
    })
  })
})
