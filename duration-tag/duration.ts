import type { ScalarTag } from '../src/index.ts'

const UNIT_MS = {
  w: 604_800_000,
  d:  86_400_000,
  h:   3_600_000,
  m:      60_000,
  s:       1_000,
  ms:          1
} as const

const UNITS = ['w', 'd', 'h', 'm', 's', 'ms'] as const

const N = String.raw`(\d+(?:\.\d+)?)`
const DURATION_RE = new RegExp(
  '^(-)?' +
  `(?:${N}w)?` +
  `(?:${N}d)?` +
  `(?:${N}h)?` +
  `(?:${N}m(?!s))?` +
  `(?:${N}s)?` +
  `(?:${N}ms)?$`
)
const ZERO_RE = /^-?0$/

export const duration: ScalarTag = {
  tag: '!duration',
  resolve(str, onError) {
    if (ZERO_RE.test(str)) return 0
    const m = DURATION_RE.exec(str)
    if (!m) {
      onError(`Invalid duration: ${JSON.stringify(str)}`)
      return NaN
    }
    const [, sign, ...groups] = m
    if (groups.every(g => g === undefined)) {
      onError(`Empty duration: ${JSON.stringify(str)}`)
      return NaN
    }
    let total = 0
    for (let i = 0; i < UNITS.length; i++) {
      const raw = groups[i]
      if (raw !== undefined) total += parseFloat(raw) * UNIT_MS[UNITS[i]]
    }
    return sign === '-' ? -total : total
  }
}
