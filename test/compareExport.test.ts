import type { DailyRow, MonthlyTypeRow, PullRequest, ReleaseTag } from '../src/types'
import { describe, expect, it } from 'vitest'
import { compareWindows } from '../src/compare'
import { compareFlow } from '../src/compareFlow'
import { compareQueryForStorage, compareQueryOf } from '../src/compareQuery'
import { buildCompareReport } from '../src/compareReport'

/**
 * Estado na URL (issue #303): vocabulário aFrom/aTo/bFrom/bTo sanitizado —
 * completo ou nada, from ≤ to, formato YYYY-MM-DD.
 */

describe('compareQueryOf', () => {
  it('lê o par de janelas completo e válido', () => {
    const q = { aFrom: '2026-11-02', aTo: '2026-12-01', bFrom: '2026-10-03', bTo: '2026-11-01' }
    expect(compareQueryOf(q)).toEqual({
      a: { from: '2026-11-02', to: '2026-12-01' },
      b: { from: '2026-10-03', to: '2026-11-01' },
    })
  })

  it('estado incompleto, formato inválido ou janela invertida → null', () => {
    expect(compareQueryOf({ aFrom: '2026-11-02', aTo: '2026-12-01' })).toBeNull()
    expect(compareQueryOf({ aFrom: '02/11/2026', aTo: '2026-12-01', bFrom: '2026-10-03', bTo: '2026-11-01' })).toBeNull()
    expect(compareQueryOf({ aFrom: '2026-12-01', aTo: '2026-11-02', bFrom: '2026-10-03', bTo: '2026-11-01' })).toBeNull()
    // data inexistente normalizada pelo parser (2026-02-31) é rejeitada
    expect(compareQueryOf({ aFrom: '2026-02-31', aTo: '2026-03-31', bFrom: '2026-10-03', bTo: '2026-11-01' })).toBeNull()
    expect(compareQueryOf({})).toBeNull()
  })

  it('round-trip: serialize → parse devolve o mesmo estado', () => {
    const state = { a: { from: '2026-11-02', to: '2026-12-01' }, b: { from: '2026-10-03', to: '2026-11-01' } }
    expect(compareQueryOf(compareQueryForStorage(state))).toEqual(state)
    expect(compareQueryForStorage(state)).toEqual({ aFrom: '2026-11-02', aTo: '2026-12-01', bFrom: '2026-10-03', bTo: '2026-11-01' })
  })
})

describe('buildCompareReport', () => {
  const rows: DailyRow[] = [
    { day: '2026-11-05', repo: 'api', author: 'Ana', commits: 2, additions: 10, deletions: 1, weekend: 0, night: 1 },
    { day: '2026-10-05', repo: 'web', author: 'Beto', commits: 1, additions: 4, deletions: 0, weekend: 1, night: 0 },
  ]
  const labels = {
    title: 'Comparativo',
    windows: 'Janelas',
    windowA: 'Janela A',
    windowB: 'Janela B',
    metrics: 'Resumo',
    flow: 'Fluxo',
    authors: 'Evolução por dev',
    repos: 'Evolução por repo',
    metric: { commits: 'Commits', additions: 'Linhas +', deletions: 'Linhas −', activeDays: 'Dias ativos', commitsPerActiveDay: 'Commits/dia', authors: 'Devs', repos: 'Repos', weekendShare: 'Fim de semana', nightShare: 'Madrugada' },
    prMerged: 'PRs mergeados',
    prOpened: 'PRs abertos',
    prCycle: 'Cycle time',
    prReviews: 'Reviews',
    prNoReview: 'Sem review',
    releaseCount: 'Releases',
    releaseCadence: 'Cadência',
    entityDev: 'Dev',
    entityRepo: 'Repo',
    colMetric: 'Métrica',
    colA: 'A',
    colB: 'B',
    colDelta: 'Δ',
    colPct: '%',
    newLabel: 'novo',
    caveatPr: 'caveat PRs',
    caveatTypes: 'caveat tipos',
  }

  it('gera o markdown com janelas, tabela de métricas e tabelas de evolução', () => {
    const result = compareWindows(rows, { from: '2026-11-01', to: '2026-11-30' }, { from: '2026-10-01', to: '2026-10-31' })
    const { title, markdown } = buildCompareReport({
      a: { from: '2026-11-01', to: '2026-11-30' },
      b: { from: '2026-10-01', to: '2026-10-31' },
      result,
      flow: null,
      labels,
    })
    expect(title).toContain('Comparativo')
    expect(markdown).toContain('# Comparativo')
    expect(markdown).toContain('**Janela A:** 2026-11-01 – 2026-11-30')
    expect(markdown).toContain('## Resumo')
    expect(markdown).toContain('| Commits | 2 | 1 | +1 | +100% |')
    expect(markdown).toContain('## Evolução por dev')
    expect(markdown).toContain('| Ana | 2 | 0 | +2 | novo |')
    expect(markdown).toContain('## Evolução por repo')
    // sem fluxo: nada de seção/caveat de PR
    expect(markdown).not.toContain('## Fluxo')
  })

  it('com fluxo inclui a tabela de PRs/releases e os caveats', () => {
    const prs: PullRequest[] = [{ repo: 'api', number: 1, title: 't', url: 'u', state: 'MERGED', draft: false, author: 'Ana', createdAt: '2026-11-01T00:00:00Z', mergedAt: '2026-11-03T00:00:00Z', additions: 1, deletions: 1, changedFiles: 1, reviews: [] }]
    const tags: ReleaseTag[] = [{ tag: 'v1', date: '2026-10-05T00:00:00Z', commits: 1, name: null, notes: null, prerelease: false, url: null }]
    const types: MonthlyTypeRow[] = [{ month: '2026-11', repo: 'api', author: 'Ana', type: 'feat', commits: 2 }]
    const flow = compareFlow(prs, tags, types, { from: '2026-11-01', to: '2026-11-30' }, { from: '2026-10-01', to: '2026-10-31' })
    const result = compareWindows(rows, { from: '2026-11-01', to: '2026-11-30' }, { from: '2026-10-01', to: '2026-10-31' })
    const { markdown } = buildCompareReport({ a: { from: '2026-11-01', to: '2026-11-30' }, b: { from: '2026-10-01', to: '2026-10-31' }, result, flow, labels })
    expect(markdown).toContain('## Fluxo')
    expect(markdown).toContain('| PRs mergeados | 1 | 0 | +1 | novo |')
    expect(markdown).toContain('| Releases | 0 | 1 | -1 | -100% |')
    expect(markdown).toContain('> caveat PRs')
    expect(markdown).toContain('> caveat tipos')
  })
})
