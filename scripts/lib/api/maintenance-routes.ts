/**
 * Rotas de manutenção da API `/api` (issue #325) — substituem o `/__clean`
 * antigo e a parte de limpeza do `/__collect?clean=1`.
 *
 *   POST /api/maintenance/clean   { repos?: boolean } → { removed: string[] }
 *
 * A limpeza é a MESMA `cleanLocalData` do `pnpm clean` (banco + JSONs; com
 * `repos: true` apaga também os clones gerenciados). O registro de repos
 * (`data/repos.json`) fica fora — é dado de gestão.
 */
import type { ApiRoute } from './router'
import { ApiError } from './router'

export interface MaintenanceRoutesDeps {
  clean: (includeRepos: boolean) => string[]
  /** true se há job ativo (não limpa no meio de uma coleta) */
  busy: () => boolean
}

export function maintenanceRoutes(deps: MaintenanceRoutesDeps): ApiRoute[] {
  return [
    {
      method: 'POST',
      path: '/api/maintenance/clean',
      async handler(ctx) {
        const body = ctx.body ?? {}
        const repos = body.repos === true
        if (deps.busy())
          throw new ApiError(409, 'há uma coleta em andamento — aguarde terminar antes de limpar')
        const removed = deps.clean(repos)
        return { removed }
      },
    },
  ]
}
