import { describe, expect, it } from 'vitest'
import {
  compareWindows,
  dashboardPresetWindow,
  inWindow,
  lastNDaysWindow,
  metricDelta,

  metricsForWindow,

  monthToDateWindow,

  pairFromWindow,

  presetPair,

  previousCalendarMonthWindow,

  previousCalendarQuarterWindow,

  previousWindow,

  quarterToDateWindow,
  samePeriodLastYearWindow,
  todayYmd,
  windowLengthDays,
  ytdWindow,
} from '../src/compare'
import { dailyRow as row } from './helpers/daily'

/**
 * Motor puro do comparativo entre duas janelas (issue #300, épica #299) —
 * métricas por janela, deltas A×B com semântica de zero, decomposição por
 * autor/repo e a janela anterior equivalente.
 */

describe('windowLengthDays', () => {
  it('conta as duas pontas (inclusivo)', () => {
    expect(windowLengthDays({ from: '2026-01-01', to: '2026-01-01' })).toBe(1)
    expect(windowLengthDays({ from: '2026-01-01', to: '2026-01-31' })).toBe(31)
    expect(windowLengthDays({ from: '2026-02-01', to: '2026-03-01' })).toBe(29) // 2026 não bissexto
    expect(windowLengthDays({ from: '2024-02-01', to: '2024-03-01' })).toBe(30)
  })

  it('janela invertida ou formato inválido devolve 0', () => {
    expect(windowLengthDays({ from: '2026-01-31', to: '2026-01-01' })).toBe(0)
    expect(windowLengthDays({ from: '31-01-2026', to: '2026-01-31' })).toBe(0)
    expect(windowLengthDays({ from: '2026-01-01', to: '2026-13-01' })).toBe(0)
    expect(windowLengthDays({ from: '2026-02-31', to: '2026-02-31' })).toBe(0)
  })
})

describe('previousWindow', () => {
  it('mesma extensão, terminando no dia anterior ao início', () => {
    expect(previousWindow({ from: '2026-03-10', to: '2026-03-16' }))
      .toEqual({ from: '2026-03-03', to: '2026-03-09' })
  })

  it('atravessa virada de mês/ano com aritmética de dia', () => {
    expect(previousWindow({ from: '2026-01-01', to: '2026-01-31' }))
      .toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(previousWindow({ from: '2026-03-01', to: '2026-03-01' }))
      .toEqual({ from: '2026-02-28', to: '2026-02-28' })
  })

  it('janela inválida devolve ela mesma', () => {
    expect(previousWindow({ from: '2026-01-10', to: '2026-01-01' }))
      .toEqual({ from: '2026-01-10', to: '2026-01-01' })
    expect(previousWindow({ from: '2026-02-31', to: '2026-02-31' }))
      .toEqual({ from: '2026-02-31', to: '2026-02-31' })
  })
})

describe('lastNDaysWindow / pairFromWindow', () => {
  it('janela dos últimos N dias termina em today e é inclusiva', () => {
    expect(lastNDaysWindow(30, '2026-03-31')).toEqual({ from: '2026-03-02', to: '2026-03-31' })
    expect(lastNDaysWindow(1, '2026-03-31')).toEqual({ from: '2026-03-31', to: '2026-03-31' })
    expect(lastNDaysWindow(30, '2026-01-15')).toEqual({ from: '2025-12-17', to: '2026-01-15' })
  })

  it('n inválido ou data fora do formato cai na janela de 1 dia', () => {
    expect(lastNDaysWindow(0, '2026-03-31')).toEqual({ from: '2026-03-31', to: '2026-03-31' })
    expect(lastNDaysWindow(30, '31/03/2026')).toEqual({ from: '31/03/2026', to: '31/03/2026' })
  })

  it('pairFromWindow deriva B como a janela anterior equivalente', () => {
    const pair = pairFromWindow({ from: '2026-03-10', to: '2026-03-16' })
    expect(pair.a).toEqual({ from: '2026-03-10', to: '2026-03-16' })
    expect(pair.b).toEqual({ from: '2026-03-03', to: '2026-03-09' })
  })
})

describe('dashboardPresetWindow', () => {
  it('alinha o início ao mês do cutoff, como os agregados do dashboard', () => {
    expect(dashboardPresetWindow('2025-12-03', '2026-12-03'))
      .toEqual({ from: '2025-12-01', to: '2026-12-03' })
    expect(dashboardPresetWindow('2026-01-31', '2026-03-02'))
      .toEqual({ from: '2026-01-01', to: '2026-03-02' })
  })
})

