import { parse as parseYaml, parseDocument } from 'yaml'
import { duration } from '../duration-tag/duration.ts'

const noop = () => {}
const parse = (s: string) => duration.resolve!(s, noop, {} as never)

describe('duration tag — single units', () => {
  test.each([
    ['1w', 604_800_000],
    ['1d',  86_400_000],
    ['1h',   3_600_000],
    ['1m',      60_000],
    ['1s',       1_000],
    ['1ms',          1]
  ])('parses %s -> %i', (input, expected) => {
    expect(parse(input)).toBe(expected)
  })
})

describe('duration tag — compound', () => {
  test('1h30m', () => expect(parse('1h30m')).toBe(5_400_000))
  test('1m500ms', () => expect(parse('1m500ms')).toBe(60_500))
  test('1w2d4m2s', () => expect(parse('1w2d4m2s')).toBe(777_842_000))
})

describe('duration tag — decimals', () => {
  test('1.5h', () => expect(parse('1.5h')).toBe(5_400_000))
  test('0.5s', () => expect(parse('0.5s')).toBe(500))
})

describe('duration tag — negative', () => {
  test('-30m', () => expect(parse('-30m')).toBe(-1_800_000))
  test('-1h30m', () => expect(parse('-1h30m')).toBe(-5_400_000))
})

describe('duration tag — zero', () => {
  test('0', () => expect(parse('0')).toBe(0))
  test('-0', () => expect(parse('-0')).toBe(0))
})

describe('duration tag — errors', () => {
  const cases: Array<[string, RegExp]> = [
    ['1m1d',    /Invalid duration/],
    ['1s1m',    /Invalid duration/],
    ['1h1w',    /Invalid duration/],
    ['1y',      /Invalid duration/],
    ['1mo',     /Invalid duration/],
    ['5x',      /Invalid duration/],
    ['',        /Empty duration|Invalid duration/],
    ['   ',     /Invalid duration/],
    ['1d 30m',  /Invalid duration/],
    ['1d30m x', /Invalid duration/],
    ['--30m',   /Invalid duration/],
    ['-+30m',   /Invalid duration/],
    ['+30m',    /Invalid duration/],
    ['42',      /Invalid duration/]
  ]

  test.each(cases)('rejects %j with %s', (input, pattern) => {
    const errors: string[] = []
    const result = duration.resolve!(input, msg => errors.push(msg), {} as never)
    expect(result).toBeNaN()
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatch(pattern)
  })
})

describe('duration tag — integration with yaml lib', () => {
  test('parses tagged scalar in a mapping', () => {
    const result = parseYaml('timeout: !duration 1h30m', {
      customTags: [duration]
    })
    expect(result).toEqual({ timeout: 5_400_000 })
  })

  test('multiple durations in a document', () => {
    const result = parseYaml(
      'a: !duration 1d\nb: !duration 500ms\nc: !duration 0',
      { customTags: [duration] }
    )
    expect(result).toEqual({ a: 86_400_000, b: 500, c: 0 })
  })

  test('invalid value produces a document error and resolves to NaN', () => {
    const doc = parseDocument('x: !duration garbage', { customTags: [duration] })
    expect(doc.errors).toHaveLength(1)
    expect(doc.errors[0].message).toMatch(/Invalid duration/)
    const js = doc.toJS()
    expect(js.x).toBeNaN()
  })

  test('untagged scalar is not affected', () => {
    const result = parseYaml('timeout: 1h30m', { customTags: [duration] })
    expect(result).toEqual({ timeout: '1h30m' })
  })
})
