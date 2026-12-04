import { describe, expect, it } from 'vitest'
import { dataTimezone, FALLBACK_TZ, isoWeekKey, isoWeekKeyBefore, isoWeekMonday, quickRange, ymdIn } from '../src/date'

/** Semente da infra de testes (issue #248) — semana ISO é aritmética pura. */
describe('isoWeekKey', () => {
  it('semana 1 de 2026 começa em 2025-12-29 (segunda) e cobre até 2026-01-04', () => {
    expect(isoWeekKey(new Date(Date.UTC(2025, 11, 29)))).toBe('2026-W01')
    expect(isoWeekKey(new Date(Date.UTC(2026, 0, 4)))).toBe('2026-W01')
    expect(isoWeekKey(new Date(Date.UTC(2026, 0, 5)))).toBe('2026-W02')
  })
})

describe('isoWeekMonday', () => {
  it('é o inverso de isoWeekKey e rejeita chave malformada', () => {
    expect(isoWeekMonday('2026-W01')?.toISOString().slice(0, 10)).toBe('2025-12-29')
    expect(isoWeekMonday('2026-W02')?.toISOString().slice(0, 10)).toBe('2026-01-05')

    for (const key of ['2026-1', 'W01', '2026-W1', '2026-W99-x'])
      expect(isoWeekMonday(key)).toBeNull()

    // roundtrip só para chaves ISO válidas (53 = ano de 53 semanas, ex. 2026)
    for (const key of ['2024-W52', '2025-W52', '2026-W01', '2026-W47', '2026-W53'])
      expect(isoWeekKey(isoWeekMonday(key)!)).toBe(key)
  })
})

describe('isoWeekKeyBefore', () => {
  it('conta N semanas calendário para trás, inclusive a virada de ano', () => {
    expect(isoWeekKeyBefore('2026-W01', 1)).toBe('2025-W52')
    expect(isoWeekKeyBefore('2026-W01', 4)).toBe('2025-W49')
    expect(isoWeekKeyBefore('2026-W06', 5)).toBe('2026-W01')
  })

  it('propaga a chave inválida como null', () => {
    expect(isoWeekKeyBefore('bogus', 1)).toBeNull()
  })
})
describe('ymdIn/dataTimezone (fuso canônico — issue #308)', () => {
  // 22:30 BRT de 30/11/2026 = 2026-12-01T01:30Z — o dia UTC já virou
  const LATE = new Date('2026-12-01T01:30:00Z')

  it('yyyy-mm-dd do instante no fuso — divergente entre UTC e São Paulo', () => {
    expect(ymdIn('America/Sao_Paulo', LATE)).toBe('2026-11-30')
    expect(ymdIn('UTC', LATE)).toBe('2026-12-01')
    expect(ymdIn('America/Sao_Paulo', new Date('2027-01-01T01:30:00Z'))).toBe('2026-12-31')
  })

  it('dataTimezone: metadado válido vale; ausente/inválido cai no fallback explícito', () => {
    expect(dataTimezone('UTC')).toBe('UTC')
    expect(dataTimezone('America/Sao_Paulo')).toBe('America/Sao_Paulo')
    expect(dataTimezone(null)).toBe(FALLBACK_TZ)
    expect(dataTimezone(undefined)).toBe(FALLBACK_TZ)
    expect(dataTimezone('Zona/Inexistente')).toBe(FALLBACK_TZ)
  })

  it('quickRange deriva "hoje" no fuso canônico — 22:30 BRT muda o d7', () => {
    expect(quickRange('d7', LATE, 'America/Sao_Paulo').to).toBe('2026-11-30')
    expect(quickRange('d7', LATE, 'UTC').to).toBe('2026-12-01')
    // virada de ano no fuso canônico
    expect(quickRange('d7', new Date('2027-01-01T01:30:00Z'), 'America/Sao_Paulo').to).toBe('2026-12-31')
  })
})

describe('quickRange', () => {
  // sexta 2026-10-30 — fuso UTC explícito: a semântica de "hoje" é a do fuso
  // canônico (#308) e o caso pinado aqui é o do calendário ISO, não o fuso
  const NOW = new Date(Date.UTC(2026, 9, 30))
  const UTC = 'UTC'

  it('d7 cobre hoje-6..hoje', () => {
    expect(quickRange('d7', NOW, UTC)).toEqual({ from: '2026-10-24', to: '2026-10-30' })
  })

  it('thisWeek = seg..dom da semana ISO atual (2026-W44)', () => {
    expect(quickRange('thisWeek', NOW, UTC)).toEqual({ from: '2026-10-26', to: '2026-11-01' })
  })

  it('lastWeek = seg..dom da semana ISO anterior (2026-W43)', () => {
    expect(quickRange('lastWeek', NOW, UTC)).toEqual({ from: '2026-10-19', to: '2026-10-25' })
  })
})
