/**
 * Decisão pura do guard de primeira execução (issue #327) — extraída de
 * `guards.ts` para teste unitário sem vue-router (o beforeEach só coleta o
 * estado atual e aplica o resultado).
 *
 * Entrada: o destino + o estado (tem dados? está autenticado? é dev server?).
 * Saída: `null` = deixa passar; string = redireciona para a rota.
 */
export interface GateState {
  /** o destino é rota de dados (meta.requiresData) */
  requiresData: boolean
  /** rota de onboarding (/setup*) */
  onboarding: boolean
  /** tela que exige dev server (meta.requiresServer) */
  requiresServer: boolean
  /** nome da rota do destino (ex.: '/setup', '/repos') */
  name?: string
  /** existe stats.json (dados coletados) */
  hasData: boolean
  /** existe auth do GitHub (só consultado quando necessário) */
  authed: boolean
  /** dev server (endpoints /api/* existem) */
  serverMode: boolean
}

export function gateRedirect(s: GateState): string | null {
  // 1) onboarding não reabre com dados: /setup* vira /settings
  if (s.onboarding && s.hasData)
    return '/settings'

  // 2) rota de dados sem dados: em dev o destino é /repos (CRUD vazio com CTA
  //    de adicionar — é o ponto de partida); sem auth → /setup/github; no
  //    build estático → /setup (o layout explica que setup é só em dev)
  if (s.requiresData && !s.hasData) {
    if (!s.serverMode)
      return '/setup'
    if (!s.authed)
      return '/setup/github'
    // a própria /repos abre sem dados; qualquer outra rota de dados cai nela
    return s.name === '/repos' ? null : '/repos'
  }

  // 3) tela de config em build estático: endpoints não existem
  if (s.requiresServer && !s.serverMode)
    return s.hasData ? '/' : '/setup'

  // 4) /setup decide o passo pela auth (só conectar o GitHub na v2)
  if (s.onboarding && s.serverMode && s.name === '/setup')
    return s.authed ? '/repos' : '/setup/github'

  return null
}