describe('todayYmd (fuso canônico — issue #308)', () => {
  const BR = 'America/Sao_Paulo'
  // 22:30 BRT de 30/11 = 2026-12-01T01:30Z — o dia UTC já virou, o canônico não
  const LATE = new Date('2026-12-01T01:30:00Z')

  it('22:30 em São Paulo ainda é 30/11; em UTC, o mesmo instante é 01/12', () => {
    expect(todayYmd(LATE, BR)).toBe('2026-11-30')
    expect(todayYmd(LATE, 'UTC')).toBe('2026-12-01')
  })

  it('virada de ano: 22:30 BRT de 31/12 continua no ano anterior', () => {
    const nye = new Date('2027-01-01T01:30:00Z')
    expect(todayYmd(nye, BR)).toBe('2026-12-31')
    expect(todayYmd(nye, 'UTC')).toBe('2027-01-01')
  })

  it('fallback do parâmetro é o fuso canônico default (São Paulo)', () => {
    expect(todayYmd(LATE)).toBe('2026-11-30')
  })
})

describe('inWindow', () => {
  it('é inclusivo nas duas pontas e rejeita dia fora do formato', () => {
    const w = { from: '2026-01-10', to: '2026-01-12' }
    expect(inWindow('2026-01-10', w)).toBe(true)
    expect(inWindow('2026-01-12', w)).toBe(true)
    expect(inWindow('2026-01-09', w)).toBe(false)
    expect(inWindow('2026-01-13', w)).toBe(false)
    expect(inWindow('10-01-2026', w)).toBe(false)
  })
})

describe('metricDelta', () => {
  it('pct é delta ÷ B — negativo quando cai', () => {
    expect(metricDelta(8, 10)).toEqual({ a: 8, b: 10, delta: -2, pct: -0.2 })
  })

  it('nunca divide por B = 0 — pct null mesmo com A > 0', () => {
    expect(metricDelta(5, 0)).toEqual({ a: 5, b: 0, delta: 5, pct: null })
    expect(metricDelta(0, 0)).toEqual({ a: 0, b: 0, delta: 0, pct: null })
  })
})

describe('metricsForWindow', () => {
  it('soma contagens e conta dias/autores/repos distintos', () => {
    const rows = [
      row({ day: '2026-01-01', commits: 2, additions: 10, deletions: 3, weekend: 2, night: 1 }),
      row({ day: '2026-01-01', repo: 'web', author: 'Beto', commits: 1 }),
      row({ day: '2026-01-02', author: 'Ana', commits: 3, night: 3 }),
    ]
    const m = metricsForWindow(rows, { from: '2026-01-01', to: '2026-01-31' })
    expect(m.commits).toBe(6)
    expect(m.additions).toBe(10)
    expect(m.deletions).toBe(3)
    expect(m.weekend).toBe(2)
    expect(m.night).toBe(4)
    expect(m.activeDays).toBe(2) // 01-01 e 01-02
    expect(m.authors).toBe(2)
    expect(m.repos).toBe(2)
    expect(m.commitsPerActiveDay).toBe(3) // 6 commits em 2 dias
  })

  it('linhas fora da janela ficam de fora; sem dados as métricas zeram', () => {
    const rows = [row({ day: '2025-12-31', commits: 9 }), row({ day: '2026-02-01', commits: 9 })]
    const m = metricsForWindow(rows, { from: '2026-01-01', to: '2026-01-31' })
    expect(m).toEqual({
      commits: 0,
      additions: 0,
      deletions: 0,
      activeDays: 0,
      authors: 0,
      repos: 0,
      weekend: 0,
      night: 0,
      commitsPerActiveDay: 0,
      weekendShare: 0,
      nightShare: 0,
    })
  })

  it('o predicado de seleção filtra as linhas (repo/autor/escopo)', () => {
    const rows = [
      row({ day: '2026-01-01', repo: 'api', commits: 2 }),
      row({ day: '2026-01-02', repo: 'web', commits: 5 }),
    ]
    const m = metricsForWindow(rows, { from: '2026-01-01', to: '2026-01-31' }, r => r.repo === 'api')
    expect(m.commits).toBe(2)
    expect(m.repos).toBe(1)
  })
})

