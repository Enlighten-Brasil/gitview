import type { AggregateCommitRow } from '../scripts/lib/collect-core'
import { describe, expect, it } from 'vitest'
import { aggregateCommits, buildRecentCommits, calcStreaks, canonParts, commitType, createPartsFormat, dayKeyOf, heatmapCutoffKey, isoWeekKeyOf, monthKeyOf, nextDayKey, validateTimezone } from '../scripts/lib/collect-core'

/**
 * Núcleo de agregação do coletor (#324) — o passe que antes vivia dentro do
 * collect.ts (auto-executava main no import) agora é puro e testável com
 * fixtures inline. Cada caso espelha uma regra documentada do AGENTS.md.
 */

const TZ = 'America/Sao_Paulo'
const fmt = createPartsFormat(TZ)

function row(over: Partial<AggregateCommitRow> = {}): AggregateCommitRow {
  return {
    repo: 'demo-api',
    hash: 'a'.repeat(40),
    author: 'Ana',
    email: 'ana@example.test',
    date: '2026-10-16T02:00:00.000Z', // 2026-10-15 23:00 em São Paulo (UTC-3)
    subject: 'feat: algo',
    additions: 10,
    deletions: 2,
    scope: 'prod',
    ...over,
  }
}

const opts = {
  generatedAt: '2026-12-01T00:00:00.000Z',
  timezone: TZ,
  heatmapCutoff: '2024-12',
  repos: ['demo-api', 'demo-web'],
  repoUrls: { 'demo-api': 'https://github.com/acme/demo-api' },
  isBot: (name: string) => /\[bot\]$/i.test(name),
}

