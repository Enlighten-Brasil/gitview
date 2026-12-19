import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { applyAliasesToDb, composeFromDb, composeFromRows, selectAggregateRows, selectRecentRows } from '../scripts/lib/compose'
import { sinceArgsFor, toUtcIso } from '../scripts/lib/git-ops'

/**
 * Compose (#324): os quatro JSONs derivados do banco saem com o MESMO
 * generatedAt (stats/daily/report-commits), o corte de heatmap fixo da rodada
 * e a amostra de 100/autor re-capada globalmente. Tudo em tmpdir.
 */

const dirs: string[] = []
function project(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gitview-compose-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function memoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE commits (
    repo TEXT NOT NULL, hash TEXT NOT NULL, author TEXT NOT NULL, email TEXT NOT NULL,
    date TEXT NOT NULL, subject TEXT NOT NULL, additions INTEGER NOT NULL DEFAULT 0,
    deletions INTEGER NOT NULL DEFAULT 0, scope TEXT, ref_hint TEXT,
    PRIMARY KEY (repo, hash)
  )`)
  return db
}

function insert(db: DatabaseSync, values: { repo?: string, hash: string, author?: string, email?: string, date?: string, subject?: string, scope?: string | null, additions?: number, deletions?: number }): void {
  db.prepare('INSERT INTO commits (repo, hash, author, email, date, subject, additions, deletions, scope) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    values.repo ?? 'demo-api',
    values.hash,
    values.author ?? 'Ana',
    values.email ?? 'ana@example.test',
    values.date ?? '2026-10-15T12:00:00.000Z',
    values.subject ?? 'feat: x',
    values.additions ?? 1,
    values.deletions ?? 0,
    values.scope === undefined ? 'prod' : values.scope,
  )
}

function opts(root: string) {
  return {
    root,
    now: new Date('2026-12-19T15:00:00.000Z'),
    timezone: 'America/Sao_Paulo',
    repos: ['demo-api'],
    repoUrls: {},
    isBot: (n: string) => n.endsWith('[bot]'),
  }
}

describe('composeFromDb', () => {
  it('escreve os 4 JSONs com generatedAt compartilhado e heatmapCutoff da rodada', () => {
    const dir = project()
    const db = memoryDb()
    insert(db, { hash: '1'.repeat(40) })
    insert(db, { hash: '2'.repeat(40), date: '2024-11-10T12:00:00.000Z' }) // fora do corte 2024-12
    const out = composeFromDb(db, opts(dir))
    expect(out.stats.generatedAt).toBe('2026-12-19T15:00:00.000Z')
    for (const f of ['stats.json', 'daily.json', 'report-commits.json']) {
      const j = JSON.parse(readFileSync(join(dir, 'public', 'data', f), 'utf-8')) as { generatedAt: string }
      expect(j.generatedAt, f).toBe(out.stats.generatedAt)
    }
    const stats = JSON.parse(readFileSync(join(dir, 'public', 'data', 'stats.json'), 'utf-8')) as { heatmap: { month: string }[] }
    expect(stats.heatmap.map(h => h.month)).toEqual(['2026-10'])
    // commits.json porta carimbo próprio (não atado ao snapshot pelo check-data)
    expect(existsSync(join(dir, 'public', 'data', 'commits.json'))).toBe(true)
    expect(out.commits.commits).toHaveLength(2)
  })

  it('selectAggregateRows ordena ASC e selectRecentRows DESC', () => {
    const db = memoryDb()
    insert(db, { hash: '1'.repeat(40), date: '2026-01-01T00:00:00.000Z' })
    insert(db, { hash: '2'.repeat(40), date: '2026-06-01T00:00:00.000Z' })
    expect(selectAggregateRows(db).map(r => r.date)).toEqual(['2026-01-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z'])
    expect(selectRecentRows(db).map(r => r.date)).toEqual(['2026-06-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'])
  })

  it('composeFromRows é determinístico: mesma entrada + mesmo now = mesmos bytes', () => {
    const dirA = project()
    const dirB = project()
    const rows = [{ repo: 'demo-api', hash: 'a'.repeat(40), author: 'Ana', email: 'ana@example.test', date: '2026-10-15T12:00:00.000Z', subject: 'feat: x', additions: 1, deletions: 0, scope: 'prod' }]
    const a = composeFromRows(rows, rows, opts(dirA))
    const b = composeFromRows(rows, rows, opts(dirB))
    expect(a.stats).toEqual(b.stats)
    expect(readFileSync(join(dirA, 'public', 'data', 'stats.json'), 'utf-8')).toBe(readFileSync(join(dirB, 'public', 'data', 'stats.json'), 'utf-8'))
  })
})

describe('applyAliasesToDb', () => {
  it('re-normaliza o autor das linhas cujo e-mail tem alias novo', () => {
    const db = memoryDb()
    insert(db, { hash: '1'.repeat(40), author: 'Nome Cru', email: 'ana@example.test' })
    insert(db, { hash: '2'.repeat(40), author: 'Nome Cru', email: 'outro@example.test' })
    const changed = applyAliasesToDb(db, new Map([['ana@example.test', 'Ana']]))
    expect(changed).toBe(1)
    const rows = db.prepare('SELECT author FROM commits ORDER BY hash').all() as { author: string }[]
    expect(rows.map(r => r.author)).toEqual(['Ana', 'Nome Cru'])
  })

  it('sem aliases não toca no banco', () => {
    const db = memoryDb()
    insert(db, { hash: '1'.repeat(40) })
    expect(applyAliasesToDb(db, new Map())).toBe(0)
  })
})

describe('helpers do git-ops', () => {
  it('toUtcIso normaliza offset para UTC com milis e preserva data inválida', () => {
    expect(toUtcIso('2026-10-15T12:00:00-03:00')).toBe('2026-10-15T15:00:00.000Z')
    expect(toUtcIso('não-é-data')).toBe('não-é-data')
  })

  it('sinceArgsFor: full → sem args; sem watermark → sem args; senão MAX-7d clampado em now+24h', () => {
    const db = memoryDb()
    expect(sinceArgsFor(db, 'demo-api', { full: true })).toEqual([])
    expect(sinceArgsFor(db, 'demo-api', { full: false })).toEqual([])
    insert(db, { hash: '1'.repeat(40), date: '2026-10-15T12:00:00.000Z' })
    const args = sinceArgsFor(db, 'demo-api', { full: false, now: Date.parse('2026-12-01T00:00:00.000Z') })
    expect(args).toEqual(['--since=2026-10-08T12:00:00.000Z'])
    // relógio do autor no futuro: a base não passa de now+24h (#207)
    insert(db, { hash: '2'.repeat(40), date: '2030-01-01T00:00:00.000Z' })
    const clamped = sinceArgsFor(db, 'demo-api', { full: false, now: Date.parse('2026-12-01T00:00:00.000Z') })
    expect(clamped).toEqual(['--since=2026-11-25T00:00:00.000Z'])
  })
})
