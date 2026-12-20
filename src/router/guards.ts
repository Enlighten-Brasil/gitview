import type { Router } from 'vue-router'
import type { SetupStatus } from '@/setup'
import { loadStats, stats } from '@/data'
import { fetchSetupStatus } from '@/setup'
import { gateRedirect } from './gate'

/** endpoints /__* e /api/* só existem no dev server (middleware do Vite) */
export const serverMode = import.meta.env.DEV

let bootPromise: Promise<void> | null = null
let statusPromise: Promise<SetupStatus | null> | null = null

/**
 * Boot único: o guard só deixa entrar em rota de dados depois de saber se o
 * stats.json existe (loadStats uma vez; sem 404/HTML-fallback = sem dados).
 * resetBoot() depois de apagar/recoletar para o next navigation reavaliar.
 */
function ensureBoot(): Promise<void> {
  if (!bootPromise)
    bootPromise = loadStats().then(() => {})
  return bootPromise
}

export function resetBoot(): void {
  bootPromise = null
  statusPromise = null
}

/** status do setup com cache (o guard e as páginas de setup/settings compartilham) */
export function getCachedStatus(force = false): Promise<SetupStatus | null> {
  if (!serverMode)
    return Promise.resolve(null)
  if (force || !statusPromise)
    statusPromise = fetchSetupStatus().catch(() => null)
  return statusPromise
}

/** /?tab=<legado> → rotas dedicadas (0.31: prs/repos viraram páginas) */
const LEGACY_TABS: Record<string, string> = {
  overview: '/',
  team: '/devs',
  health: '/health',
  prs: '/prs',
  repos: '/repos',
}

/**
 * Gate de primeira execução da v2 (issue #327): o setup é SÓ autenticação
 * GitHub. Sem dados: `/setup` e `/setup/github` conectam a conta; autenticado,
 * o guard manda para `/repos` (CRUD vazio com CTA de adicionar — o primeiro
 * repo dispara clone + coleta). A decisão pura mora em `./gate.ts`.
 */
export function setupGuards(router: Router): void {
  router.beforeEach(async (to) => {
    // 0) legado: ?tab=... na home vira rota dedicada preservando os outros params
    const tab = typeof to.query.tab === 'string' ? to.query.tab : undefined
    if (tab && LEGACY_TABS[tab] !== undefined && to.path === '/') {
      const query = { ...to.query }
      delete query.tab
      return { path: LEGACY_TABS[tab], query }
    }

    // 0b) legado: /releases virou seção de /repos (0.35)
    if (to.path === '/releases')
      return { path: '/repos', hash: '#releases', query: to.query }

    // 1) dados: exige o boot (loadStats 1x — também no estático, onde o
    //    stats.json pode vir embutido no dist) antes de qualquer rota de dashboard
    await ensureBoot()
    const hasData = stats.value != null

    // o status (auth) só é consultado quando a decisão precisa dele
    let authed = false
    const mightNeedAuth = serverMode && ((to.meta.requiresData && !hasData) || (to.meta.onboarding && !hasData && to.name === '/setup'))
    if (mightNeedAuth) {
      const st = await getCachedStatus()
      authed = !!st?.auth
    }

    return gateRedirect({
      requiresData: !!to.meta.requiresData,
      onboarding: !!to.meta.onboarding,
      requiresServer: !!to.meta.requiresServer,
      name: typeof to.name === 'string' ? to.name : undefined,
      hasData,
      authed,
      serverMode,
    }) ?? true
  })
}
