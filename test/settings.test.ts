import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applySettingsPatch, clearedFields, emptySettings, legacyEnvPresent, readSettings, sanitizeSettingsPatch, settingsKeysInEnv, writeSettings } from '../scripts/lib/settings'

/**
 * Settings globais (#328): sanitização de cada campo (validação + limites),
 * patch com `null` limpando, leitura/escrita em arquivo e detecção das chaves
 * legadas do .env. Fixtures inline, sem rede.
 */

const dirs: string[] = []
function tmpFile(): string {
  const d = mkdtempSync(join(tmpdir(), 'gitview-settings-'))
  dirs.push(d)
  return join(d, 'settings.json')
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('sanitizeSettingsPatch', () => {
  it('aceita o objeto completo com tipos convertidos (CSV → lista, número como string)', () => {
    const out = sanitizeSettingsPatch({
      timezone: 'America/Sao_Paulo',
      graphWindow: '500',
      branchStaleDays: 7,
      excludePaths: 'docs/**, themes/**/vendor/**',
      botBranches: ['bot/foo'],
      githubOrg: 'acme',
      githubClientId: 'Iv1.abc',
    })
    expect(out).toEqual({
      timezone: 'America/Sao_Paulo',
      graphWindow: 500,
      branchStaleDays: 7,
      excludePaths: ['docs/**', 'themes/**/vendor/**'],
      botBranches: ['bot/foo'],
      githubOrg: 'acme',
      githubClientId: 'Iv1.abc',
    })
  })

  it('campo ausente não mexe; null é limpeza (não entra no patch tipado)', () => {
    const out = sanitizeSettingsPatch({ timezone: null, graphWindow: 100 })
    expect(out).toEqual({ graphWindow: 100 })
  })

  it('rejeita timezone inválido, graphWindow <= 0, branchStaleDays < 0 e campo desconhecido', () => {
    expect(() => sanitizeSettingsPatch({ timezone: 'Nope/Zone' })).toThrow(/timezone inválido/)
    expect(() => sanitizeSettingsPatch({ graphWindow: 0 })).toThrow(/graphWindow inválido/)
    expect(() => sanitizeSettingsPatch({ graphWindow: -1 })).toThrow(/graphWindow inválido/)
    expect(() => sanitizeSettingsPatch({ graphWindow: 1.5 })).toThrow(/graphWindow inválido/)
    expect(() => sanitizeSettingsPatch({ branchStaleDays: -1 })).toThrow(/branchStaleDays inválido/)
    expect(() => sanitizeSettingsPatch({ branchStaleDays: 'abc' })).toThrow(/branchStaleDays inválido/)
    expect(() => sanitizeSettingsPatch({ inexistente: 1 })).toThrow(/desconhecido/)
    expect(() => sanitizeSettingsPatch({ githubOrg: 'com espaço' })).toThrow(/githubOrg inválido/)
    expect(() => sanitizeSettingsPatch({ githubBots: ['tem espaço'] })).toThrow(/login inválido/)
    expect(() => sanitizeSettingsPatch([] as unknown)).toThrow(/objeto de settings/)
  })

  it('listas deduplicam, aparam e limitam; excludePaths vazio vira [] (não undefined)', () => {
    const out = sanitizeSettingsPatch({ excludePaths: 'a/**, a/**,  b/** ', botBranches: [] })
    expect(out.excludePaths).toEqual(['a/**', 'b/**'])
    expect(out.botBranches).toEqual([])
  })
})

describe('clearedFields + applySettingsPatch', () => {
  it('null no corpo marca o campo como limpo (some do settings salvo)', () => {
    expect(clearedFields({ timezone: null, githubOrg: 'acme', graphWindow: 5 })).toEqual(['timezone'])
    const current = { timezone: 'UTC', graphWindow: 2000, githubOrg: 'old' }
    const patch = sanitizeSettingsPatch({ graphWindow: 100, timezone: null })
    const next = applySettingsPatch(current, patch, clearedFields({ graphWindow: 100, timezone: null }))
    expect(next).toEqual({ version: 1, graphWindow: 100, githubOrg: 'old' })
    expect('timezone' in next).toBe(false)
    // não muta o atual
    expect(current.timezone).toBe('UTC')
  })

  it('patch sem mudanças devolve cópia com a versão', () => {
    expect(applySettingsPatch({ timezone: 'UTC' }, {})).toEqual({ version: 1, timezone: 'UTC' })
  })
})

describe('readSettings / writeSettings', () => {
  it('arquivo ausente = settings vazio; ida e volta preserva; arquivo inválido = erro nomeado', () => {
    const file = tmpFile()
    expect(readSettings(file)).toEqual(emptySettings())
    writeSettings({ version: 1, timezone: 'UTC', graphWindow: 50 }, file)
    expect(readSettings(file)).toEqual({ version: 1, timezone: 'UTC', graphWindow: 50 })
    writeFileSync(file, '[]')
    expect(() => readSettings(file)).toThrow(/settings\.json inválido/)
  })
})

describe('legacyEnvPresent / settingsKeysInEnv', () => {
  it('detecta as chaves legadas (DEFAULT_REPOS/PRODUCTION_REF/INTEGRATION_REFS) só com valor', () => {
    expect(legacyEnvPresent({ GITVIEW_DEFAULT_REPOS: ' a ', GITVIEW_PRODUCTION_REF: '' })).toEqual(['GITVIEW_DEFAULT_REPOS'])
    expect(legacyEnvPresent({})).toEqual([])
  })

  it('lista as chaves de settings ainda no .env (fallback)', () => {
    const keys = settingsKeysInEnv({ GITVIEW_TIMEZONE: 'UTC', GITVIEW_GITHUB_TOKEN: 'x', GITVIEW_GRAPH_WINDOW: '10' })
    expect(keys).toEqual(['GITVIEW_TIMEZONE', 'GITVIEW_GRAPH_WINDOW'])
  })
})
