import type { MonthlyTypeRow, PullRequest, ReleaseTag } from '../src/types'
import { describe, expect, it } from 'vitest'
import { compareFlow, prsForWindow, releasesForWindow, typeMix } from '../src/compareFlow'

/**
 * Métricas de fluxo do comparativo (issue #302) — PRs (merged/abertos/cycle
 * mediano/reviews/merge sem review, regra da casa), releases (quantidade e
 * cadência) e mix de tipos por mês.
 */

function pr(partial: Partial<PullRequest> & Pick<PullRequest, 'createdAt'>): PullRequest {
  return {
    repo: 'api',
    number: 1,
    title: 't',
    url: 'u',
    state: 'MERGED',
    draft: false,
    author: 'Ana',
    mergedAt: partial.mergedAt ?? partial.createdAt,
    additions: 0,
    deletions: 0,
    changedFiles: 1,
    reviews: [],
    ...partial,
  }
}

const W = { from: '2026-03-01', to: '2026-03-31' }
const WB = { from: '2026-02-01', to: '2026-02-28' }

describe('prsForWindow', () => {
  it('conta merges e aberturas pelo dia canônico da janela', () => {
    const prs = [
      pr({ createdAt: '2026-02-20T10:00:00Z', mergedAt: '2026-03-05T10:00:00Z' }), // merge em A, aberto em B
      pr({ createdAt: '2026-03-01T00:00:00Z', mergedAt: '2026-03-31T23:59:00Z' }), // tudo em A (pontas inclusas)
      pr({ createdAt: '2026-04-01T00:00:00Z', mergedAt: null, state: 'OPEN' }), // fora
    ]
    const m = prsForWindow(prs, W)
    expect(m.merged).toBe(2)
    expect(m.opened).toBe(1)
  })

  it('cycle time é a mediana em horas (criação → merge), null sem merges', () => {
    const prs = [
      pr({ createdAt: '2026-03-01T00:00:00Z', mergedAt: '2026-03-03T00:00:00Z' }), // 48h
      pr({ createdAt: '2026-03-01T00:00:00Z', mergedAt: '2026-03-02T00:00:00Z' }), // 24h
      pr({ createdAt: '2026-03-01T00:00:00Z', mergedAt: '2026-03-05T00:00:00Z' }), // 96h
    ]
    expect(prsForWindow(prs, W).cycleMedianHours).toBe(48)
    expect(prsForWindow([], W).cycleMedianHours).toBeNull()
  })

  it('merge sem review = sem review de outra pessoa não-bot (regra da casa)', () => {
    const base = { createdAt: '2026-03-01T00:00:00Z', mergedAt: '2026-03-02T00:00:00Z' }
    const prs = [
      pr({ ...base, reviews: [] }), // sem review
      pr({ ...base, reviews: [{ author: 'Ana', state: 'APPROVED', submittedAt: '2026-03-01T12:00:00Z' }] }), // review própria não conta
      pr({ ...base, reviews: [{ author: 'Beto', state: 'APPROVED', submittedAt: '2026-03-01T12:00:00Z' }] }), // review de terceiro conta
      pr({ ...base, reviews: [{ author: 'codecov', state: 'COMMENTED', submittedAt: '2026-03-01T12:00:00Z' }] }), // bot não conta
    ]
    const isBot = (login: string): boolean => login === 'codecov'
    const m = prsForWindow(prs, W, undefined, isBot)
    expect(m.mergedWithoutReview).toBe(3) // sem review, própria e bot
    expect(m.reviews).toBe(1) // KPI canônico: só a review externa não-bot (Beto)
  })

  it('reviews contam pelo submittedAt e o predicado vale para PRs e reviews', () => {
    const prs = [
      pr({
        repo: 'api',
        createdAt: '2026-02-01T00:00:00Z',
        mergedAt: '2026-03-10T00:00:00Z',
        reviews: [
          { author: 'Beto', state: 'APPROVED', submittedAt: '2026-03-05T00:00:00Z' },
          { author: 'Beto', state: 'COMMENTED', submittedAt: '2026-01-05T00:00:00Z' }, // fora
        ],
      }),
      pr({ repo: 'web', createdAt: '2026-03-02T00:00:00Z', mergedAt: '2026-03-03T00:00:00Z' }),
    ]
    const m = prsForWindow(prs, W, x => x.repo === 'api')
    expect(m.reviews).toBe(1)
    expect(m.merged).toBe(1)
  })

  it('reviews do KPI excluem self-review e bots (regra canônica de reviewsByDev)', () => {
    const prs = [
      pr({
        createdAt: '2026-03-01T00:00:00Z',
        mergedAt: '2026-03-02T00:00:00Z',
        reviews: [
          { author: 'Ana', state: 'APPROVED', submittedAt: '2026-03-01T12:00:00Z' }, // self-review: fora
          { author: 'robot[bot]', state: 'APPROVED', submittedAt: '2026-03-01T13:00:00Z' }, // bot: fora
          { author: 'Beto', state: 'APPROVED', submittedAt: '2026-03-01T14:00:00Z' }, // válida
        ],
      }),
    ]
    const m = prsForWindow(prs, W, undefined, login => login.includes('bot'))
    expect(m.reviews).toBe(1)
    expect(m.mergedWithoutReview).toBe(0)
  })
})

