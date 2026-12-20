import { describe, expect, it } from 'vitest'
import { createRouter } from '../scripts/lib/api/router'
import { effectiveSettings, settingsRoutes } from '../scripts/lib/api/settings-routes'
import { emptySettings } from '../scripts/lib/settings'

/**
 * Rotas /api/settings (#328): GET devolve o efetivo (defaults aplicados) +
 * metadados; PATCH sanitiza, aplica (null limpa) e persiste. Sem disco/rede.
 */

function fake(initial: ReturnType<typeof emptySettings> = emptySettings()) {
  let stored: Parameters<typeof settingsRoutes>[0] extends { read: () => infer T } ? T : never = { ...initial }
  let legacy: string[] = []
  const router = createRouter(settingsRoutes({
    read: () => stored,
    write: (s) => {
      stored = s
    },
    legacyEnvKeys: () => legacy,
    perRepoRefs: () => [{ id: 'demo-api', production: 'main', integration: ['develop'] }],
  }))
  return {
    router,
    get stored() {
      return stored
    },
    setLegacy: (keys: string[]) => {
      legacy = keys
    },
  }
}

function call(router: ReturnType<typeof createRouter>, method: string, path: string, body: Record<string, unknown> | null = null) {
  return router.handle({ method, path, query: new URLSearchParams(), body })
}

describe('gET /api/settings', () => {
  it('devolve o efetivo com defaults aplicados + metadados', async () => {
    const f = fake()
    const res = await call(f.router, 'GET', '/api/settings')
    expect(res.status).toBe(200)
    const body = res.body as { settings: Record<string, unknown>, stored: unknown, defaultExcludePaths: string[], perRepoRefs: unknown[] }
    expect(body.settings).toMatchObject({
      timezone: 'America/Sao_Paulo',
      graphWindow: 1000,
      branchStaleDays: 30,
      excludePaths: [],
      botBranches: [],
      githubOrg: '',
      githubClientId: '',
    })
    expect(body.stored).toEqual({ version: 1 })
    expect(body.defaultExcludePaths.length).toBeGreaterThan(0)
    expect(body.perRepoRefs).toEqual([{ id: 'demo-api', production: 'main', integration: ['develop'] }])
  })

  it('expõe legacyEnvKeys (chaves antigas ainda no .env) e o que está salvo tem precedência sobre o default', async () => {
    const f = fake({ version: 1, timezone: 'UTC', graphWindow: 250 })
    f.setLegacy(['GITVIEW_DEFAULT_REPOS'])
    const body = (await call(f.router, 'GET', '/api/settings')).body as { settings: { timezone: string, graphWindow: number }, legacyEnvKeys: string[] }
    expect(body.settings.timezone).toBe('UTC')
    expect(body.settings.graphWindow).toBe(250)
    expect(body.legacyEnvKeys).toEqual(['GITVIEW_DEFAULT_REPOS'])
  })
})

describe('pATCH /api/settings', () => {
  it('sanitiza, persiste e devolve o efetivo; campo ausente não mexe', async () => {
    const f = fake({ version: 1, timezone: 'UTC' })
    const res = await call(f.router, 'PATCH', '/api/settings', { graphWindow: 400, githubOrg: 'acme' })
    expect(res.status).toBe(200)
    expect(f.stored).toEqual({ version: 1, timezone: 'UTC', graphWindow: 400, githubOrg: 'acme' })
    expect((res.body as { settings: { graphWindow: number } }).settings.graphWindow).toBe(400)
  })

  it('null limpa o campo (volta ao default no efetivo)', async () => {
    const f = fake({ version: 1, timezone: 'UTC', graphWindow: 400 })
    await call(f.router, 'PATCH', '/api/settings', { timezone: null })
    expect(f.stored).toEqual({ version: 1, graphWindow: 400 })
    const body = (await call(f.router, 'GET', '/api/settings')).body as { settings: { timezone: string } }
    expect(body.settings.timezone).toBe('America/Sao_Paulo')
  })

  it('valor inválido → 400 e NADA persiste', async () => {
    const f = fake({ version: 1, timezone: 'UTC' })
    const res = await call(f.router, 'PATCH', '/api/settings', { timezone: 'Nope/Zone' })
    expect(res.status).toBe(400)
    expect(f.stored).toEqual({ version: 1, timezone: 'UTC' })
  })

  it('corpo inválido/ausente → 400', async () => {
    const f = fake()
    expect((await call(f.router, 'PATCH', '/api/settings', null)).status).toBe(400)
    expect((await call(f.router, 'PATCH', '/api/settings', { desconhecido: 1 })).status).toBe(400)
  })
})

describe('effectiveSettings', () => {
  it('aplica default por campo e preserva listas opcionais quando presentes', () => {
    const e = effectiveSettings({ botBranches: ['bot/x'], githubBots: ['dep'] })
    expect(e.botBranches).toEqual(['bot/x'])
    expect(e.githubBots).toEqual(['dep'])
    expect(e.graphWindow).toBe(1000)
    expect(e.excludePaths).toEqual([])
  })
})
