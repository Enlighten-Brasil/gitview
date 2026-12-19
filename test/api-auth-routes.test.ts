import type { AuthRoutesDeps } from '../scripts/lib/api/auth-routes'
import type { Config } from '../scripts/lib/config'
import { describe, expect, it } from 'vitest'
import { authRoutes } from '../scripts/lib/api/auth-routes'
import { createRouter } from '../scripts/lib/api/router'

/**
 * Rotas de auth/status (#322) dirigidas com fakes: sem rede, sem .env, sem
 * git. O contrato de `/api/status` é o mesmo do `/__setup/status` antigo — os
 * guards e o wizard leem exatamente estes campos.
 */

interface Fake {
  config: Config
  saved: Partial<Config>[]
  auth: { token: string, via: 'token (.env)' | 'gh cli' } | null
  user: { login: string } | { throws: true }
  device: { status: 'ok', token: string } | { status: 'pending' } | { status: 'expired' }
  refs: Awaited<ReturnType<NonNullable<AuthRoutesDeps['resolvedRefs']>>>
  deps: AuthRoutesDeps
  router: ReturnType<typeof createRouter>
}

function fake(overrides: Partial<Config> = {}): Fake {
  const f: Fake = {
    config: { githubClientId: 'Ov123', integrationsRefs: undefined, ...overrides } as Config,
    saved: [],
    auth: null,
    user: { login: 'ana' },
    device: { status: 'ok', token: 'gho_new' },
    refs: [],
    deps: undefined as unknown as AuthRoutesDeps,
    router: undefined as unknown as ReturnType<typeof createRouter>,
  }
  f.deps = {
    getConfig: () => f.config,
    auth: () => f.auth,
    getUser: async () => {
      if ('throws' in f.user)
        throw new Error('HTTP 401')
      return f.user
    },
    startDevice: async () => ({ deviceCode: 'd1', userCode: 'U1', verificationUri: 'https://github.com/login/device', interval: 5 }),
    pollDevice: async () => f.device as never,
    saveConfig: patch => f.saved.push(patch),
    reposRoot: () => '/repos',
    discover: () => [{ name: 'demo-api' }, { name: 'demo-web' }],
    hasData: () => true,
    resolvedRefs: async () => f.refs,
  }
  f.router = createRouter(authRoutes(f.deps))
  return f
}

function call(f: Fake, method: string, path: string, body: Record<string, unknown> | null = null, query = '') {
  return f.router.handle({ method, path, query: new URLSearchParams(query), body })
}

describe('gET /api/status', () => {
  it('devolve o contrato completo com auth, sem resolvedRefs por padrão', async () => {
    const f = fake({ githubOrg: 'Enlighten-Brasil', defaultRepos: ['demo-api'], productionRef: 'main', integrationRefs: ['develop'], githubToken: 'gho_x' })
    f.auth = { token: 'gho_x', via: 'token (.env)' }
    const res = await call(f, 'GET', '/api/status')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      auth: { login: 'ana', via: 'token (.env)' },
      oauthConfigured: true,
      reposRoot: '/repos',
      repos: ['demo-api', 'demo-web'],
      hasData: true,
      defaultOrg: 'Enlighten-Brasil',
      defaultRepos: ['demo-api'],
      productionRef: 'main',
      integrationRefs: ['develop'],
    })
  })

  it('?refs=1 acrescenta resolvedRefs (chama o resolvedor)', async () => {
    const f = fake()
    f.refs = [{ name: 'demo-api', production: 'main', integration: ['develop'], productionFallback: false }]
    const res = await call(f, 'GET', '/api/status', null, 'refs=1')
    expect((res.body as { resolvedRefs: unknown }).resolvedRefs).toEqual(f.refs)
  })

  it('token inválido no GitHub → auth null (não é 500)', async () => {
    const f = fake()
    f.auth = { token: 'gho_bad', via: 'token (.env)' }
    f.user = { throws: true }
    const res = await call(f, 'GET', '/api/status')
    expect(res.status).toBe(200)
    expect((res.body as { auth: unknown }).auth).toBeNull()
  })

  it('sem token → auth null e repos vazios quando não há reposRoot', async () => {
    const f = fake()
    f.deps.reposRoot = () => null
    const res = await call(f, 'GET', '/api/status')
    expect((res.body as { auth: unknown, repos: string[] }).auth).toBeNull()
    expect((res.body as { repos: string[] }).repos).toEqual([])
  })
})