describe('releasesForWindow', () => {
  const tag = (date: string, prerelease = false): ReleaseTag =>
    ({ tag: 'v1', date, commits: 1, name: null, notes: null, prerelease, url: null })

  it('conta releases não-pré e calcula a cadência média em dias', () => {
    const tags = [tag('2026-03-01T00:00:00Z'), tag('2026-03-11T00:00:00Z'), tag('2026-03-21T00:00:00Z'), tag('2026-03-05T00:00:00Z', true)]
    const m = releasesForWindow(tags, W)
    expect(m.releases).toBe(3) // prerelease fora
    expect(m.cadenceDays).toBe(10) // (10 + 10) / 2
  })

  it('menos de 2 releases → cadência null', () => {
    expect(releasesForWindow([tag('2026-03-05T00:00:00Z')], W)).toEqual({ releases: 1, cadenceDays: null })
    expect(releasesForWindow([], W)).toEqual({ releases: 0, cadenceDays: null })
  })
})

describe('typeMix / compareFlow', () => {
  const rows: MonthlyTypeRow[] = [
    { month: '2026-03', repo: 'api', author: 'Ana', type: 'feat', commits: 7 },
    { month: '2026-03', repo: 'api', author: 'Ana', type: 'fix', commits: 3 },
    { month: '2026-02', repo: 'api', author: 'Ana', type: 'feat', commits: 2 },
    { month: '2025-01', repo: 'api', author: 'Ana', type: 'chore', commits: 99 }, // fora
  ]

  it('mix por tipo nas duas janelas, meses que tocam entram inteiros', () => {
    const mix = typeMix(rows, W, WB)
    expect(mix).toEqual([
      { key: 'feat', a: 7, b: 2 },
      { key: 'fix', a: 3, b: 0 },
    ])
  })

  it('compareFlow agrega PRs, releases e tipos — cycle null vira delta zero', () => {
    const prs = [pr({ createdAt: '2026-03-01T00:00:00Z', mergedAt: '2026-03-02T00:00:00Z' })]
    const tags: ReleaseTag[] = [{ tag: 'v1', date: '2026-02-05T00:00:00Z', commits: 1, name: null, notes: null, prerelease: false, url: null }]
    const r = compareFlow(prs, tags, rows, W, WB)
    expect(r.a.merged).toBe(1)
    expect(r.b.merged).toBe(0)
    expect(r.deltas.merged).toEqual({ a: 1, b: 0, delta: 1, pct: null })
    expect(r.deltas.cycleMedianHours).toEqual({ a: 24, b: 0, delta: 24, pct: null })
    expect(r.releases.a.releases).toBe(0)
    expect(r.releases.b.releases).toBe(1)
    expect(r.types.map(x => x.key)).toEqual(['feat', 'fix'])
  })
})