describe('taxas de off-hours (issue #301)', () => {
  it('weekend/night viram taxa sobre commits — e zeram sem commits', () => {
    const rows = [
      row({ day: '2026-03-01', commits: 4, weekend: 1, night: 2 }),
      row({ day: '2026-03-02', commits: 4 }),
    ]
    const m = metricsForWindow(rows, { from: '2026-03-01', to: '2026-03-31' })
    expect(m.weekend).toBe(1)
    expect(m.night).toBe(2)
    expect(m.weekendShare).toBe(0.125) // 1 ÷ 8
    expect(m.nightShare).toBe(0.25) // 2 ÷ 8
    const empty = metricsForWindow([], { from: '2026-03-01', to: '2026-03-31' })
    expect(empty.weekendShare).toBe(0) // sem commits a taxa é 0, nunca NaN
    expect(empty.nightShare).toBe(0)
  })
})

describe('predicados de seleção (aceitação da #300)', () => {
  const rows = [
    row({ day: '2026-03-01', author: 'Ana', repo: 'api', commits: 2 }),
    row({ day: '2026-03-01', author: 'Beto', repo: 'web', commits: 3, scope: 'integration' }),
  ]

  it('filtra por autor', () => {
    const r = compareWindows(rows, { from: '2026-03-01', to: '2026-03-31' }, { from: '2026-02-01', to: '2026-02-28' }, x => x.author === 'Ana')
    expect(r.a.commits).toBe(2)
    expect(r.byAuthor.map(e => e.key)).toEqual(['Ana'])
  })

  it('filtra bots (predicado injetado com o mesmo formato do dashboard)', () => {
    const bots = new Set(['Beto'])
    const r = compareWindows(rows, { from: '2026-03-01', to: '2026-03-31' }, { from: '2026-02-01', to: '2026-02-28' }, x => !bots.has(x.author))
    expect(r.a.commits).toBe(2)
    expect(r.a.authors).toBe(1)
  })

  it('filtra escopo de ref (codificação omit-prod: sem scope = prod)', () => {
    const prod = compareWindows(rows, { from: '2026-03-01', to: '2026-03-31' }, { from: '2026-02-01', to: '2026-02-28' }, x => x.scope === undefined)
    const progress = compareWindows(rows, { from: '2026-03-01', to: '2026-03-31' }, { from: '2026-02-01', to: '2026-02-28' }, x => x.scope !== undefined)
    expect(prod.a.commits).toBe(2)
    expect(progress.a.commits).toBe(3)
  })

  it('dias ativos deduplicam por dia canônico, sem deslocamento por fuso', () => {
    // três linhas no MESMO dia canônico (repos/autores diferentes) = 1 dia ativo
    const same = [
      row({ day: '2026-03-01', author: 'Ana', repo: 'api', commits: 1 }),
      row({ day: '2026-03-01', author: 'Beto', repo: 'api', commits: 1 }),
      row({ day: '2026-03-01', author: 'Ana', repo: 'web', commits: 1 }),
    ]
    const m = metricsForWindow(same, { from: '2026-03-01', to: '2026-03-01' })
    expect(m.activeDays).toBe(1)
    expect(m.commits).toBe(3)
    expect(m.commitsPerActiveDay).toBe(3)
  })

  it('janelas idênticas (A=B) zeram todos os deltas', () => {
    const w = { from: '2026-03-01', to: '2026-03-31' }
    const r = compareWindows(rows, w, w)
    for (const d of Object.values(r.deltas)) {
      expect(d.delta).toBe(0)
      // pct de métrica com B = 0 continua null por contrato (nunca divide por zero)
      expect(d.pct ?? 0).toBe(0)
    }
  })
})

