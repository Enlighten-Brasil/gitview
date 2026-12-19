/**
 * Rotas de auth e status da API `/api` (issue #322) — o que antes vivia em
 * `scripts/setup-plugin.ts` (`/__setup/status`, `/__auth/*`).
 *
 * As dependências entram por parâmetro (`AuthRoutesDeps`): os testes dirigem
 * as rotas com fakes (token, GitHub, disco) sem rede nem tocar no `.env`; o
 * plugin (`scripts/api-plugin.ts`) injeta as implementações reais.
 *
 * Contrato de status preservado do endpoint antigo (a UI e os guards leem
 * exatamente estes campos): auth `{ login, via } | null`, `oauthConfigured`,
 * `reposRoot`, `repos`, `hasData`, `defaultOrg`, `defaultRepos`,
 * `productionRef`, `integrationRefs` e, com `?refs=1`, `resolvedRefs`.
 */
import type { Config } from '../config'
import type { DevicePollResult, DeviceStart, GhAuth } from '../github'
import type { ApiRoute } from './router'
import { ApiError, requireBody } from './router'

/** hint de refs por repo (card "Refs dos repositórios" em /settings) */
export interface RepoRefs {
  name: string
  /** produção resolvida (nome curto) — null só quando nada é resolvível (error) */
  production: string | null
  /** integração resolvida (filtrada por existência no repo); vazia é legítimo */
  integration: string[]
  /** ref explícita não existe neste repo — a coleta cai na detecção automática */
  productionFallback: boolean
  error?: string
}

export interface AuthRoutesDeps {
  /** config efetiva (.env + team.local.json), relida a cada request */
  getConfig: () => Config
  /** token resolvido (.env → gh cli) ou null */
  auth: () => GhAuth | null
  /** login do usuário do token (valida o token no GitHub) */
  getUser: (token: string) => Promise<{ login: string }>
  startDevice: (clientId: string) => Promise<DeviceStart>
  pollDevice: (clientId: string, deviceCode: string) => Promise<DevicePollResult>
  saveConfig: (patch: Partial<Config>) => void
  reposRoot: (config: Config) => string | null
  discover: (root: string) => { name: string }[]
  hasData: () => boolean
  /** resolvedor de refs por repo (só chamado com ?refs=1) — spawna git no servidor */
  resolvedRefs?: () => Promise<RepoRefs[]>
}

export function authRoutes(deps: AuthRoutesDeps): ApiRoute[] {
  const routes: ApiRoute[] = []

  routes.push({
    method: 'GET',
    path: '/api/status',
    async handler({ query }) {
      const config = deps.getConfig()
      const root = deps.reposRoot(config)
      const repos = root ? deps.discover(root) : []
      const auth = deps.auth()
      let login: string | null = null
      if (auth) {
        try {
          login = (await deps.getUser(auth.token)).login
        }
        catch {
          login = null // token inválido/expirado — a UI trata como não autenticado
        }
      }
      const payload: Record<string, unknown> = {
        auth: auth && login ? { login, via: auth.via } : null,
        oauthConfigured: !!config.githubClientId,
        reposRoot: root,
        repos: repos.map(r => r.name),
        hasData: deps.hasData(),
        defaultOrg: config.githubOrg ?? null,
        defaultRepos: config.defaultRepos ?? [],
        productionRef: config.productionRef ?? null,
        integrationRefs: config.integrationRefs ?? [],
      }
      if (query.get('refs') === '1')
        payload.resolvedRefs = deps.resolvedRefs ? await deps.resolvedRefs() : []
      return payload
    },
  })

  routes.push({
    method: 'GET',
    path: '/api/auth/device',
    async handler() {
      const clientId = deps.getConfig().githubClientId
      if (!clientId)
        throw new ApiError(409, 'oauth_not_configured')
      return deps.startDevice(clientId)
    },
  })

  routes.push({
    method: 'POST',
    path: '/api/auth/device/poll',
    async handler(ctx) {
      const clientId = deps.getConfig().githubClientId
      if (!clientId)
        throw new ApiError(409, 'oauth_not_configured')
      const body = requireBody(ctx)
      const deviceCode = String(body.deviceCode ?? '')
      if (!deviceCode)
        throw new ApiError(400, 'deviceCode ausente')
      const result = await deps.pollDevice(clientId, deviceCode)
      if (result.status === 'ok') {
        deps.saveConfig({ githubToken: result.token })
        const login = (await deps.getUser(result.token)).login
        return { status: 'ok', login }
      }
      return result
    },
  })

  routes.push({
    method: 'POST',
    path: '/api/auth/token',
    async handler(ctx) {
      const body = requireBody(ctx)
      const token = String(body.token ?? '').trim()
      if (!token)
        throw new ApiError(400, 'token ausente')
      // valida no GitHub ANTES de gravar: token que não presta não entra no .env
      let user: { login: string }
      try {
        user = await deps.getUser(token)
      }
      catch (err) {
        throw new ApiError(401, `token inválido ou sem acesso — ${(err as Error).message}`)
      }
      deps.saveConfig({ githubToken: token })
      return { login: user.login }
    },
  })

  routes.push({
    method: 'POST',
    path: '/api/auth/logout',
    async handler() {
      // limpa a chave do .env; se o gh CLI estiver logado ele reassume a ponte
      deps.saveConfig({ githubToken: '' })
      return { ok: true }
    },
  })

  return routes
}
