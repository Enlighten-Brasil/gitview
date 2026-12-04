import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Integração do modo Comparar (issue #314) — contrato dos dois pontos de
 * entrada: o toggle/chips na sidebar e os cards da Visão geral em A×B.
 * O comportamento das janelas é testado em test/compare-mode.test.ts.
 */

const bar = readFileSync(new URL('../src/components/FilterBar.vue', import.meta.url), 'utf8')
const cards = readFileSync(new URL('../src/components/SummaryCards.vue', import.meta.url), 'utf8')

describe('modo Comparar — integração', () => {
  it('a sidebar tem o toggle e os três chips de B (sem calendários duplos)', () => {
    expect(bar).toContain('compareMode.active')
    expect(bar).toContain('toggleCompare')
    expect(bar).toContain('compareMode.preset = p')
    expect(bar).toContain('\'previous\', \'lastYear\', \'custom\'')
  })

  it('os cards comparam A×B pelo motor sobre daily.json quando o modo está ativo', () => {
    expect(cards).toContain('compareWindows(daily.value, a, b, r =>')
    expect(cards).toContain('currentWindowNow(todayYmd())')
    expect(cards).toContain('windowB(a, compareMode.preset, compareMode.custom')
    expect(cards).toContain('v-if="comparison"')
  })

  it('o modo carrega o daily.json sob demanda (idempotente)', () => {
    expect(cards).toContain('loadDaily()')
  })
})
