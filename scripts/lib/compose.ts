/**
 * Compose dos quatro JSONs derivados do banco (issue #324) — o passo que
 * fecha qualquer coleta (ou qualquer compose avulso, o `--reaggregate`):
 * lê as linhas do banco UMA vez, agrega via `collect-core` e escreve
 * stats.json, daily.json, report-commits.json e commits.json.
 *
 * Passa a `heatmapCutoff` e o `generatedAt` FIXOS no início da rodada: o
 * stats/daily/report-commits compartilham o mesmo carimbo (o check-data o
 * exige) e o corte de 24 meses do heatmap deixa de depender do relógio do
 * meio do passe (antes era `new Date()` dentro do loop).
 */
import type { DatabaseSync } from 'node:sqlite'
import type { CommitRow, Stats } from '../../src/types'
import type { AggregateCommitRow, AggregateOptions, AggregateResult } from './collect-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { aggregateCommits, buildRecentCommits, heatmapCutoffKey, validateTimezone } from './collect-core'

/** consulta única do banco (a mesma do collect.ts original) — ASC para a agregação */
export function selectAggregateRows(db: DatabaseSync): AggregateCommitRow[] {
  return db.prepare(`
    SELECT repo, hash, author, email, date, subject, additions, deletions, scope FROM commits ORDER BY date ASC
  `).all() as unknown as AggregateCommitRow[]
}

/** consulta do commits.json (desc, sem LIMIT — o corte de 100/autor é global) */
export function selectRecentRows(db: DatabaseSync): AggregateCommitRow[] {
  return db.prepare(`
    SELECT repo, hash, author, email, date, subject, additions, deletions, scope FROM commits ORDER BY date DESC
  `).all() as unknown as AggregateCommitRow[]
}

export interface ComposeOptions {
  /** raiz do projeto (public/data sai daqui) */
  root: string
  /** instante do snapshot — default agora; stats/daily/report-commits o compartilham */
  now?: Date
  timezone?: string
  /** nomes dos repos na ordem do stats.repos */
  repos: string[]
  repoUrls: Record<string, string>
  isBot: (name: string) => boolean
  warn?: (msg: string) => void
}

export interface ComposeOutput {
  stats: Stats
  daily: { generatedAt: string, daily: unknown[] }
  reportCommits: { generatedAt: string, commits: unknown[] }
  commits: { generatedAt: string, commits: CommitRow[] }
  counters: AggregateResult['counters']
  written: { stats: number, daily: number, reportCommits: number, commits: number }
}

/** agrega em memória (sem escrever) — usado pelo compose e pelos testes */
export function aggregateFromRows(rows: AggregateCommitRow[], opts: AggregateOptions): AggregateResult {
  return aggregateCommits(rows, opts)
}

/**
 * Compose completo: agrega + escreve os quatro JSONs em `<root>/public/data`.
 * O `commits.json` tem `generatedAt` PRÓPRIO (carimbo de quando a amostra foi
 * cortada — o check-data não o ata ao stats, diferente de daily/report-commits).
 */
export function composeFromRows(aggRows: AggregateCommitRow[], recentRows: AggregateCommitRow[], opts: ComposeOptions): ComposeOutput {
  const now = opts.now ?? new Date()
  const generatedAt = now.toISOString()
  const warn = opts.warn ?? console.warn
  const timezone = validateTimezone(opts.timezone, warn)
  const cutoff = heatmapCutoffKey(now)
  const result = aggregateCommits(aggRows, {
    generatedAt,
    timezone,
    heatmapCutoff: cutoff,
    repos: opts.repos,
    repoUrls: opts.repoUrls,
    isBot: opts.isBot,
  })
  const commits: { generatedAt: string, commits: CommitRow[] } = {
    generatedAt: new Date().toISOString(),
    commits: buildRecentCommits(recentRows),
  }
  const outDir = join(opts.root, 'public', 'data')
  mkdirSync(outDir, { recursive: true })
  const write = (name: string, value: unknown): number => {
    const text = JSON.stringify(value)
    writeFileSync(join(outDir, name), text)
    return text.length
  }
  const written = {
    stats: write('stats.json', result.stats),
    daily: write('daily.json', result.daily),
    reportCommits: write('report-commits.json', result.reportCommits),
    commits: write('commits.json', commits),
  }
  return {
    stats: result.stats,
    daily: result.daily,
    reportCommits: result.reportCommits,
    commits,
    counters: result.counters,
    written,
  }
}

/** compose lendo o banco (o caminho do --reaggregate e do fim do collect) */
export function composeFromDb(db: DatabaseSync, opts: ComposeOptions): ComposeOutput {
  return composeFromRows(selectAggregateRows(db), selectRecentRows(db), opts)
}

/** re-normaliza autores já gravados quando os aliases mudaram no config (idempotente) */
export function applyAliasesToDb(db: DatabaseSync, emailToCanonical: Map<string, string>): number {
  if (!emailToCanonical.size)
    return 0
  const updateAuthor = db.prepare('UPDATE commits SET author = ? WHERE email = ? AND author != ?')
  let changed = 0
  for (const [email, canonical] of emailToCanonical)
    changed += Number(updateAuthor.run(canonical, email, canonical).changes)
  return changed
}

/** helper de escrita para arquivos fora do compose (mantém o padrão dos scripts) */
export function writeJson(file: string, value: unknown): number {
  mkdirSync(dirname(file), { recursive: true })
  const text = JSON.stringify(value)
  writeFileSync(file, text)
  return text.length
}
