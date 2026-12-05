import { describe, expect, it } from 'vitest'
import { currentWindow, sameWindowLastYear, windowB } from '../src/compare-mode'

/**
 * Janelas do modo Comparar (issue #314): A derivada do período da sidebar
 * (custom/preset/"Tudo") e B anterior/ano passado/custom.
 */

describe('currentWindow (A = período atual da sidebar)', () => {
  const TODAY = '2026-12-01'

  it('range custom usa from/to exatos (dia-preciso)', () => {
    const w = currentWindow({ dateFrom: '2026-11-02', dateTo: '2026-11-20', rangeMonths: 12 }, TODAY)
    expect(w).toEqual({ from: '2026-11-02', to: '2026-11-20' })
  })

  it('range custom aberto cai no início do histórico/hoje', () => {
    expect(currentWindow({ dateFrom: null, dateTo: '2026-11-20', rangeMonths: 12 }, TODAY))
      .toEqual({ from: '1970-01-01', to: '2026-11-20' })
    expect(currentWindow({ dateFrom: '2026-11-02', dateTo: null, rangeMonths: 12 }, TODAY))
      .toEqual({ from: '2026-11-02', to: TODAY })
  })

  it('preset mensal ancora no mês do cutoff (recorte mensal da casa)', () => {
    const w = currentWindow({ dateFrom: null, dateTo: null, rangeMonths: 3 }, TODAY)
    expect(w).toEqual({ from: '2026-09-01', to: TODAY })
  })

  it('preset atravessa a virada de ano', () => {
    const w = currentWindow({ dateFrom: null, dateTo: null, rangeMonths: 1 }, TODAY)
    expect(w).toEqual({ from: '2026-11-01', to: TODAY })
    const y = currentWindow({ dateFrom: null, dateTo: null, rangeMonths: 2 }, TODAY)
    expect(y).toEqual({ from: '2026-10-01', to: TODAY })
  })

  it('"Tudo" cai nos últimos 30 dias (comparar tudo × nada não tem utilidade)', () => {
    expect(currentWindow({ dateFrom: null, dateTo: null, rangeMonths: null }, TODAY))
      .toEqual({ from: '2026-11-02', to: TODAY })
  })
})

describe('windowB (B do modo)', () => {
  const A = { from: '2026-11-02', to: '2026-12-01' }

  it('previous: janela anterior de mesmo tamanho, terminando no dia anterior', () => {
    expect(windowB(A, 'previous')).toEqual({ from: '2026-10-03', to: '2026-11-01' })
  })

  it('lastYear: mesma janela −1 ano', () => {
    expect(windowB(A, 'lastYear')).toEqual({ from: '2025-11-02', to: '2025-12-01' })
  })

  it('custom: usa a janela escolhida; sem escolha cai no anterior', () => {
    expect(windowB(A, 'custom', { from: '2024-01-01', to: '2024-03-31' }))
      .toEqual({ from: '2024-01-01', to: '2024-03-31' })
    expect(windowB(A, 'custom', null)).toEqual(windowB(A, 'previous'))
  })

  it('29/fev clampa no ano não-bissexto', () => {
    expect(sameWindowLastYear({ from: '2024-02-29', to: '2024-03-31' }))
      .toEqual({ from: '2023-02-28', to: '2023-03-31' })
  })
})
