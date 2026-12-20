/**
 * Rotas de settings globais da API `/api` (issue #328).
 *
 *   GET   /api/settings   valores EFETIVOS + metadados (legado do .env, defaults, refs por repo)
 *   PATCH /api/settings   { campos... } — `null` limpa o campo (volta ao default)
 *
 * Persistência em `data/settings.json` (dado de gestão — fora do .env). O
 * `GET` devolve o efetivo (com defaults aplicados) e o que está legado no
 * `.env`, para a UI mostrar o aviso único de migração.
 */
import type { Settings, SettingsFile } from '../settings'
import type { ApiRoute } from './router'
import { DEFAULT_EXCLUDE_PATHS } from '../config'
import { applySettingsPatch, clearedFields, sanitizeSettingsPatch, SETTINGS_DEFAULTS } from '../settings'
import { ApiError, requireBody } from './router'

export interface SettingsRoutesDeps {
  /** lê o arquivo persistido (pode estar vazio) */
  read: () => SettingsFile
  /** grava o settings completo */
  write: (settings: SettingsFile) => void
  /** chaves legadas ainda presentes no .env (aviso único na UI) */
  legacyEnvKeys: () => string[]
  /** refs efetivas por repo (persistidas em data/repos.json, editadas em PATCH /api/repos/:id) */
  perRepoRefs: () => { id: string, production: string | null, integration: string[] }[]
}

/** defaults aplicados sobre o que está salvo (o efetivo que os coletores usam) */
export function effectiveSettings(saved: Settings): Required<Omit<Settings, 'bots' | 'githubBots'>> & Pick<Settings, 'bots' | 'githubBots'> {
  return {
    timezone: saved.timezone ?? SETTINGS_DEFAULTS.timezone,
    graphWindow: saved.graphWindow ?? SETTINGS_DEFAULTS.graphWindow,
    branchStaleDays: saved.branchStaleDays ?? SETTINGS_DEFAULTS.branchStaleDays,
    excludePaths: saved.excludePaths ?? [],
    botBranches: saved.botBranches ?? [],
    githubOrg: saved.githubOrg ?? '',
    githubClientId: saved.githubClientId ?? '',
    ...(saved.bots?.length ? { bots: saved.bots } : {}),
    ...(saved.githubBots?.length ? { githubBots: saved.githubBots } : {}),
  }
}

export function settingsRoutes(deps: SettingsRoutesDeps): ApiRoute[] {
  const routes: ApiRoute[] = []

  routes.push({
    method: 'GET',
    path: '/api/settings',
    async handler() {
      const saved = deps.read()
      return {
        settings: effectiveSettings(saved),
        // o que está persistido de fato (sem defaults) — a UI sabe o que foi limpo
        stored: saved,
        defaults: { ...SETTINGS_DEFAULTS, excludePaths: [], botBranches: [] },
        /** chaves que ainda estão no .env como legado (aviso único de migração) */
        legacyEnvKeys: deps.legacyEnvKeys(),
        /** globs default (somados a excludePaths) — para a UI mostrar a lista fixa */
        defaultExcludePaths: DEFAULT_EXCLUDE_PATHS,
        /** refs por repo vivem em data/repos.json (PATCH /api/repos/:id) */
        perRepoRefs: deps.perRepoRefs(),
      }
    },
  })

  routes.push({
    method: 'PATCH',
    path: '/api/settings',
    async handler(ctx) {
      const body = requireBody(ctx)
      let patch: Settings
      try {
        patch = sanitizeSettingsPatch(body)
      }
      catch (err) {
        throw new ApiError(400, String((err as Error).message ?? err))
      }
      const cleared = clearedFields(body)
      const current = deps.read()
      const next = applySettingsPatch(current, patch, cleared)
      deps.write(next)
      return { settings: effectiveSettings(next), stored: next }
    },
  })

  return routes
}
