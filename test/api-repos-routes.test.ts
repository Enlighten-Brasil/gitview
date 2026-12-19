import type { ReposRoutesDeps } from '../scripts/lib/api/repos-routes'
import type { Repo, RepoRegistry } from '../scripts/lib/repos-registry'
import { describe, expect, it } from 'vitest'
import { reposRoutes } from '../scripts/lib/api/repos-routes'
import { createRouter } from '../scripts/lib/api/router'
import { MANAGED_REPOS_DIR } from '../scripts/lib/repos'

/**
 * Rotas /api/repos + /api/github/* (#323) com fakes: registro em memória,
 * GitHub falso, purge espião. Nomes sintéticos (demo-*) — check-scrub.
 */

interface Spy { purged: string[], purgedCalls: number, enqueued: string[] }

function fake(initial: Repo[] = [], overrides: Partial<ReposRoutesDeps> = {}): { deps: ReposRoutesDeps, router: ReturnType<typeof createRouter>, state: { registry: RepoRegistry }, spy: Spy } {
  const state = { registry: { version: 1 as const, repos: initial } }
  const spy: Spy = { purged: [], purgedCalls: 0, enqueued: [] }
  const deps: ReposRoutesDeps = {
    load: () => state.registry,
    save: (r) => { state.registry = r },
    token: () => 'gho_t',
    listOrgs: async () => [{ login: 'acme-org' }],
    currentUser: async () => ({ login: 'ana' }),
    listOrgRepos: async () => [{ name: 'demo-api', archived: false, pushed_at: '2026-01-02T00:00:00Z', private: true }, { name: 'old-demo', archived: true, pushed_at: '2025-01-01T00:00:00Z', private: false }],
    listUserRepos: async () => [{ name: 'mine', archived: false, pushed_at: null, private: true }],
    enqueue: (repo) => {
      spy.enqueued.push(repo.id)
      return `job-${repo.id}`
    },
    repoPath: id => `${MANAGED_REPOS_DIR}/${id}`,
    purge: async (repo) => {
      spy.purgedCalls++
      spy.purged.push(repo.id)
      return { clone: true, rows: 7 }
    },
    resolveRefs: async repo => ({ name: repo.id, production: 'main', integration: ['develop'], productionFallback: false }),
    ...overrides,
  }
  return { deps, router: createRouter(reposRoutes(deps)), state, spy }
}

function call(router: ReturnType<typeof createRouter>, method: string, path: string, body: Record<string, unknown> | null = null, query = '') {
  return router.handle({ method, path, query: new URLSearchParams(query), body })
}

function repo(id: string): Repo {
  return { id, fullName: `acme/${id}`, path: `${MANAGED_REPOS_DIR}/${id}`, source: 'managed', refs: {} }
}

describe('gET /api/repos', () => {
  it('lista os repos do registro', async () => {
    const f = fake([repo('demo-api'), repo('demo-web')])
    const res = await call(f.router, 'GET', '/api/repos')
    expect(res.status).toBe(200)
    expect((res.body as { repos: Repo[] }).repos.map(r => r.id)).toEqual(['demo-api', 'demo-web'])
  })
})

describe('pOST /api/repos', () => {
  it('cria com 201, grava no registro e devolve jobId do enqueue', async () => {
    const f = fake()
    const res = await call(f.router, 'POST', '/api/repos', { fullName: 'acme/demo-api' })
    expect(res.status).toBe(201)
    const body = res.body as { repo: Repo, jobId: string }
    expect(body.repo).toMatchObject({ id: 'demo-api', fullName: 'acme/demo-api', source: 'managed', refs: {} })
    expect(body.repo.path.replaceAll('\\', '/')).toMatch(/\/demo-api$/)
    expect(body.jobId).toBe('job-demo-api')
    expect(f.state.registry.repos.map(r => r.id)).toEqual(['demo-api'])
    expect(f.spy.enqueued).toEqual(['demo-api'])
  })

  it('fullName inválido → 400 e nada é gravado', async () => {
    const f = fake()
    for (const bad of [{}, { fullName: 'sem-owner' }, { fullName: 'a/b/c' }, { fullName: 42 }]) {
      const res = await call(f.router, 'POST', '/api/repos', bad as Record<string, unknown>)
      expect(res.status).toBe(400)
    }
    expect(f.state.registry.repos).toEqual([])
  })

  it('dedupe por case: repo já registrado → 409', async () => {
    const f = fake([repo('demo-api')])
    const res = await call(f.router, 'POST', '/api/repos', { fullName: 'acme/DEMO-API' })
    expect(res.status).toBe(409)
    expect((res.body as { error: string }).error).toContain('já registrado')
  })
})