describe('device flow', () => {
  it('gET /api/auth/device devolve o start; sem client id → 409 oauth_not_configured', async () => {
    const f = fake()
    const ok = await call(f, 'GET', '/api/auth/device')
    expect(ok.status).toBe(200)
    expect((ok.body as { userCode: string }).userCode).toBe('U1')

    const nocfg = fake({ githubClientId: undefined })
    const res = await call(nocfg, 'GET', '/api/auth/device')
    expect(res.status).toBe(409)
    expect(res.body).toEqual({ error: 'oauth_not_configured' })
  })

  it('poll pending não grava token; poll ok grava e devolve login', async () => {
    const f = fake()
    f.device = { status: 'pending' }
    const pending = await call(f, 'POST', '/api/auth/device/poll', { deviceCode: 'd1' })
    expect(pending.body).toEqual({ status: 'pending' })
    expect(f.saved).toEqual([])

    f.device = { status: 'ok', token: 'gho_new' }
    const ok = await call(f, 'POST', '/api/auth/device/poll', { deviceCode: 'd1' })
    expect(ok.body).toEqual({ status: 'ok', login: 'ana' })
    expect(f.saved).toEqual([{ githubToken: 'gho_new' }])
  })

  it('poll sem deviceCode → 400; sem client id → 409', async () => {
    const f = fake()
    expect((await call(f, 'POST', '/api/auth/device/poll', {})).status).toBe(400)
    const nocfg = fake({ githubClientId: undefined })
    expect((await call(nocfg, 'POST', '/api/auth/device/poll', { deviceCode: 'd1' })).status).toBe(409)
  })

  it('o roteador separa /device de /device/poll (o bug do prefixo não volta)', async () => {
    const f = fake()
    expect((await call(f, 'GET', '/api/auth/device/poll')).status).toBe(405)
    expect((await call(f, 'GET', '/api/auth/device')).status).toBe(200)
  })
})

describe('pOST /api/auth/token', () => {
  it('valida no GitHub antes de gravar: token ruim → 401 e nada é salvo', async () => {
    const f = fake()
    f.user = { throws: true }
    const res = await call(f, 'POST', '/api/auth/token', { token: 'ghp_bad' })
    expect(res.status).toBe(401)
    expect((res.body as { error: string }).error).toContain('token inválido ou sem acesso')
    expect(f.saved).toEqual([])
  })

  it('token válido → grava e devolve o login', async () => {
    const f = fake()
    const res = await call(f, 'POST', '/api/auth/token', { token: '  ghp_ok  ' })
    expect(res.body).toEqual({ login: 'ana' })
    expect(f.saved).toEqual([{ githubToken: 'ghp_ok' }])
  })

  it('token ausente ou vazio → 400; corpo inválido → 400', async () => {
    const f = fake()
    expect((await call(f, 'POST', '/api/auth/token', {})).status).toBe(400)
    expect((await call(f, 'POST', '/api/auth/token', { token: '   ' })).status).toBe(400)
    expect((await call(f, 'POST', '/api/auth/token', null)).status).toBe(400)
  })
})

describe('pOST /api/auth/logout', () => {
  it('limpa a chave do token (string vazia) e responde ok', async () => {
    const f = fake()
    const res = await call(f, 'POST', '/api/auth/logout')
    expect(res.body).toEqual({ ok: true })
    expect(f.saved).toEqual([{ githubToken: '' }])
  })
})
