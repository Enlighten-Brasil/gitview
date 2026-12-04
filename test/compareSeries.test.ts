import { describe, expect, it } from 'vitest'
import { dailyCommits, relativeCommits, relativeWeeklyCommits } from '../src/compareSeries'
import { dailyRow as row } from './helpers/daily'

/**
 * Séries dos gráficos do comparativo (issue #302) — totais por dia com zeros
 * nos dias vazios e o alinhamento A×B pelo dia relativo (1..N).
 */

describe('dailyCommits', () => {
  it('preenche o calendário inteiro da janela, com 0 nos dias sem commit', () => {
    const rows = [row({ day: '2026-03-01', commits: 2 }), row({ day: '2026-03-01', commits: 3 }), row({ day: '2026-03-03', commits: 1 })]
    const out = dailyCommits(rows, { from: '2026-03-01', to: '2026-03-04' })
    expect(out).toEqual([
      { day: '2026-03-01', commits: 5 },
      { day: '2026-03-02', commits: 0 },
      { day: '2026-03-03', commits: 1 },
      { day: '2026-03-04', commits: 0 },
    ])
  })

  it('ignora linhas fora da janela e respeta o predicado de seleção', () => {
    const rows = [row({ day: '2026-03-01', repo: 'api', commits: 2 }), row({ day: '2026-03-01', repo: 'web', commits: 9 }), row({ day: '2026-02-01', commits: 7 })]
    const out = dailyCommits(rows, { from: '2026-03-01', to: '2026-03-01' }, r => r.repo === 'api')
    expect(out).toEqual([{ day: '2026-03-01', commits: 2 }])
  })
})

describe('relativeCommits', () => {
  it('alinha pelo dia relativo e abre lacuna no lado que já acabou', () => {
    const rows = [
      row({ day: '2026-03-01', commits: 3 }),
      row({ day: '2026-03-03', commits: 1 }),
      row({ day: '2026-02-01', commits: 4 }),
    ]
    // A tem 3 dias (2026-03-01..03), B tem 1 dia (2026-02-01)
    const out = relativeCommits(rows, { from: '2026-03-01', to: '2026-03-03' }, { from: '2026-02-01', to: '2026-02-01' })
    expect(out).toEqual([
      { index: 1, a: 3, b: 4 },
      { index: 2, a: 0, b: null },
      { index: 3, a: 1, b: null },
    ])
  })

  it('zera dias sem dados dentro da janela e abre lacuna depois do fim', () => {
    const out = relativeCommits([], { from: '2026-03-01', to: '2026-03-02' }, { from: '2026-02-01', to: '2026-02-01' })
    expect(out).toEqual([
      { index: 1, a: 0, b: 0 },
      { index: 2, a: 0, b: null },
    ])
  })
})

describe('relativeWeeklyCommits', () => {
  it('agrupa por semana relativa (dias 0–6, 7–13) e soma A×B lado a lado', () => {
    const rows = [
      // A: 2026-03-01..14 (2 semanas) — semana 1 = 5, semana 2 = 3
      row({ day: '2026-03-01', commits: 2 }),
      row({ day: '2026-03-07', commits: 3 }),
      row({ day: '2026-03-08', commits: 3 }),
      // B: 2026-02-01..14 — semana 1 = 4, semana 2 = 1
      row({ day: '2026-02-01', commits: 4 }),
      row({ day: '2026-02-08', commits: 1 }),
    ]
    const out = relativeWeeklyCommits(rows, { from: '2026-03-01', to: '2026-03-14' }, { from: '2026-02-01', to: '2026-02-14' })
    expect(out).toEqual([
      { index: 1, a: 5, b: 4 },
      { index: 2, a: 3, b: 1 },
    ])
  })

  it('janela de 30 dias vira 5 semanas relativas (4 cheias + 2 dias)', () => {
    const out = relativeWeeklyCommits([], { from: '2026-03-01', to: '2026-03-30' }, { from: '2026-02-01', to: '2026-03-02' })
    expect(out).toHaveLength(5)
    expect(out.every(p => p.a === 0)).toBe(true)
  })
})
