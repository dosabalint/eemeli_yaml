import type { Scalar } from '../../nodes/Scalar.ts'
import { stringifyNumber } from '../../stringify/stringifyNumber.ts'
import type { ScalarTag } from '../types.ts'

const WEEK = 604_800_000
const DAY = 86_400_000
const HOUR = 3_600_000
const MINUTE = 60_000
const SECOND = 1_000

const DURATION_RE =
  /^(-?)(?:(\d+(?:\.\d+)?)w)?(?:(\d+(?:\.\d+)?)d)?(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/

export const duration: ScalarTag = {
  identify: value => typeof value === 'number',
  default: false,
  tag: '!duration',

  resolve(str, onError) {
    if (str === '0' || str === '-0') return 0
    const m = DURATION_RE.exec(str)
    if (m) {
      const [, sign, w, d, h, mi, s, ms] = m
      if (w || d || h || mi || s || ms) {
        const total =
          (w ? parseFloat(w) * WEEK : 0) +
          (d ? parseFloat(d) * DAY : 0) +
          (h ? parseFloat(h) * HOUR : 0) +
          (mi ? parseFloat(mi) * MINUTE : 0) +
          (s ? parseFloat(s) * SECOND : 0) +
          (ms ? parseFloat(ms) : 0)
        return sign === '-' ? -total : total
      }
    }
    onError(`Invalid duration: ${JSON.stringify(str)}`)
    return NaN
  },

  stringify(item: Scalar): string {
    const v = item.value as number
    if (!Number.isFinite(v)) return stringifyNumber(item)
    if (v === 0) return '0'
    let ms = v < 0 ? -v : v
    const w = Math.floor(ms / WEEK)
    ms -= w * WEEK
    const d = Math.floor(ms / DAY)
    ms -= d * DAY
    const h = Math.floor(ms / HOUR)
    ms -= h * HOUR
    const mi = Math.floor(ms / MINUTE)
    ms -= mi * MINUTE
    const s = Math.floor(ms / SECOND)
    ms -= s * SECOND
    let out = v < 0 ? '-' : ''
    if (w) out += `${w}w`
    if (d) out += `${d}d`
    if (h) out += `${h}h`
    if (mi) out += `${mi}m`
    if (s) out += `${s}s`
    if (ms) out += `${ms}ms`
    return out || '0'
  }
}
