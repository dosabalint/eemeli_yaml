import type { Scalar } from '../../nodes/Scalar.ts'
import { stringifyNumber } from '../../stringify/stringifyNumber.ts'
import type { ScalarTag } from '../types.ts'

const UNIT_ORDER = ['w', 'd', 'h', 'm', 's', 'ms'] as const
type Unit = (typeof UNIT_ORDER)[number]

const UNIT_MS: Record<Unit, number> = {
  w: 604_800_000,
  d: 86_400_000,
  h: 3_600_000,
  m: 60_000,
  s: 1_000,
  ms: 1
}

const TOKEN_RE = /(\d+(?:\.\d+)?)(ms|[wdhms])/g

function resolveDuration(
  str: string,
  onError: (message: string) => void
): number {
  if (str === '0') return 0

  let sign = 1
  let body = str
  if (body.startsWith('-')) {
    sign = -1
    body = body.slice(1)
  }

  if (body.length === 0 || !/^\d/.test(body)) {
    onError(`!duration: invalid format "${str}"`)
    return NaN
  }

  TOKEN_RE.lastIndex = 0
  let covered = 0
  const tokens: Array<{ value: number; unit: Unit; idx: number }> = []
  let match: RegExpExecArray | null
  while ((match = TOKEN_RE.exec(body)) !== null) {
    if (match.index !== covered) break
    const unit = match[2] as Unit
    tokens.push({
      value: parseFloat(match[1]),
      unit,
      idx: UNIT_ORDER.indexOf(unit)
    })
    covered = match.index + match[0].length
  }
  if (covered !== body.length) {
    onError(`!duration: invalid format "${str}"`)
    return NaN
  }

  let lastIdx = -1
  const seen = new Set<Unit>()
  for (const t of tokens) {
    if (seen.has(t.unit)) {
      onError(`!duration: repeated unit "${t.unit}" in "${str}"`)
      return NaN
    }
    seen.add(t.unit)
    if (t.idx <= lastIdx) {
      onError(`!duration: units out of order in "${str}"`)
      return NaN
    }
    lastIdx = t.idx
  }

  let total = 0
  for (const t of tokens) total += t.value * UNIT_MS[t.unit]
  return sign * total
}

function stringifyDuration(item: Scalar): string {
  const value = item.value
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return stringifyNumber(item)
  }
  const ms = Math.round(value)
  if (ms === 0) return '0'
  const sign = ms < 0 ? '-' : ''
  let rem = Math.abs(ms)
  let out = ''
  for (const unit of UNIT_ORDER) {
    const mult = UNIT_MS[unit]
    const n = Math.floor(rem / mult)
    if (n > 0) {
      out += `${n}${unit}`
      rem -= n * mult
    }
  }
  return sign + out
}

export const duration: ScalarTag = {
  identify: value => typeof value === 'number',
  default: false,
  tag: '!duration',
  resolve: resolveDuration,
  stringify: stringifyDuration
}
