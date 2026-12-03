import type { MetricDelta } from './compare'
import { fmtCompact, fmtRatio } from './format'
import { DELTA_FLAT_PCT } from './thresholds'

export type CompareCardFormat = 'compact' | 'int' | 'decimal' | 'percent'

/** valor do card e do tooltip de B no mesmo formato da métrica */
export function fmtCompareCardValue(value: number, format: CompareCardFormat): string {
  if (format === 'compact')
    return fmtCompact(value)
  if (format === 'decimal')
    return fmtRatio(value)
  if (format === 'percent')
    return `${Math.round(value * 100)}%`
  return String(value)
}

/** delta visual do StatCard; a tradução do tooltip recebe o valor já formatado */
export function compareCardDelta(
  delta: MetricDelta,
  judge: boolean,
  format: CompareCardFormat,
  tooltip: (value: string) => string,
) {
  if (delta.pct == null)
    return undefined
  const pct = Math.round(delta.pct * 100)
  const dir = pct > DELTA_FLAT_PCT ? 'up' as const : pct < -DELTA_FLAT_PCT ? 'down' as const : 'flat' as const
  const cls = !judge ? 'text-dimmed' : dir === 'up' ? 'text-success' : dir === 'down' ? 'text-error' : 'text-dimmed'
  return {
    pct: Math.abs(pct),
    dir,
    class: cls,
    tooltip: tooltip(fmtCompareCardValue(delta.b, format)),
  }
}
