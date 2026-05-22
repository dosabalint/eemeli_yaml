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

function resolveDuration(
  str: string,
  onError: (message: string) => void
): number {
  if (str === '0') return 0

  const negative = str.startsWith('-')
  const body = negative ? str.slice(1) : str
  const fail = (msg: string): number => {
    onError(msg)
    return NaN
  }
  if (body.length === 0) return fail(`!duration: invalid format "${str}"`)

  const re = /(\d+(?:\.\d+)?)(ms|[wdhms])/g
  const seen = new Set<Unit>()
  let covered = 0
  let lastIdx = -1
  let total = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) {
    if (m.index !== covered) break
    const unit = m[2] as Unit
    if (seen.has(unit)) {
      return fail(`!duration: repeated unit "${unit}" in "${str}"`)
    }
    const idx = UNIT_ORDER.indexOf(unit)
    if (idx <= lastIdx) {
      return fail(`!duration: units out of order in "${str}"`)
    }
    seen.add(unit)
    lastIdx = idx
    total += parseFloat(m[1]) * UNIT_MS[unit]
    covered = m.index + m[0].length
  }
  if (covered !== body.length) {
    return fail(`!duration: invalid format "${str}"`)
  }

  return negative ? -total : total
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
