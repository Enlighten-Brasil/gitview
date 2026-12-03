import { describe, expect, it } from 'vitest'
import { compareCardDelta, fmtCompareCardValue, isNewCompareMetric } from '../src/compareCards'

describe('cards do comparativo', () => {
  it('formata decimais e percentuais no locale da casa', () => {
    expect(fmtCompareCardValue(2.5, 'decimal')).toBe('2,5')
    expect(fmtCompareCardValue(1 / 3, 'percent')).toBe('33%')
  })

  it('tooltip de B usa o formato da métrica, não sempre contagem compacta', () => {
    const percentValues: string[] = []
    compareCardDelta(
      { a: 0.33, b: 0.1, delta: 0.23, pct: 2.3 },
      'neutral',
      'percent',
      (value) => {
        percentValues.push(value)
        return value
      },
    )
    expect(percentValues).toEqual(['10%'])

    const decimalValues: string[] = []
    compareCardDelta(
      { a: 3, b: 2.5, delta: 0.5, pct: 0.2 },
      'judged',
      'decimal',
      (value) => {
        decimalValues.push(value)
        return value
      },
    )
    expect(decimalValues).toEqual(['2,5'])
  })

  it('marca "novo" só em contagens, nunca em taxas ou commits por dia ativo', () => {
    expect(isNewCompareMetric('compact', 4, 0)).toBe(true)
    expect(isNewCompareMetric('int', 2, 0)).toBe(true)
    expect(isNewCompareMetric('decimal', 2.5, 0)).toBe(false)
    expect(isNewCompareMetric('percent', 0.2, 0)).toBe(false)
    expect(isNewCompareMetric('compact', 0, 0)).toBe(false)
  })
})
