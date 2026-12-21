/**
 * Coletor de estatísticas git multi-repo (issue #324: pipeline por repo).
 *
 * 1. Descobre repos git dentro de `reposRoot` (GITVIEW_REPOS_ROOT do .env/shell → data/repos)
 * 2. Roda `git log --all --no-merges --numstat` em cada um (streaming) — merges
 *    ficam fora de TODAS as métricas (decisão #7; retroativo via `pnpm clean`)
 * 3. Grava commits normalizados em data/gitview.db (node:sqlite nativo)
 * 4. Compose: agrega e exporta stats.json, daily.json, report-commits.json e commits.json
 *
 * Re-rodar é incremental: INSERT OR IGNORE por (repo, hash).
 *
 * A lógica pura mora em módulos testáveis (scripts/lib/collect-core.ts,
 * git-ops.ts, compose.ts); este script só orquestra o pool de repos e o log.
 * As funções por repo (`scanRepo`, `classifyRepo`, `pruneRepo`) são a base
 * da fila de jobs da v2 (#325).
 */
import type { DatabaseSync } from 'node:sqlite'
import type { RawCommit } from './lib/numstat'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { DatabaseSync as Sqlite } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { applyAliasesToDb, composeFromDb } from './lib/compose'
import { loadConfig, matchesGlob, resolveReposRoot } from './lib/config'
import { applyScopeToRepo, gitLogRepo, gitRevListAll, insertCommits, pruneUnreachable, sinceArgsFor, toUtcIso } from './lib/git-ops'
import { getToken, NO_TOKEN_HINT } from './lib/github'
import { initLog } from './lib/log'
import { cloneBare, denyPush, discoverRepos, fetchRepo, isManagedRepo, mapPool, parseGitHub, remoteOf, scrubPersistedToken } from './lib/repos'
import { readRegistry, repoRegistryPath } from './lib/repos-registry'
import { collectScopeSets } from './lib/scope'
import { resolveAliases } from './lib/team'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')

initLog('collect')
const config = loadConfig()

// ---------------------------------------------------------------------------
// aliases de autor (devProfiles do team.local.json)
// ---------------------------------------------------------------------------
const { emailToCanonical } = resolveAliases(config)
function canonicalAuthor(name: string, email: string): string {
  return emailToCanonical.get(email.toLowerCase()) ?? name.trim()
}

// ---------------------------------------------------------------------------
// bots (auto: nome termina com [bot]; extras via config.bots)
// ---------------------------------------------------------------------------
const configBots = new Set((config.bots ?? []).map(b => b.toLowerCase()))
function isBot(name: string): boolean {
  return /\[bot\]$/i.test(name.trim()) || configBots.has(name.toLowerCase())
}

// ---------------------------------------------------------------------------
// refs e exclusões efetivas (#328): refs e excludePaths por repo vivem no
// registro (data/repos.json, editados no CRUD /repos); o global é fallback
// ---------------------------------------------------------------------------
let registry: ReturnType<typeof readRegistry> = { version: 1, repos: [] }
try {
  registry = existsSync(repoRegistryPath) ? readRegistry(repoRegistryPath) : registry
}
catch (err) {
  console.warn(`! data/repos.json ilegível: ${(err as Error).message} — refs/exclusões por repo ignoradas`)
}
function repoEntry(repoName: string) {
  return registry.repos.find(r => r.id === repoName)
}
/** refs efetivas do repo: as dele quando definidas, senão o global do config */
function repoRefsConfig(repoName: string): { production?: string, integration?: string[] } {
  const entry = repoEntry(repoName)
  return {
    production: entry?.refs.production ?? config.productionRef,
    integration: entry?.refs.integration?.length ? entry.refs.integration : config.integrationRefs,
  }
}