describe('presets de calendário (issue #301 — mês/trimestre/ano)', () => {
  it('mês atual × mês anterior bate com o mês calendário — fev/2024 bissexto inteiro', () => {
    const pair = presetPair('month', '2024-03-31')
    expect(pair.a).toEqual({ from: '2024-03-01', to: '2024-03-31' })
    expect(pair.b).toEqual({ from: '2024-02-01', to: '2024-02-29' }) // 29 dias
  })

  it('janeiro recua pra dezembro do ano anterior (virada de ano)', () => {
    expect(previousCalendarMonthWindow('2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(monthToDateWindow('2026-01-15')).toEqual({ from: '2026-01-01', to: '2026-01-15' })
  })

  it('trimestre × trimestre anterior com virada de ano (Q1 → Q4)', () => {
    expect(quarterToDateWindow('2026-02-10')).toEqual({ from: '2026-01-01', to: '2026-02-10' })
    expect(previousCalendarQuarterWindow('2026-02-10')).toEqual({ from: '2025-10-01', to: '2025-12-31' })
    expect(previousCalendarQuarterWindow('2026-05-10')).toEqual({ from: '2026-01-01', to: '2026-03-31' })
  })

  it('ano × mesmo período do ano passado — 29/fev clampa pro fim de fevereiro', () => {
    expect(ytdWindow('2026-06-15')).toEqual({ from: '2026-01-01', to: '2026-06-15' })
    expect(samePeriodLastYearWindow('2026-06-15')).toEqual({ from: '2025-01-01', to: '2025-06-15' })
    expect(samePeriodLastYearWindow('2028-02-29')).toEqual({ from: '2027-01-01', to: '2027-02-28' })
    expect(samePeriodLastYearWindow('2025-02-28')).toEqual({ from: '2024-01-01', to: '2024-02-28' })
  })
})

describe('compareWindows', () => {
  const rows = [
    // janela A (mar): Ana 4, Beto 2
    row({ day: '2026-03-01', author: 'Ana', commits: 3, additions: 30 }),
    row({ day: '2026-03-10', author: 'Ana', commits: 1 }),
    row({ day: '2026-03-10', author: 'Beto', repo: 'web', commits: 2 }),
    // janela B (fev): Ana 2
    row({ day: '2026-02-10', author: 'Ana', commits: 2, deletions: 7 }),
    // fora das janelas
    row({ day: '2026-01-01', author: 'Ana', commits: 99 }),
  ]
  const a = { from: '2026-03-01', to: '2026-03-31' }
  const b = { from: '2026-02-01', to: '2026-02-28' }

  it('devolve métricas dos dois lados e deltas coerentes', () => {
    const r = compareWindows(rows, a, b)
    expect(r.a.commits).toBe(6)
    expect(r.b.commits).toBe(2)
    expect(r.deltas.commits).toEqual({ a: 6, b: 2, delta: 4, pct: 2 })
    expect(r.deltas.additions).toEqual({ a: 30, b: 0, delta: 30, pct: null }) // B = 0
    expect(r.deltas.deletions).toEqual({ a: 0, b: 7, delta: -7, pct: -1 })
    expect(r.deltas.activeDays).toEqual({ a: 2, b: 1, delta: 1, pct: 1 })
  })

  it('janelas sobrepostas contam nas duas (decisão documentada)', () => {
    const overlap = [row({ day: '2026-03-10', commits: 4 })]
    const r = compareWindows(
      overlap,
      { from: '2026-03-01', to: '2026-03-31' },
      { from: '2026-03-10', to: '2026-04-10' },
    )
    expect(r.a.commits).toBe(4)
    expect(r.b.commits).toBe(4)
  })

  it('por autor: entidade de um lado só zera o outro; ordenação por evolução', () => {
    const r = compareWindows(rows, a, b)
    // Beto aparece só em A (delta +2), Ana evolui +2 (4−2) — desempate pelo nome
    expect(r.byAuthor.map(e => e.key)).toEqual(['Ana', 'Beto'])
    const ana = r.byAuthor[0]
    expect(ana.commits).toEqual({ a: 4, b: 2, delta: 2, pct: 1 })
    expect(ana.activeDays).toEqual({ a: 2, b: 1, delta: 1, pct: 1 })
    const beto = r.byAuthor[1]
    expect(beto.commits).toEqual({ a: 2, b: 0, delta: 2, pct: null })
  })

  it('por repo: mesma lógica, chaves por repo', () => {
    const r = compareWindows(rows, a, b)
    expect(r.byRepo.map(e => e.key)).toEqual(['api', 'web'])
    expect(r.byRepo[1].commits).toEqual({ a: 2, b: 0, delta: 2, pct: null })
  })

  it('o predicado vale para as duas janelas e para as decomposições', () => {
    const r = compareWindows(rows, a, b, x => x.repo === 'api')
    expect(r.a.commits).toBe(4) // web excluída
    expect(r.byRepo.map(e => e.key)).toEqual(['api'])
    expect(r.byAuthor.map(e => e.key)).toEqual(['Ana'])
  })

  it('sem linhas tudo zera e os deltas também', () => {
    const r = compareWindows([], a, b)
    expect(r.a.commits).toBe(0)
    expect(r.deltas.commits).toEqual({ a: 0, b: 0, delta: 0, pct: null })
    expect(r.byAuthor).toEqual([])
    expect(r.byRepo).toEqual([])
  })
})
