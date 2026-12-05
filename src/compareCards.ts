import type { MetricDelta } from './compare'
import { fmtCompact, fmtInt, fmtRatio } from './format'
import { DELTA_FLAT_PCT } from './thresholds'

export type CompareCardFormat = 'compact' | 'int' | 'decimal' | 'percent'
export type CompareCardTone = 'judged' | 'neutral'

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

/** "novo" descreve ausência de contagem em B; taxas e razões não são contagens */
export function isNewCompareMetric(format: CompareCardFormat, a: number, b: number): boolean {
  return (format === 'compact' || format === 'int') && b === 0 && a > 0
}

/** delta visual do StatCard; a tradução do tooltip recebe o valor já formatado */
/** célula Δ das tabelas (dev/repo): sinal + % quando B>0; '—' sem dado */
export function formatCompareDelta(delta?: MetricDelta): { text: string, cls: string } {
  if (!delta)
    return { text: '—', cls: 'text-dimmed' }
  const cls = delta.delta > 0 ? 'text-success' : delta.delta < 0 ? 'text-error' : 'text-dimmed'
  const sign = delta.delta > 0 ? '+' : ''
  const pct = delta.pct != null ? ` (${delta.pct > 0 ? '+' : ''}${Math.round(delta.pct * 100)}%)` : ''
  return { text: `${sign}${fmtInt(delta.delta)}${pct}`, cls }
}

export function compareCardDelta(
  delta: MetricDelta,
  tone: CompareCardTone,
  format: CompareCardFormat,
  tooltip: (value: string) => string,
) {
  if (delta.pct == null)
    return undefined
  const pct = Math.round(delta.pct * 100)
  const direction = pct > DELTA_FLAT_PCT ? 'up' as const : pct < -DELTA_FLAT_PCT ? 'down' as const : 'flat' as const
  const colorClass = tone === 'neutral' ? 'text-dimmed' : direction === 'up' ? 'text-success' : direction === 'down' ? 'text-error' : 'text-dimmed'
  return {
    pct: Math.abs(pct),
    dir: direction,
    class: colorClass,
    tooltip: tooltip(fmtCompareCardValue(delta.b, format)),
  }
}