// ---------------------------------------------------------------------------
// exclusão de arquivos gerados nas métricas de linhas (filtrada no numstat)
// ---------------------------------------------------------------------------
const EXCLUDE_PATTERNS = config.excludePaths ?? []
const isExcludedPath = (path: string): boolean => EXCLUDE_PATTERNS.some(p => matchesGlob(path, p))
/** exclusão por repo: padrões globais + os do registro (PATCH /api/repos/:id) */
function isExcludedPathFor(repoName: string): (path: string) => boolean {
  const extra = (repoEntry(repoName)?.excludePaths ?? []).filter(p => !EXCLUDE_PATTERNS.includes(p))
  if (!extra.length)
    return isExcludedPath
  const patterns = [...EXCLUDE_PATTERNS, ...extra]
  return (path: string) => patterns.some(p => matchesGlob(path, p))
}

// ---------------------------------------------------------------------------
// banco
// ---------------------------------------------------------------------------
mkdirSync(join(root, 'data'), { recursive: true })
mkdirSync(join(root, 'public', 'data'), { recursive: true })

const db = new Sqlite(join(root, 'data', 'gitview.db'))
db.exec(`
  CREATE TABLE IF NOT EXISTS commits (
    repo TEXT NOT NULL,
    hash TEXT NOT NULL,
    author TEXT NOT NULL,
    email TEXT NOT NULL,
    date TEXT NOT NULL,
    subject TEXT NOT NULL,
    additions INTEGER NOT NULL DEFAULT 0,
    deletions INTEGER NOT NULL DEFAULT 0,
    -- escopo de ref (issue #118) — 'prod' | 'integration' | 'branch';
    -- NULL = não classificado (nunca tratar NULL como prod)
    scope TEXT,
    -- nome curto do primeiro ref alcançável, melhor esforço (lib/scope.ts);
    -- NULL para commit alcançável só por tag ou só por remote-tracking ref
    -- em checkout normal (limitação #163)
    ref_hint TEXT,
    PRIMARY KEY (repo, hash)
  );
  CREATE INDEX IF NOT EXISTS idx_commits_date ON commits(date);
  CREATE INDEX IF NOT EXISTS idx_commits_author ON commits(author);
`)

// migração: datas gravadas por versões antigas tinham o offset original do
// autor (-03:00, Z…), o que quebra comparação/ordenação lexicográfica —
// normaliza tudo para UTC ISO com milis (idempotente; instante preservado)
console.log('Aplicando migrações do banco (rápido, mas pode levar segundos em bancos grandes)...')
const migratedDates = db.prepare(`
  UPDATE commits SET date = strftime('%Y-%m-%dT%H:%M:%fZ', date)
  WHERE instr(date, '.') = 0 AND date GLOB '*T*'
`).run()
if (migratedDates.changes)
  console.log(`🔧 ${migratedDates.changes} datas normalizadas para UTC (formato antigo com offset)`)

// migração (issue #118): bancos criados antes da dimensão de escopo não têm as
// colunas scope/ref_hint — ALTER TABLE in-place idempotente (PRAGMA table_info
// detecta as colunas existentes), no padrão da migração de datas acima.
const commitCols = (db.prepare('PRAGMA table_info(commits)').all() as { name: string }[]).map(c => c.name)
if (!commitCols.includes('scope'))
  db.exec('ALTER TABLE commits ADD COLUMN scope TEXT')
if (!commitCols.includes('ref_hint'))
  db.exec('ALTER TABLE commits ADD COLUMN ref_hint TEXT')

// ---------------------------------------------------------------------------
// flags de execução
// ---------------------------------------------------------------------------
const FULL = process.argv.includes('--full')
// --reaggregate: pula fetch + git log (nada novo entra) e só re-aplica aliases
// e re-exporta os JSONs — usado pela recoleta leve pós-edição de time (/teams)
const REAGGREGATE = process.argv.includes('--reaggregate')
// --repo <nome>: restringe a coleta a UM repo (fila de jobs da v2, #325) —
// as fases por repo rodam para ele; o compose global só sai se este for o
// único repo (o compose completo é do job global, ou do collect CLI sem --repo)
function argValue(flag: string): string | null {
  const i = process.argv.indexOf(flag)
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : null
}
const ONLY_REPO = argValue('--repo')
// --phase <fetch|scan|classify|prune>: roda SÓ aquela fase por repo (o runner
// de jobs chama fase a fase para reportar progresso); sem --phase = tudo
const ONLY_PHASE = argValue('--phase')

