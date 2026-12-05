import { describe, expect, it } from 'vitest'
import { buildEvolution } from '../src/evolution'

const rows = [
  { period: '2026-W01', author: 'Ana', commits: 2 },
  { period: '2026-W02', author: 'Ana', commits: 3 },
  { period: '2026-W01', author: 'Beto', commits: 5 },
  { period: '2026-W01', author: 'Ana', commits: 1 },
  { period: '2026-W03', author: 'Cris', commits: 4 },
]

describe('buildEvolution — evolução por dev/time', () => {
  it('agrega por período×dev, preenche semanas sem commit com 0 e ordena pelo total', () => {
    const out = buildEvolution(rows, { topN: 3 })
    expect(out.periods).toEqual(['2026-W01', '2026-W02', '2026-W03'])
    expect(out.totalEntities).toBe(3)
    expect(out.series.map(s => [s.name, s.values, s.total])).toEqual([
      ['Ana', [3, 3, 0], 6],
      ['Beto', [5, 0, 0], 5],
      ['Cris', [0, 0, 4], 4],
    ])
  })

  it('topN corta o ranking, mas totalEntities preserva o universo', () => {
    const out = buildEvolution(rows, { topN: 1 })
    expect(out.series).toHaveLength(1)
    expect(out.series[0].name).toBe('Ana')
    expect(out.totalEntities).toBe(3)
  })

  it('modo time soma commits dos membros e conta para cada time do dev', () => {
    const teamByAuthor = new Map([
      ['Ana', ['Backend', 'Plataforma']],
      ['Beto', ['Backend']],
      // Cris sem time: fora da visão por equipe
    ])
    const out = buildEvolution(rows, { entity: 'team', topN: 5, teamByAuthor })
    expect(out.totalEntities).toBe(2)
    expect(out.series.map(s => [s.name, s.values, s.total])).toEqual([
      ['Backend', [8, 3, 0], 11],
      ['Plataforma', [3, 3, 0], 6],
    ])
  })

  it('sem linhas devolve calendário e séries vazios', () => {
    expect(buildEvolution([], {})).toEqual({ periods: [], series: [], totalEntities: 0 })
  })
})