describe('gET /api/repos/:id', () => {
  it('devolve repo + resolvedRefs', async () => {
    const f = fake([repo('demo-api')])
    const res = await call(f.router, 'GET', '/api/repos/demo-api')
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ repo: { id: 'demo-api' }, resolvedRefs: { name: 'demo-api', production: 'main' } })
  })

  it('id inexistente → 404; id com traversal → 400 (não chega no load)', async () => {
    const f = fake([repo('demo-api')])
    expect((await call(f.router, 'GET', '/api/repos/nada')).status).toBe(404)
    const trav = await call(f.router, 'GET', '/api/repos/..%2Fx')
    expect(trav.status).toBe(400)
  })
})

describe('pATCH /api/repos/:id', () => {
  it('edita refs e excludePaths e persiste', async () => {
    const f = fake([repo('demo-api')])
    const res = await call(f.router, 'PATCH', '/api/repos/demo-api', { refs: { production: 'release/1.2', integration: ['develop'] }, excludePaths: ['dist/**'] })
    expect(res.status).toBe(200)
    expect((res.body as { repo: Repo }).repo).toMatchObject({ refs: { production: 'release/1.2', integration: ['develop'] }, excludePaths: ['dist/**'] })
    expect(f.state.registry.repos[0].refs.production).toBe('release/1.2')
  })

  it('refs inválidas → 400 sem gravar; id ausente → 404', async () => {
    const f = fake([repo('demo-api')])
    expect((await call(f.router, 'PATCH', '/api/repos/demo-api', { refs: { production: 'bad ref' } })).status).toBe(400)
    expect(f.state.registry.repos[0].refs).toEqual({})
    expect((await call(f.router, 'PATCH', '/api/repos/nada', { refs: {} })).status).toBe(404)
  })

  it('excludePaths null limpa o campo', async () => {
    const withExcl = { ...repo('demo-api'), excludePaths: ['x/**'] }
    const f = fake([withExcl])
    const res = await call(f.router, 'PATCH', '/api/repos/demo-api', { excludePaths: null })
    expect((res.body as { repo: Repo }).repo.excludePaths).toBeUndefined()
  })
})

describe('dELETE /api/repos/:id', () => {
  it('sem purge: remove só do registro, sem tocar no disco/banco', async () => {
    const f = fake([repo('demo-api'), repo('demo-web')])
    const res = await call(f.router, 'DELETE', '/api/repos/demo-api')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ ok: true, removed: 'demo-api' })
    expect(f.state.registry.repos.map(r => r.id)).toEqual(['demo-web'])
    expect(f.spy.purgedCalls).toBe(0)
  })

  it('?purge=1 chama purge e devolve o resultado', async () => {
    const f = fake([repo('demo-api')])
    const res = await call(f.router, 'DELETE', '/api/repos/demo-api', null, 'purge=1')
    expect(res.body).toEqual({ ok: true, removed: 'demo-api', purged: { clone: true, rows: 7 } })
    expect(f.spy.purged).toEqual(['demo-api'])
    expect(f.state.registry.repos).toEqual([])
  })

  it('id inexistente → 404', async () => {
    const f = fake()
    expect((await call(f.router, 'DELETE', '/api/repos/nada')).status).toBe(404)
    expect(f.spy.purgedCalls).toBe(0)
  })
})

describe('gET /api/github/orgs e /api/github/repos', () => {
  it('orgs inclui @user como primeiro', async () => {
    const f = fake()
    const res = await call(f.router, 'GET', '/api/github/orgs')
    expect(res.body).toEqual([{ login: 'ana', personal: true }, { login: 'acme-org' }])
  })

  it('repos da org ordena por pushed_at desc e enxuga payload; @user usa listUserRepos', async () => {
    const f = fake()
    const org = await call(f.router, 'GET', '/api/github/repos', null, 'org=acme-org')
    expect(org.body).toEqual([
      { name: 'demo-api', archived: false, pushed_at: '2026-01-02T00:00:00Z', private: true },
      { name: 'old-demo', archived: true, pushed_at: '2025-01-01T00:00:00Z', private: false },
    ])
    const mine = await call(f.router, 'GET', '/api/github/repos', null, 'org=@user')
    expect(mine.body).toEqual([{ name: 'mine', archived: false, pushed_at: null, private: true }])
  })

  it('sem token → 401; sem org → 400', async () => {
    const noTok = fake([], { token: () => null })
    expect((await call(noTok.router, 'GET', '/api/github/orgs')).status).toBe(401)
    expect((await call(noTok.router, 'GET', '/api/github/repos', null, 'org=x')).status).toBe(401)
    const f = fake()
    expect((await call(f.router, 'GET', '/api/github/repos')).status).toBe(400)
  })
})
