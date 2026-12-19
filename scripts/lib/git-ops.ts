/**
 * Operações de git POR REPO do coletor de commits (issue #324) — extraídas do
 * `collect.ts` para que cada repo possa ser coletado isoladamente (base da
 * fila de jobs da v2, #325).
 *
 * Cada função recebe o handle do banco e o nome/path do repo e devolve um
 * resultado estruturado — nada aqui conhece a lista de repos, o pool ou o
 * relógio: a orquestração fica no script (`collect.ts`) ou no runner de jobs.
 */
import type { DatabaseSync } from 'node:sqlite'
import type { RawCommit } from './numstat'
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { parseGitLog } from './numstat'

/** linha pronta para o INSERT (nomes/email/data já normalizados pelo chamador) */
export interface CommitInsert {
  repo: string
  hash: string
  author: string
  email: string
  date: string
  subject: string
  additions: number
  deletions: number
}

/** normaliza a author date para UTC ISO com milis ('2026-10-08T18:05:13.000Z') */
export function toUtcIso(date: string): string {
  const d = new Date(date)
  return Number.isNaN(d.getTime()) ? date : d.toISOString()
}

/**
 * `git log --all --no-renames --no-merges --numstat` do repo (streaming) —
 * merges ficam fora de TODAS as métricas (decisão #7; retroativo: pnpm clean).
 * `--since` é passado pelo chamador (watermark incremental).
 */
export function gitLogRepo(repoPath: string, extraArgs: string[], isExcluded: (path: string) => boolean): Promise<RawCommit[]> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('git', [
      '-C',
      repoPath,
      // --no-merges: commits de merge ficam fora de TODAS as métricas
      // (decisão issue #7 — inflavam commits/dia, ritmo e streaks com +0−0;
      // a "produção" do merge já está no PR).
      'log',
      '--all',
      '--no-renames',
      '--no-merges',
      '--pretty=format:%x1e%H%x1f%an%x1f%ae%x1f%aI%x1f%s',
      '--numstat',
      ...extraArgs,
    ])
    const chunks: Buffer[] = []
    const errChunks: Buffer[] = []
    child.stdout.on('data', (c: Buffer) => chunks.push(c))
    child.stderr.on('data', (c: Buffer) => errChunks.push(c))
    child.on('error', reject)
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`git log falhou em ${repoPath}: ${Buffer.concat(errChunks).toString()}`))
        return
      }
      resolvePromise(parseGitLog(Buffer.concat(chunks).toString('utf-8'), isExcluded))
    })
  })
}

/**
 * Set completo de alcançabilidade do repo (issue #120): UM `git rev-list
 * --all` cobre branches (merges inclusos), remote-tracking refs e tags. Os
 * sets do lib/scope.ts NÃO servem para expurgo: rev-list de prod/integrações +
 * walk `--branches --no-merges` deixa de fora merges de branch e commits
 * alcançáveis só por tag. Streaming — repo grande emite centenas de KB.
 */
export function gitRevListAll(repoPath: string): Promise<Set<string>> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('git', ['-C', repoPath, 'rev-list', '--all'])
    const chunks: Buffer[] = []
    const errChunks: Buffer[] = []
    child.stdout.on('data', (c: Buffer) => chunks.push(c))
    child.stderr.on('data', (c: Buffer) => errChunks.push(c))
    child.on('error', reject)
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`git rev-list falhou em ${repoPath}: ${Buffer.concat(errChunks).toString().trim()}`))
        return
      }
      resolvePromise(new Set(Buffer.concat(chunks).toString('utf-8').split('\n').filter(Boolean)))
    })
  })
}

/** INSERT OR IGNORE em transação — devolve quantas linhas novas entraram */
export function insertCommits(db: DatabaseSync, rows: CommitInsert[]): number {
  if (!rows.length)
    return 0
  const insert = db.prepare(`
    INSERT OR IGNORE INTO commits (repo, hash, author, email, date, subject, additions, deletions)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `)
  let inserted = 0
  db.exec('BEGIN')
  try {
    for (const c of rows)
      inserted += Number(insert.run(c.repo, c.hash, c.author, c.email, c.date, c.subject, c.additions, c.deletions).changes)
    db.exec('COMMIT')
  }
  catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return inserted
}

