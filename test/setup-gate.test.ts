import { describe, expect, it } from 'vitest'
import { gateRedirect } from '../src/router/gate'

/**
 * Gate de primeira execução (#327): setup é só GitHub; sem dados autenticado
 * cai em /repos (CRUD vazio); estático sem dados cai em /setup. Fixtures
 * inline, função pura.
 */

const base = {
  requiresData: false,
  onboarding: false,
  requiresServer: false,
  hasData: false,
  authed: false,
  serverMode: true,
} as const

describe('gateRedirect — onboarding', () => {
  it('com dados, qualquer rota de onboarding vai para /settings', () => {
    expect(gateRedirect({ ...base, onboarding: true, hasData: true, authed: true, name: '/setup' })).toBe('/settings')
    expect(gateRedirect({ ...base, onboarding: true, hasData: true, authed: true, name: '/setup/github' })).toBe('/settings')
  })

  it('/setup em dev: sem auth → /setup/github; com auth → /repos', () => {
    expect(gateRedirect({ ...base, onboarding: true, name: '/setup', authed: false })).toBe('/setup/github')
    expect(gateRedirect({ ...base, onboarding: true, name: '/setup', authed: true })).toBe('/repos')
  })

  it('/setup/github em dev sem dados passa (a própria página de conexão)', () => {
    expect(gateRedirect({ ...base, onboarding: true, name: '/setup/github', authed: false })).toBeNull()
    expect(gateRedirect({ ...base, onboarding: true, name: '/setup/github', authed: true })).toBeNull()
  })

  it('build estático: onboarding sem dados passa (layout mostra o aviso de dev)', () => {
    expect(gateRedirect({ ...base, onboarding: true, serverMode: false, name: '/setup' })).toBeNull()
  })
})

describe('gateRedirect — rota de dados sem dados', () => {
  it('estático sem dados → /setup (aviso de modo dev)', () => {
    expect(gateRedirect({ ...base, requiresData: true, serverMode: false, name: '/' })).toBe('/setup')
  })

  it('dev sem auth → /setup/github', () => {
    expect(gateRedirect({ ...base, requiresData: true, authed: false, name: '/' })).toBe('/setup/github')
    expect(gateRedirect({ ...base, requiresData: true, authed: false, name: '/repos' })).toBe('/setup/github')
  })

  it('dev autenticado: rotas de dados caem em /repos; a própria /repos passa', () => {
    expect(gateRedirect({ ...base, requiresData: true, authed: true, name: '/' })).toBe('/repos')
    expect(gateRedirect({ ...base, requiresData: true, authed: true, name: '/prs' })).toBe('/repos')
    expect(gateRedirect({ ...base, requiresData: true, authed: true, name: '/repos' })).toBeNull()
  })

  it('com dados não há redirecionamento por falta de dados', () => {
    expect(gateRedirect({ ...base, requiresData: true, hasData: true, authed: true, name: '/' })).toBeNull()
  })
})

describe('gateRedirect — requiresServer em build estático', () => {
  it('com dados → /; sem dados → /setup', () => {
    expect(gateRedirect({ ...base, requiresServer: true, serverMode: false, hasData: true })).toBe('/')
    expect(gateRedirect({ ...base, requiresServer: true, serverMode: false, hasData: false })).toBe('/setup')
    expect(gateRedirect({ ...base, requiresServer: true, serverMode: true })).toBeNull()
  })
})

describe('gateRedirect — rotas normais', () => {
  it('página comum com dados passa direto', () => {
    expect(gateRedirect({ ...base, hasData: true, authed: true, name: '/prs' })).toBeNull()
    expect(gateRedirect({ ...base, hasData: true, authed: true, name: '/teams' })).toBeNull()
  })
})
