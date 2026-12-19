/**
 * Rotas de repositórios da API `/api` (issue #323) — a entidade `Repo` com
 * CRUD sobre `data/repos.json`. Auth/status vivem em `auth-routes.ts`.
 *
 * O registro é lido/gravado via dependências injetadas (`load`/`save`), como
 * as rotas de auth: o plugin injeta o arquivo real, os testes um tmpdir.
 *
 * `POST /api/repos` cria o registro e ENFILEIRA a coleta: nesta issue o job é
 * um placeholder (`enqueue` injetado — o #325 troca pelo runner real). A
 * resposta já tem o contrato final: 201 `{ repo, jobId }`.
 */
import type { Repo, RepoRegistry } from '../repos-registry'
import type { RepoRefs } from './auth-routes'
import type { ApiRoute } from './router'
import { addRepo, parseFullName, patchRepo, removeRepo, sanitizeExcludePaths, sanitizeRepoId, sanitizeRepoRefs } from '../repos-registry'
import { ApiError, requireBody } from './router'

export interface ReposRoutesDeps {
  /** lê o registro (com seed dos clones existentes — `loadRegistry` do plugin) */
  load: () => RepoRegistry
  /** grava o registro (write no plugin) */
  save: (registry: RepoRegistry) => void
  /** token para operações que falam com o GitHub (listar orgs/repos) */
  token: () => string | null
  listOrgs: (token: string) => Promise<{ login: string }[]>
  currentUser: (token: string) => Promise<{ login: string }>
  listOrgRepos: (token: string, org: string) => Promise<{ name: string, archived: boolean, pushed_at: string | null, private: boolean }[]>
  listUserRepos: (token: string) => Promise<{ name: string, archived: boolean, pushed_at: string | null, private: boolean }[]>
  /**
   * Enfileira a coleta do repo recém-registrado (#325 substitui por runner
   * real). Nesta fase o plugin devolve um id sintético para o contrato 201
   * `{ repo, jobId }` já nascer definitivo.
   */
  enqueue: (repo: Repo) => string
  /** caminho canônico do clone gerenciado de um repo */
  repoPath: (id: string) => string
  /** apaga o clone do disco e as linhas do repo no banco (só `?purge=1`) */
  purge: (repo: Repo) => Promise<{ clone: boolean, rows: number }>
  /** refs resolvidas do repo (detalhe) — spawna git; injetado para teste */
  resolveRefs: (repo: Repo) => Promise<RepoRefs>
}

/** payload público do repo */
function publicRepo(repo: Repo): Repo {
  return {
    id: repo.id,
    fullName: repo.fullName,
    path: repo.path,
    source: repo.source,
    refs: repo.refs,
    ...(repo.excludePaths?.length ? { excludePaths: repo.excludePaths } : {}),
    ...(repo.summary ? { summary: repo.summary } : {}),
  }
}

/** erros de sanitização (Error cru) viram 400 de API; ApiError passa como está */
function asApiError<T>(fn: () => T): T {
  try {
    return fn()
  }
  catch (err) {
    if (err instanceof ApiError)
      throw err
    throw new ApiError(400, String((err as Error)?.message ?? err))
  }
}

export function reposRoutes(deps: ReposRoutesDeps): ApiRoute[] {
  const routes: ApiRoute[] = []

  routes.push({
    method: 'GET',
    path: '/api/repos',
    async handler() {
      const registry = deps.load()
      return { repos: registry.repos.map(publicRepo) }
    },
  })

  routes.push({
    method: 'GET',
    path: '/api/repos/:id',
    async handler({ params }) {
      const id = validId(params.id)
      const registry = deps.load()
      const repo = registry.repos.find(r => r.id === id)
      if (!repo)
        throw new ApiError(404, `repositório não encontrado: ${id}`)
      return { repo: publicRepo(repo), resolvedRefs: await deps.resolveRefs(repo) }
    },
  })

  routes.push({
    method: 'POST',
    path: '/api/repos',
    status: 201,
    async handler(ctx) {
      const body = requireBody(ctx)
      const parsed = parseFullName(body.fullName)
      if (!parsed)
        throw new ApiError(400, 'fullName inválido — use "owner/repo"')
      const id = asApiError(() => sanitizeRepoId(parsed.name))
      const registry = deps.load()
      if (registry.repos.some(r => r.id.toLowerCase() === id.toLowerCase()))
        throw new ApiError(409, `repositório já registrado: ${id}`)
      const repo: Repo = {
        id,
        fullName: parsed.fullName,
        path: deps.repoPath(id),
        source: 'managed',
        refs: {},
      }
      deps.save(addRepo(registry, repo))
      const jobId = deps.enqueue(repo)
      return { repo: publicRepo(repo), jobId }
    },
  })

  routes.push({
    method: 'PATCH',
    path: '/api/repos/:id',
    async handler(ctx) {
      const body = requireBody(ctx)
      const id = validId(ctx.params.id)
      const registry = deps.load()
      if (!registry.repos.some(r => r.id === id))
        throw new ApiError(404, `repositório não encontrado: ${id}`)
      const patch: { refs?: Repo['refs'], excludePaths?: string[] | null } = {}
      if (body.refs !== undefined)
        patch.refs = asApiError(() => sanitizeRepoRefs(body.refs))
      if (body.excludePaths !== undefined)
        patch.excludePaths = asApiError(() => body.excludePaths === null ? null : sanitizeExcludePaths(body.excludePaths) ?? null)
      const { registry: next, repo } = patchRepo(registry, id, patch)
      deps.save(next)
      return { repo: publicRepo(repo) }
    },
  })

  routes.push({
    method: 'DELETE',
    path: '/api/repos/:id',
    async handler({ params, query }) {
      const id = validId(params.id)
      const { registry, removed } = removeRepo(deps.load(), id)
      if (!removed)
        throw new ApiError(404, `repositório não encontrado: ${id}`)
      deps.save(registry)
      const purged = query.get('purge') === '1' ? await deps.purge(removed) : undefined
      return { ok: true, removed: removed.id, ...(purged ? { purged } : {}) }
    },
  })

  // -------------------------------------------------------------------------
  // GitHub: orgs e repos (migrados de /__setup/orgs|repos)
  // -------------------------------------------------------------------------
  routes.push({
    method: 'GET',
    path: '/api/github/orgs',
    async handler() {
      const token = deps.token()
      if (!token)
        throw new ApiError(401, 'não autenticado — conecte sua conta do GitHub')
      const [user, orgs] = await Promise.all([deps.currentUser(token), deps.listOrgs(token)])
      return [{ login: user.login, personal: true }, ...orgs]
    },
  })

  routes.push({
    method: 'GET',
    path: '/api/github/repos',
    async handler({ query }) {
      const token = deps.token()
      if (!token)
        throw new ApiError(401, 'não autenticado — conecte sua conta do GitHub')
      const org = query.get('org') ?? ''
      if (!org)
        throw new ApiError(400, 'org ausente')
      const full = org === '@user' ? await deps.listUserRepos(token) : await deps.listOrgRepos(token, org)
      return full
        .map(r => ({ name: r.name, archived: r.archived, pushed_at: r.pushed_at, private: r.private }))
        .sort((a, b) => (b.pushed_at ?? '').localeCompare(a.pushed_at ?? ''))
    },
  })

  return routes
}

/** id de rota: aceita só a classe de nome de repo (barra/`..` = 400, nunca chega ao disco) */
function validId(id: string | undefined): string {
  try {
    return sanitizeRepoId(id)
  }
  catch {
    throw new ApiError(400, `id de repositório inválido: "${id ?? ''}"`)
  }
}
