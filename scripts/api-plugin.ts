/**
 * Plugin Vite (apenas dev) que expõe a API REST local em `/api/*` (issues
 * #322/#323).
 *
 * Glue mínimo: lê corpo JSON, monta `URLSearchParams` e delega ao roteador
 * puro (`scripts/lib/api/router.ts`). Só loopback (a API escreve em disco —
 * `--host` não pode expor token/clone/banco para a rede) e só existe no dev
 * server: no build estático o endpoint não existe.
 *
 * Rotas: auth/status (`auth-routes.ts`), repos/CRUD + GitHub orgs/repos
 * (`repos-routes.ts`). Os plugins antigos (`setup-plugin.ts`,
 * `collect-plugin.ts`) seguem com o resto dos endpoints `/__*` até as issues
 * filhas da v2 (#324+).
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import type { RepoRefs } from './lib/api/auth-routes'
import type { Repo, RepoRegistry } from './lib/repos-registry'
import { Buffer } from 'node:buffer'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { authRoutes } from './lib/api/auth-routes'
import { reposRoutes } from './lib/api/repos-routes'
import { createRouter, isLoopback } from './lib/api/router'
import { loadConfig, rootDir, saveConfig } from './lib/config'
import { currentUser, devicePoll, deviceStart, getToken, listOrgRepos, listOrgs, listUserRepos } from './lib/github'
import { displayRefName, resolveIntegRefsAsync, resolveProdRefAsync } from './lib/refs'
import { discoverRepos, MANAGED_REPOS_DIR, resolveReposRootSafe } from './lib/repos'
import { readRegistry, repoRegistryPath, seedRegistry, writeRegistry } from './lib/repos-registry'

/**
 * Cache por processo da resolução de refs: o hint spawna git por repo (~0,5 s
 * em Windows), então `/api/status?refs=1` só recalcula quando reposRoot, o
 * conjunto de repos ou os valores configurados mudam. Movido de
 * `setup-plugin.ts` junto com o endpoint.
 */
let refsCache: { key: string, resolved: RepoRefs[] } | null = null

/**
 * Resolução async (#134): spawn streaming por repo — o event loop do dev
 * server fica livre durante a 1ª resolução. Sequencial de propósito: preserva
 * a ordem dos warns entre repos.
 */
async function resolveAllRefs(): Promise<RepoRefs[]> {
  const config = loadConfig()
  const reposRoot = resolveReposRootSafe(config)
  if (!reposRoot)
    return []
  const repos = discoverRepos(reposRoot)
  const key = JSON.stringify([reposRoot, repos.map(r => r.name), config.productionRef ?? '', config.integrationRefs ?? []])
  if (refsCache?.key === key)
    return refsCache.resolved
  const explicit = displayRefName(config.productionRef?.trim() || '')
  const resolved: RepoRefs[] = []
  for (const r of repos) {
    try {
      // #141: o resolvedor devolve a forma resolvível (pode ser longa); o hint
      // de /settings é exibição — segue com nome curto via displayRefName
      const production = displayRefName(await resolveProdRefAsync(r.path, config.productionRef))
      resolved.push({
        name: r.name,
        production,
        integration: (await resolveIntegRefsAsync(r.path, config.integrationRefs)).map(displayRefName),
        productionFallback: !!explicit && explicit !== production,
      })
    }
    catch (err) {
      // repo sem ref de produção resolvível é erro no seam — vira linha com error, não 500
      resolved.push({ name: r.name, production: null, integration: [], productionFallback: false, error: String((err as Error).message ?? err) })
    }
  }
  refsCache = { key, resolved }
  return resolved
}

const authDeps = {
  getConfig: loadConfig,
  auth: getToken,
  getUser: currentUser,
  startDevice: deviceStart,
  pollDevice: devicePoll,
  saveConfig,
  reposRoot: (config: ReturnType<typeof loadConfig>) => resolveReposRootSafe(config),
  discover: (root: string) => discoverRepos(root),
  hasData: () => existsSync(join(rootDir, 'public', 'data', 'stats.json')),
  resolvedRefs: resolveAllRefs,
}

// ---------------------------------------------------------------------------
// registro de repos (issue #323)
// ---------------------------------------------------------------------------
/**
 * Lê o registro e aplica o seed dos clones existentes: o a maior parte das
 * instalações já tem clones em `data/repos` (v1) e ganha as entradas na
 * primeira leitura, sem migração manual. O seed considera todos os roots
 * descobertos (`reposRoot` configurado + `data/repos`), não só o gerenciado.
 */
function loadRegistry(): RepoRegistry {
  const config = loadConfig()
  const discovered = new Map<string, { name: string, path: string }>()
  const roots = new Set<string>([MANAGED_REPOS_DIR])
  const configured = resolveReposRootSafe(config)
  if (configured)
    roots.add(configured)
  for (const root of roots) {
    if (!existsSync(root))
      continue
    for (const info of discoverRepos(root))
      discovered.set(`${root}\0${info.name}`, info)
  }
  const current = readRegistry(repoRegistryPath)
  const seeded = seedRegistry(current, [...discovered.values()])
  if (seeded.repos.length !== current.repos.length)
    writeRegistry(repoRegistryPath, seeded)
  return seeded
}