describe('calendário canônico (fuso)', () => {
  it('canonParts usa o fuso canônico, não UTC nem o relógio local', () => {
    const cp = canonParts(fmt, new Date('2026-10-16T02:00:00.000Z'))
    expect({ y: cp.y, m: cp.m, d: cp.d, h: cp.h }).toEqual({ y: 2026, m: 10, d: 15, h: 23 })
    expect(dayKeyOf(cp)).toBe('2026-10-15')
    expect(monthKeyOf(cp)).toBe('2026-10')
  })

  it('isoWeekKeyOf: segunda 2026-01-05 → W02; 2026-01-01 (quinta) → W01 do mesmo ano', () => {
    expect(isoWeekKeyOf({ y: 2026, m: 1, d: 5, h: 12, weekday: 0 })).toBe('2026-W02')
    expect(isoWeekKeyOf({ y: 2026, m: 1, d: 1, h: 12, weekday: 4 })).toBe('2026-W01')
    // 2025-12-29 (segunda) pertence à semana ISO 1 de 2026
    expect(isoWeekKeyOf({ y: 2025, m: 12, d: 29, h: 12, weekday: 0 })).toBe('2026-W01')
  })

  it('nextDayKey atravessa mês, ano e bissexto', () => {
    expect(nextDayKey('2026-12-31')).toBe('2027-01-01')
    expect(nextDayKey('2024-02-28')).toBe('2024-02-29')
    expect(nextDayKey('2024-02-29')).toBe('2024-03-01')
  })

  it('calcStreaks: streak atual e recorde', () => {
    expect(calcStreaks(new Set(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-10']))).toEqual({ streak: 1, longestStreak: 3 })
    expect(calcStreaks(new Set())).toEqual({ streak: 0, longestStreak: 0 })
    expect(calcStreaks(new Set(['2026-01-01']))).toEqual({ streak: 1, longestStreak: 1 })
  })

  it('validateTimezone aceita IANA e cai no default com aviso', () => {
    const warns: string[] = []
    expect(validateTimezone('UTC', m => warns.push(m))).toBe('UTC')
    expect(validateTimezone(undefined, m => warns.push(m))).toBe(TZ)
    expect(validateTimezone('Nope/Zone', m => warns.push(m))).toBe(TZ)
    expect(warns.some(w => w.includes('inválido'))).toBe(true)
  })

  it('heatmapCutoffKey: agora menos 24 meses de calendário (UTC)', () => {
    expect(heatmapCutoffKey(new Date('2026-12-19T15:00:00.000Z'))).toBe('2024-12')
    expect(heatmapCutoffKey(new Date('2026-01-01T00:00:00.000Z'))).toBe('2024-01')
  })
})

describe('commitType', () => {
  it('extrai o prefixo conventional e cai em outros', () => {
    expect(commitType('feat: x')).toBe('feat')
    expect(commitType('fix(scope): x')).toBe('fix')
    expect(commitType('refactor!: x')).toBe('refactor')
    expect(commitType('Feat: x')).toBe('feat')
    expect(commitType('chore: x')).toBe('chore')
    expect(commitType('docs: x')).toBe('docs')
    expect(commitType('wip: x')).toBe('outros')
    expect(commitType('sem prefixo')).toBe('outros')
  })
})

describe('aggregateCommits', () => {
  it('buckets no fuso canônico: 02:00Z de 16/10 vira dia 15 e semana 2026-W42', () => {
    const out = aggregateCommits([row()], opts)
    expect(out.stats.weekly).toEqual([{ week: '2026-W42', repo: 'demo-api', author: 'Ana', commits: 1, weekend: 0, night: 1 }])
    expect(out.daily.daily).toEqual([{ day: '2026-10-15', repo: 'demo-api', author: 'Ana', commits: 1, additions: 10, deletions: 2, weekend: 0, night: 1 }])
    expect(out.stats.totals.activeDays).toBe(1)
    expect(out.stats.perAuthor[0].activeDays).toBe(1)
  })

  it('omit-prod: scope prod não viaja; integration/branch viajam e compõem progress', () => {
    const rows = [
      row({ hash: '1'.repeat(40), scope: 'prod' }),
      row({ hash: '2'.repeat(40), scope: 'integration' }),
      row({ hash: '3'.repeat(40), scope: 'branch' }),
    ]
    const out = aggregateCommits(rows, opts)
    expect(out.stats.totals).toMatchObject({ commits: 3, prodCommits: 1, progressCommits: 2 })
    expect(out.stats.weekly.find(r => r.scope === undefined)?.commits).toBe(1)
    expect(out.stats.weekly.filter(r => r.scope).map(r => r.scope).sort()).toEqual(['branch', 'integration'])
    expect(out.stats.perRepo[0]).toMatchObject({ commits: 3, prodCommits: 1, progressCommits: 2 })
    // report-commits: omit-prod também
    expect(out.reportCommits.commits.filter(c => c.scope === undefined)).toHaveLength(1)
    expect(out.reportCommits.commits.filter(c => c.scope === 'integration')).toHaveLength(1)
  })

  it('linha com scope NULL ou data inválida fica fora de TODO bucket e é contada', () => {
    const rows = [
      row({ hash: '1'.repeat(40) }),
      row({ hash: '2'.repeat(40), scope: null }),
      row({ hash: '3'.repeat(40), date: 'não-é-data' }),
    ]
    const out = aggregateCommits(rows, opts)
    expect(out.stats.totals.commits).toBe(1)
    expect(out.counters).toEqual({ aggregated: 1, skippedBadDate: 1, skippedNoScope: 1 })
    expect(out.stats.weekly).toHaveLength(1)
  })

  it('heatmap respeita o corte fixo (mês anterior ao cutoff sai)', () => {
    const rows = [
      row({ hash: '1'.repeat(40), date: '2024-11-15T12:00:00.000Z' }),
      row({ hash: '2'.repeat(40), date: '2024-12-15T12:00:00.000Z' }),
    ]
    const out = aggregateCommits(rows, { ...opts, heatmapCutoff: '2024-12' })
    expect(out.stats.heatmap.map(h => h.month)).toEqual(['2024-12'])
  })

  it('perAuthor.byScope: eixos sempre presentes, prod + progress == linha; streak do eixo ≤ longestStreak', () => {
    const rows = [
      row({ hash: '1'.repeat(40), date: '2026-10-14T12:00:00.000Z', scope: 'prod' }),
      row({ hash: '2'.repeat(40), date: '2026-10-15T12:00:00.000Z', scope: 'prod' }),
      row({ hash: '3'.repeat(40), date: '2026-10-16T12:00:00.000Z', scope: 'branch' }),
    ]
    const out = aggregateCommits(rows, opts)
    const pa = out.stats.perAuthor[0]
    expect(pa.commits).toBe(3)
    expect(pa.byScope).toBeDefined()
    expect(pa.byScope!.prod.commits + pa.byScope!.progress.commits).toBe(3)
    expect(pa.byScope!.prod).toMatchObject({ commits: 2, activeDays: 2, streak: 2, longestStreak: 2 })
    expect(pa.byScope!.progress).toMatchObject({ commits: 1, activeDays: 1, streak: 1, longestStreak: 1 })
    expect(pa.byScope!.prod.lastCommit).toBe('2026-10-15T12:00:00.000Z')
  })

  it('totais: activeDays é união de dias entre repos (não soma) e authors[] carrega e-mails', () => {
    const rows = [
      row({ hash: '1'.repeat(40), repo: 'demo-api', date: '2026-10-15T12:00:00.000Z' }),
      row({ hash: '2'.repeat(40), repo: 'demo-web', date: '2026-10-15T12:00:00.000Z' }),
      row({ hash: '3'.repeat(40), repo: 'demo-web', date: '2026-10-16T12:00:00.000Z', email: 'ana2@example.test' }),
    ]
    const out = aggregateCommits(rows, opts)
    expect(out.stats.totals.activeDays).toBe(2)
    expect(out.stats.totals.repos).toBe(2)
    expect(out.stats.perAuthor[0].repos).toBe(2)
    expect(out.stats.authors).toEqual([{ name: 'Ana', emails: ['ana2@example.test', 'ana@example.test'], bot: false }])
    expect(out.stats.repoUrls).toEqual({ 'demo-api': 'https://github.com/acme/demo-api' })
  })

  it('stats/daily/report-commits compartilham o generatedAt do snapshot', () => {
    const out = aggregateCommits([row()], opts)
    expect(out.stats.generatedAt).toBe(opts.generatedAt)
    expect(out.daily.generatedAt).toBe(opts.generatedAt)
    expect(out.reportCommits.generatedAt).toBe(opts.generatedAt)
  })

  it('report-commits ordena por data desc, repo asc, hash asc', () => {
    const rows = [
      row({ hash: 'b'.repeat(40), repo: 'demo-web', date: '2026-10-15T12:00:00.000Z' }),
      row({ hash: 'a'.repeat(40), repo: 'demo-api', date: '2026-10-15T12:00:00.000Z' }),
      row({ hash: 'c'.repeat(40), repo: 'demo-api', date: '2026-10-16T12:00:00.000Z' }),
    ]
    const out = aggregateCommits(rows, opts)
    expect(out.reportCommits.commits.map(c => `${c.repo}:${c.hash[0]}`)).toEqual(['demo-api:c', 'demo-api:a', 'demo-web:b'])
  })
})

describe('buildRecentCommits', () => {
  it('corta em 100 por autor GLOBAL, hash 7-hex, omit-prod e pula scope nulo', () => {
    const rows: AggregateCommitRow[] = []
    for (let i = 0; i < 105; i++)
      rows.push(row({ hash: String(i).padStart(40, '0'), date: `2026-10-${String(1 + (i % 28)).padStart(2, '0')}T12:00:00.000Z`, scope: i % 2 ? 'branch' : 'prod' }))
    rows.push(row({ hash: 'f'.repeat(40), scope: null }))
    const out = buildRecentCommits(rows)
    expect(out).toHaveLength(100)
    expect(out.every(r => r.hash.length === 7)).toBe(true)
    expect(out.some(r => r.scope === undefined)).toBe(true)
    expect(out.some(r => r.scope === 'branch')).toBe(true)
  })

  it('unir por repo sem re-cap inflaria: 100 por autor no total, não 100 por repo', () => {
    const perRepo: AggregateCommitRow[] = []
    for (let i = 0; i < 60; i++)
      perRepo.push(row({ repo: 'demo-api', hash: `api${i}`.padEnd(40, '0') }))
    for (let i = 0; i < 60; i++)
      perRepo.push(row({ repo: 'demo-web', hash: `web${i}`.padEnd(40, '0') }))
    expect(buildRecentCommits(perRepo)).toHaveLength(100)
  })
})
