import type { DailyRow } from '../src/types'
import { describe, expect, it } from 'vitest'
import { dailyCommits, relativeCommits } from '../src/compareSeries'

/**
 * Séries dos gráficos do comparativo (issue #302) — totais por dia com zeros
 * nos dias vazios e o alinhamento A×B pelo dia relativo (1..N).
 */

function row(partial: Partial<DailyRow> & Pick<DailyRow, 'day'>): DailyRow {
  return {
    repo: 'api',
    author: 'Ana',
    commits: 1,
    additions: 0,
    deletions: 0,
    weekend: 0,
    night: 0,
    ...partial,
  }
}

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
  it('alinha pelo dia relativo e zera o lado que já acabou', () => {
    const rows = [
      row({ day: '2026-03-01', commits: 3 }),
      row({ day: '2026-03-03', commits: 1 }),
      row({ day: '2026-02-01', commits: 4 }),
    ]
    // A tem 3 dias (2026-03-01..03), B tem 1 dia (2026-02-01)
    const out = relativeCommits(rows, { from: '2026-03-01', to: '2026-03-03' }, { from: '2026-02-01', to: '2026-02-01' })
    expect(out).toEqual([
      { index: 1, a: 3, b: 4 },
      { index: 2, a: 0, b: 0 },
      { index: 3, a: 1, b: 0 },
    ])
  })

  it('janelas sem dados geram série zerada com o tamanho da janela', () => {
    const out = relativeCommits([], { from: '2026-03-01', to: '2026-03-02' }, { from: '2026-02-01', to: '2026-02-01' })
    expect(out).toEqual([
      { index: 1, a: 0, b: 0 },
      { index: 2, a: 0, b: 0 },
    ])
  })
})