// ---------------------------------------------------------------------------
// operações por repo (a base da fila de jobs da v2 — #325 chama cada uma)
// ---------------------------------------------------------------------------
/** fetch do repo (só clone gerenciado; denyPush/scrub idempotentes) */
async function fetchRepoPhase(repo: { name: string, path: string }): Promise<void> {
  if (!isManagedRepo(repo.path))
    return
  const token = getToken()?.token
  if (!token)
    console.warn(`! ${NO_TOKEN_HINT} — fetch dos clones vai usar só o cache local`)
  denyPush(repo.path)
  scrubPersistedToken(repo.path)
  const err = await fetchRepo(repo.path, token)
  if (err)
    console.warn(`! ${repo.name}: fetch falhou, usando cache local (${err.split('\n')[0]})`)
}

/** scan incremental do repo: git log → INSERT OR IGNORE. Devolve contagens. */
async function scanRepo(repo: { name: string, path: string }, opts: { full: boolean, now?: number } = { full: FULL }): Promise<{ read: number, inserted: number }> {
  const t0 = Date.now()
  console.log(`→ ${repo.name}: lendo histórico (git log --numstat)...`)
  const commits: RawCommit[] = await gitLogRepo(repo.path, sinceArgsFor(db, repo.name, { full: opts.full, now: opts.now }), isExcludedPathFor(repo.name))
  const rows = commits.map(c => ({
    repo: repo.name,
    hash: c.hash,
    author: canonicalAuthor(c.name, c.email),
    email: c.email.toLowerCase(),
    date: toUtcIso(c.date),
    subject: c.subject.slice(0, 500),
    additions: c.additions,
    deletions: c.deletions,
  }))
  const inserted = insertCommits(db, rows)
  console.log(`✓ ${repo.name}: ${commits.length} commits lidos, ${inserted} novos (${((Date.now() - t0) / 1000).toFixed(1)}s)`)
  return { read: commits.length, inserted }
}

/** classificação de escopo de ref do repo (issue #118) — sets de lib/scope.ts */
async function classifyRepo(repo: { name: string, path: string }): Promise<{ prod: number, integration: number, branch: number, updated: number }> {
  const t0 = Date.now()
  console.log(`→ ${repo.name}: classificando escopo de ref...`)
  const refsCfg = repoRefsConfig(repo.name)
  const sets = await collectScopeSets(repo.path, refsCfg.production, refsCfg.integration)
  const counts = applyScopeToRepo(db, repo.name, sets)
  console.log(`✓ ${repo.name}: escopo prod ${counts.prod} · integration ${counts.integration} · branch ${counts.branch} — ${counts.updated} linhas atualizadas (${((Date.now() - t0) / 1000).toFixed(1)}s)`)
  return counts
}

/** expurgo de commits inalcançáveis (issue #120) — SÓ clones gerenciados */
async function pruneRepo(repo: { name: string, path: string }): Promise<{ removed: number, skipped: boolean }> {
  const reachable = await gitRevListAll(repo.path)
  const res = pruneUnreachable(db, repo.name, reachable)
  if (res.skipped)
    console.warn(`! ${repo.name}: rev-list --all vazio com commits no banco — expurgo pulado`)
  else if (res.removed > 0)
    console.log(`🧹 ${repo.name}: ${res.removed} commits inalcançáveis removidos (branches apagadas)`)
  return res
}

