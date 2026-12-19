import { describe, expect, it } from 'vitest'
import { addMatches, orgLabel, orgValue, refsSummary } from '../src/repos-helpers'

/**
 * Lógica pura da página `/repos` (#326): valor/label de org (pessoal vira
 * `@user`), filtro do modal de adicionar (esconde registrados + busca) e
 * resumo de refs. Fixtures inline, sem DOM/rede.
 */

describe('orgValue / orgLabel', () => {
  it('org pessoal vira @user e o rótulo marca (pessoal); org normal passa direto', () => {
    expect(orgValue({ login: 'ana', personal: true })).toBe('@user')
    expect(orgValue({ login: 'acme' })).toBe('acme')
    expect(orgLabel({ login: 'ana', personal: true })).toBe('ana (pessoal)')
    expect(orgLabel({ login: 'acme' })).toBe('acme')
  })
})

describe('addMatches', () => {
  const options = [
    { name: 'demo-api', archived: false },
    { name: 'demo-web', archived: false },
    { name: 'demo-sdk', archived: true },
  ]

  it('esconde os já registrados (case-insensitive)', () => {
    expect(addMatches(options, ['DEMO-API'], '').map(o => o.name)).toEqual(['demo-web', 'demo-sdk'])
  })

  it('filtra pela busca como substring do nome (case-insensitive)', () => {
    expect(addMatches(options, [], 'WEB').map(o => o.name)).toEqual(['demo-web'])
    expect(addMatches(options, [], 'demo-').map(o => o.name)).toEqual(['demo-api', 'demo-web', 'demo-sdk'])
    expect(addMatches(options, [], 'nada')).toEqual([])
  })

  it('busca + registrados combinam; query só de espaços não filtra', () => {
    expect(addMatches(options, ['demo-sdk'], '   ').map(o => o.name)).toEqual(['demo-api', 'demo-web'])
    expect(addMatches(options, ['demo-api'], 'demo-a')).toEqual([])
  })
})

describe('refsSummary', () => {
  it('mostra prod e integração; ausente vira —', () => {
    expect(refsSummary({ production: 'main', integration: ['develop', 'staging'] })).toBe('prod main · int develop,staging')
    expect(refsSummary({})).toBe('prod — · int —')
    expect(refsSummary({ production: 'main' })).toBe('prod main · int —')
    expect(refsSummary({ integration: ['develop'] })).toBe('prod — · int develop')
  })
})