/** resultado da classificação de escopo de um repo */
export interface ScopeCounts { prod: number, integration: number, branch: number, updated: number }

/**
 * Aplica os sets de `lib/scope.ts` às linhas do repo: prod = alcançável da ref
 * de produção; integration = alcançável de integração e não de prod; branch =
 * demais (por eliminação). `ref_hint` = nome curto do primeiro ref (prod →
 * ref de produção; integration → 1ª ref de integração que o contém; branch →
 * source do walk escoteado; NULL quando nenhuma fonte existe — #163).
 * UPDATE só nas linhas que mudaram.
 */
export function applyScopeToRepo(
  db: DatabaseSync,
  repoName: string,
  sets: { prod: Set<string>, integ: Map<string, string>, hints: Map<string, string>, prodRef: string },
): ScopeCounts {
  const selectScoped = db.prepare('SELECT hash, scope, ref_hint FROM commits WHERE repo = ?')
  const updateScope = db.prepare('UPDATE commits SET scope = ?, ref_hint = ? WHERE repo = ? AND hash = ?')
  const rows = selectScoped.all(repoName) as { hash: string, scope: string | null, ref_hint: string | null }[]
  const counts: ScopeCounts = { prod: 0, integration: 0, branch: 0, updated: 0 }
  if (!rows.length)
    return counts
  db.exec('BEGIN')
  try {
    for (const row of rows) {
      const scope = sets.prod.has(row.hash)
        ? 'prod'
        : sets.integ.has(row.hash)
          ? 'integration'
          : 'branch'
      const hint = scope === 'prod'
        ? sets.prodRef
        : scope === 'integration'
          ? (sets.integ.get(row.hash) ?? null)
          : (sets.hints.get(row.hash) ?? null)
      counts[scope]++
      if (row.scope !== scope || row.ref_hint !== hint) {
        updateScope.run(scope, hint, repoName, row.hash)
        counts.updated++
      }
    }
    db.exec('COMMIT')
  }
  catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return counts
}

/**
 * Expurgo de commits inalcançáveis (issue #120) de UM repo: recebe o set
 * `rev-list --all` já calculado (o git fica fora daqui). Devolve quantos
 * saíram. Set vazio = anomalia (refs zerados/clone corrompido) — devolve 0 e o
 * chamador avisa; set com dezenas de milhares de hashes nunca vira NOT IN
 * literal (diff em JS + DELETE por hash em transação).
 */
export function pruneUnreachable(db: DatabaseSync, repoName: string, reachable: Set<string>): { removed: number, skipped: boolean } {
  const selectHashes = db.prepare('SELECT hash FROM commits WHERE repo = ?')
  const deleteUnreachable = db.prepare('DELETE FROM commits WHERE repo = ? AND hash = ?')
  const rows = selectHashes.all(repoName) as { hash: string }[]
  if (!rows.length)
    return { removed: 0, skipped: false }
  if (!reachable.size)
    return { removed: 0, skipped: true }
  const dead = rows.filter(r => !reachable.has(r.hash))
  if (!dead.length)
    return { removed: 0, skipped: false }
  let removed = 0
  db.exec('BEGIN')
  try {
    for (const row of dead)
      removed += Number(deleteUnreachable.run(repoName, row.hash).changes)
    db.exec('COMMIT')
  }
  catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return { removed, skipped: false }
}

/** watermark incremental: MAX(date) do repo menos a margem, clampada em now+24h (#207) */
export function sinceArgsFor(db: DatabaseSync, repoName: string, opts: { full: boolean, now?: number }): string[] {
  if (opts.full)
    return []
  const row = db.prepare('SELECT MAX(date) AS max FROM commits WHERE repo = ?').get(repoName) as { max: string | null }
  if (!row?.max)
    return []
  // clamp (issue #207): relógio do autor no futuro não pode empurrar a janela
  // e esconder commits novos até um --full — a base nunca passa de now + 24h
  const now = opts.now ?? Date.now()
  const d = new Date(Math.min(new Date(row.max).getTime(), now + 86_400_000))
  d.setDate(d.getDate() - 7)
  return [`--since=${d.toISOString()}`]
}