/** remote origin -> URL web https (para link de commit); null se não for GitHub */
function repoWebUrl(path: string): string | null {
  const remote = remoteOf(path)
  const gh = remote ? parseGitHub(remote) : null
  return gh ? `https://github.com/${gh.owner}/${gh.repo}` : null
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
async function main() {
  const allRepos = discoverRepos(resolveReposRoot(config))
  // --repo <nome>: o job runner da v2 (#325) coleta UM repo por vez; sem a
  // flag o CLI segue com todos. Repo pedido que não existe = erro (o job não
  // pode "passar" sem coletar nada).
  // A fase `clone` (#326) roda ANTES do clone existir no disco: por isso o
  // repo vem do REGISTRO (data/repos.json), não do discoverRepos.
  let repos = ONLY_REPO ? allRepos.filter(r => r.name === ONLY_REPO) : allRepos
  if (ONLY_REPO && !repos.length && ONLY_PHASE === 'clone') {
    const reg = readRegistry(repoRegistryPath)
    const entry = reg.repos.find(r => r.id === ONLY_REPO)
    if (entry)
      repos = [{ name: entry.id, path: entry.path }]
  }
  if (ONLY_REPO && !repos.length) {
    console.error(`✗ repo "${ONLY_REPO}" não encontrado em ${resolveReposRoot(config)}`)
    process.exit(1)
  }
  console.log(`Repos encontrados: ${repos.length}`)
  repos.forEach(r => console.log(`  - ${r.name}`))

  // -------------------------------------------------------------------------
  // modo fase única (job runner): --phase clone|fetch|scan|classify|prune|compose
  // roda SÓ aquela fase para os repos selecionados e sai. Falha de fase = exit
  // 1 (o runner marca a fase como erro e para o job).
  // -------------------------------------------------------------------------
  if (ONLY_PHASE) {
    const phase = ONLY_PHASE
    let failed = 0
    if (phase === 'clone') {
      // clone do repo recém-registrado: só clone gerenciado que ainda não existe
      // no disco. fullName vem do registro (src/repos-registry.ts).
      const reg = readRegistry(repoRegistryPath)
      const token = getToken()?.token
      for (const repo of repos) {
        const entry = reg.repos.find(r => r.id === repo.name)
        if (!entry)
          continue
        if (existsSync(entry.path)) {
          console.log(`✓ ${repo.name}: clone já existe (${entry.path})`)
          continue
        }
        if (!entry.fullName) {
          failed++
          console.error(`✗ ${repo.name}: registro sem fullName — não há como clonar`)
          continue
        }
        const err = await cloneBare(entry.fullName, entry.path, token)
        if (err) {
          failed++
          console.error(`✗ ${repo.name}: clone falhou — ${err.split('\n')[0]}`)
        }
        else {
          console.log(`✓ ${repo.name}: clonado em ${entry.path}`)
        }
      }
    }
    else if (phase === 'fetch') {
      for (const repo of repos) {
        try {
          await fetchRepoPhase(repo)
        }
        catch (err) {
          failed++
          console.error(`✗ ${repo.name}: fetch falhou — ${(err as Error).message}`)
        }
      }
    }
    else if (phase === 'scan') {
      for (const repo of repos) {
        try {
          await scanRepo(repo)
        }
        catch (err) {
          failed++
          console.error(`✗ ${repo.name}: ${(err as Error).message}`)
        }
      }
    }
    else if (phase === 'classify') {
      for (const repo of repos) {
        try {
          await classifyRepo(repo)
        }
        catch (err) {
          failed++
          console.error(`✗ ${repo.name}: classificação de escopo falhou — linhas mantêm scope anterior/NULL (${(err as Error).message})`)
        }
      }
    }
    else if (phase === 'prune') {
      for (const repo of repos) {
        if (!isManagedRepo(repo.path))
          continue
        try {
          await pruneRepo(repo)
        }
        catch (err) {
          failed++
          console.error(`✗ ${repo.name}: expurgo falhou — linhas mantidas (${(err as Error).message})`)
        }
      }
    }
    else if (phase === 'compose') {
      applyAliasesToDb(db, emailToCanonical)
      // compose é SEMPRE do conjunto (todos os repos descobertos) — os
      // agregados são globais; o --repo restringe só as fases por repo
      composeAll(allRepos)
    }
    else {
      console.error(`✗ fase desconhecida: ${phase} (use fetch|scan|classify|prune|compose)`)
      process.exit(1)
    }
    db.close()
    if (failed)
      process.exit(1)
    return
  }

  // clones gerenciados (data/repos) não têm dono que dê pull — atualiza aqui.
  // denyPush é idempotente: garante a trava read-only também em clones antigos.
  // scrubPersistedToken apaga o extraheader que versões antigas gravavam no
  // clone (token em repouso) — o fetch agora injeta o token só no processo.
  const managed = repos.filter(r => isManagedRepo(r.path))
  if (managed.length && !REAGGREGATE) {
    console.log(`\nAtualizando ${managed.length} clones gerenciados (git fetch)...`)
    await mapPool(managed, 4, async (repo) => {
      try {
        await fetchRepoPhase(repo)
      }
      catch (err) {
        console.warn(`! ${repo.name}: fetch falhou — ${(err as Error).message}`)
      }
    })
  }

  console.log(FULL ? 'Modo: completo (--full)' : REAGGREGATE ? 'Modo: reagregação (--reaggregate, sem git)' : 'Modo: incremental (--since por repo)')

  // repos que saíram da seleção (setup refeito, exclude, etc.) somem do banco —
  // se voltarem um dia, o watermark vazio força re-scan completo deles.
  // NUNCA no modo --repo: lá a lista é intencionalmente um repo só e a poda
  // apagaria todos os outros.
  if (repos.length && !ONLY_REPO) {
    const placeholders = repos.map(() => '?').join(',')
    const pruned = db.prepare(`DELETE FROM commits WHERE repo NOT IN (${placeholders})`).run(...repos.map(r => r.name))
    if (pruned.changes)
      console.log(`🧹 ${pruned.changes} commits removidos de repos fora da seleção`)
  }

  if (!REAGGREGATE) {
    await mapPool(repos, 4, async (repo) => {
      try {
        await scanRepo(repo)
      }
      catch (err) {
        console.error(`✗ ${repo.name}: ${(err as Error).message}`)
      }
    })

    // classificação por escopo de ref (issue #118) — roda em TODO collect com
    // git, não só nos inserts: commit de branch mergeada vira 'prod' na coleta
    // incremental seguinte, sem --full. Falha num repo não derruba a coleta:
    // as linhas dele mantêm o scope anterior (ou NULL).
    console.log('\nClassificando commits por escopo de ref (prod/integration/branch)...')
    const scopeT0 = Date.now()
    let scopeFailed = 0
    await mapPool(repos, 4, async (repo) => {
      try {
        await classifyRepo(repo)
      }
      catch (err) {
        scopeFailed++
        console.error(`✗ ${repo.name}: classificação de escopo falhou — linhas mantêm scope anterior/NULL (${(err as Error).message})`)
      }
    })
    console.log(`🏷 Escopo classificado em ${((Date.now() - scopeT0) / 1000).toFixed(1)}s (pool de 4, ${repos.length} repos)${scopeFailed ? ` · ${scopeFailed} repos com falha` : ''}`)

    // expurgo de commits inalcançáveis (issue #120) — SOMENTE clones gerenciados,
    // que acabaram de receber fetch --prune: checkout normal pode estar com refs
    // desatualizados sem fetch. Um fetch que falhou não muda os refs.
    const managedForPurge = repos.filter(r => isManagedRepo(r.path))
    const purgeT0 = Date.now()
    let purgedTotal = 0
    if (managedForPurge.length) {
      console.log(`\nExpurgando commits inalcançáveis em ${managedForPurge.length} clones gerenciados (rev-list --all)...`)
      await mapPool(managedForPurge, 4, async (repo) => {
        try {
          const res = await pruneRepo(repo)
          purgedTotal += res.removed
        }
        catch (err) {
          // falha num repo não derruba a coleta (padrão dos passos acima)
          console.error(`✗ ${repo.name}: expurgo falhou — linhas mantidas (${(err as Error).message})`)
        }
      })
    }
    if (repos.length) {
      const skippedUnmanaged = repos.length - managedForPurge.length
      const skipNote = skippedUnmanaged ? ` · ${skippedUnmanaged} repos não gerenciados pulados (refs podem estar desatualizados sem fetch)` : ''
      const secs = ((Date.now() - purgeT0) / 1000).toFixed(1)
      if (purgedTotal > 0)
        console.log(`🧹 Expurgo: ${purgedTotal} commits inalcançáveis removidos em ${secs}s (${managedForPurge.length} clones gerenciados${skipNote})`)
      else
        console.log(`✓ Expurgo: nenhum commit inalcançável (${managedForPurge.length} clones gerenciados verificados em ${secs}s${skipNote})`)
    }
  }
  else {
    // --reaggregate não roda git: a classificação pula inteira e linhas com
    // scope NULL continuam NULL. NULL jamais é tratado como prod.
    const nullScope = db.prepare('SELECT COUNT(*) AS n FROM commits WHERE scope IS NULL').get() as { n: number }
    if (nullScope.n > 0)
      console.warn(`⚠ ${nullScope.n} commits com scope NULL no banco — rode pnpm collect para classificar (a reagregação não roda git; contagens por escopo suprimidas)`)
  }

  // re-normaliza autores já gravados caso os aliases tenham mudado no config
  applyAliasesToDb(db, emailToCanonical)

  composeAll(allRepos)
  db.close()
}

/**
 * Compose global: agrega o banco inteiro e escreve stats/daily/report-commits/
 * commits em public/data. Usa TODOS os repos descobertos (não só os do
 * `--repo`) — os agregados são do conjunto, e o compose do job de repo é o
 * mesmo passe global (rápido: ~1,1 s para 21k commits).
 */
function composeAll(repos: { name: string, path: string }[]): void {
  console.log('\nAgregando...')
  const out = composeFromDb(db, {
    root,
    timezone: config.timezone,
    repos: repos.map(r => r.name),
    repoUrls: Object.fromEntries(repos.map(r => [r.name, repoWebUrl(r.path)]).filter(([, url]) => url != null)) as Record<string, string>,
    isBot,
  })

  const kb = (out.written.stats / 1024).toFixed(0)
  console.log(`\nstats.json gerado (${kb} KB) com ${out.stats.totals.commits} commits (prod ${out.stats.totals.prodCommits} + progresso ${out.stats.totals.progressCommits}) de ${out.stats.totals.authors} autores em ${repos.length} repos.`)
  console.log(`daily.json gerado com ${out.daily.daily.length} linhas dia×repo×autor (histórico completo, lazy).`)
  console.log(`report-commits.json gerado com ${out.reportCommits.commits.length} commits (histórico completo, lazy).`)
  if (out.counters.skippedBadDate > 0)
    console.warn(`⚠ ${out.counters.skippedBadDate}/${out.counters.skippedBadDate + out.counters.aggregated + out.counters.skippedNoScope} linhas no banco têm data inválida e ficaram fora de TODAS as métricas — rode pnpm clean && pnpm collect se o número parecer errado`)
  if (out.counters.skippedNoScope > 0)
    console.warn(`⚠ ${out.counters.skippedNoScope} linhas no banco têm scope NULL (não classificado) e ficaram fora de TODAS as métricas — rode pnpm collect com git para classificar (a reagregação não roda git)`)
  // avisos de escopo que só o banco enxerga (ref_hint não viaja no JSON — #119)
  const branchNoHint = db.prepare(`SELECT COUNT(*) AS n FROM commits WHERE scope = 'branch' AND ref_hint IS NULL`).get() as { n: number }
  if (branchNoHint.n > 0)
    console.warn(`⚠ ${branchNoHint.n} commits 'branch' sem ref_hint no banco (alcançáveis só por tag) — contagens de escopo ok; só o hint da ref está ausente`)
  console.log(`commits.json gerado com ${out.commits.commits.length} commits recentes.`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

// reexporta os tipos que os testes/consumidores podem querer sem importar o lib
export type { DatabaseSync }