function saveRegistry(registry: RepoRegistry): void {
  writeRegistry(repoRegistryPath, registry)
}

/** apaga o clone do disco (só gerenciado) e as linhas do repo no banco */
async function purgeRepo(repo: Repo): Promise<{ clone: boolean, rows: number }> {
  let clone = false
  // nunca apaga fora de data/repos — purge é destrutivo e o path pode ser externo
  if (repo.source === 'managed' && repo.path.startsWith(MANAGED_REPOS_DIR)) {
    if (existsSync(repo.path)) {
      rmSync(repo.path, { recursive: true, force: true })
      clone = true
    }
  }
  let rows = 0
  const dbPath = join(rootDir, 'data', 'gitview.db')
  if (existsSync(dbPath)) {
    try {
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(dbPath)
      try {
        const res = db.prepare('DELETE FROM commits WHERE repo = ?').run(repo.id)
        rows = Number(res.changes)
      }
      finally {
        db.close()
      }
    }
    catch {
      // banco ausente/ilegível não impede a remoção do registro; linhas ficam p/ o próximo clean
    }
  }
  return { clone, rows }
}

/** refs resolvidas de UM repo, com as explícitas do registro como override do global */
async function resolveRepoRefs(repo: Repo): Promise<RepoRefs> {
  const config = loadConfig()
  const productionCfg = repo.refs.production ?? config.productionRef
  const integrationCfg = repo.refs.integration ?? config.integrationRefs
  const explicit = displayRefName(repo.refs.production?.trim() || productionCfg?.trim() || '')
  try {
    const production = displayRefName(await resolveProdRefAsync(repo.path, productionCfg))
    return {
      name: repo.id,
      production,
      integration: (await resolveIntegRefsAsync(repo.path, integrationCfg)).map(displayRefName),
      productionFallback: !!explicit && explicit !== production,
    }
  }
  catch (err) {
    return { name: repo.id, production: null, integration: [], productionFallback: false, error: String((err as Error).message ?? err) }
  }
}

/** placeholder do job da v2: o runner real chega no #325 (contrato 201 já final) */
let placeholderJobSeq = 0
function enqueuePlaceholder(_repo: Repo): string {
  placeholderJobSeq += 1
  return `pending-${Date.now()}-${placeholderJobSeq}`
}

const reposDeps = {
  load: loadRegistry,
  save: saveRegistry,
  token: () => getToken()?.token ?? null,
  listOrgs: (token: string) => listOrgs(token),
  currentUser,
  listOrgRepos: (token: string, org: string) => listOrgRepos(token, org),
  listUserRepos: (token: string) => listUserRepos(token),
  enqueue: enqueuePlaceholder,
  repoPath: (id: string) => join(MANAGED_REPOS_DIR, id),
  purge: purgeRepo,
  resolveRefs: resolveRepoRefs,
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}')
        // corpo que não é um objeto JSON (`[]`, `"x"`, `42`) é inválido para a API
        resolve(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null)
      }
      catch {
        // corpo ilegível/inválido: null (nunca {} — {} passaria o sanitize como "config vazia")
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

function send(res: ServerResponse, status: number, body: unknown, headers?: Record<string, string>): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  })
  res.end(JSON.stringify(body))
}

/** rotas da v2 — cada issue filha (#325 jobs, #328 settings) acrescenta as suas aqui */
function apiRoutes() {
  return [...authRoutes(authDeps), ...reposRoutes(reposDeps)]
}

export function apiPlugin(): Plugin {
  const router = createRouter(apiRoutes())
  return {
    name: 'gitview-api',
    apply: 'serve',
    configureServer(server) {
      // middleware de mount em '/api': o connect remove o prefixo do req.url,
      // então o caminho DENTRO do handler é '/status', '/repos/x?y=1'… — o
      // roteador recebe o caminho completo ('/api/...') reconstruído abaixo
      server.middlewares.use('/api', async (req, res) => {
        if (!isLoopback(req.socket.remoteAddress)) {
          send(res, 403, { error: 'a API local só responde a loopback' })
          return
        }
        const method = (req.method ?? 'GET').toUpperCase()
        if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
          send(res, 405, { error: `método ${method} não suportado` }, { Allow: 'GET, POST, PATCH, PUT, DELETE' })
          return
        }
        const url = new URL(`/api${req.url ?? '/'}`, 'http://localhost')
        let body: Record<string, unknown> | null = null
        if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
          body = await readBody(req)
          if (body === null) {
            send(res, 400, { error: 'corpo JSON inválido' })
            return
          }
        }
        const result = await router.handle({ method, path: url.pathname, query: url.searchParams, body })
        send(res, result.status, result.body, result.headers)
      })
    },
  }
}
