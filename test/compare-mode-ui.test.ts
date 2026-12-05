import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Integração do modo Comparar (issue #314) — contrato dos pontos de entrada:
 * toggle/chips na sidebar e projeção COMPARTILHADA (compareDashboard) usada
 * pelos painéis, em vez de compareWindows/loadDaily duplicados por componente.
 * O comportamento das janelas é testado em test/compare-mode.test.ts.
 */

const bar = readFileSync(new URL('../src/components/FilterBar.vue', import.meta.url), 'utf8')
const cards = readFileSync(new URL('../src/components/SummaryCards.vue', import.meta.url), 'utf8')
const dashboard = readFileSync(new URL('../src/compareDashboard.ts', import.meta.url), 'utf8')
const timeline = readFileSync(new URL('../src/components/CommitsTimeline.vue', import.meta.url), 'utf8')

describe('modo Comparar — integração', () => {
  it('a sidebar tem o toggle e os três chips de B (sem calendários duplos)', () => {
    expect(bar).toContain('compareMode.active')
    expect(bar).toContain('toggleCompare')
    expect(bar).toContain('compareMode.preset = p')
    expect(bar).toContain('\'previous\', \'lastYear\', \'custom\'')
  })

  it('os cards consomem a projeção compartilhada A×B', () => {
    expect(cards).toContain('compareResult')
    expect(cards).toContain('v-if="comparison"')
    expect(dashboard).toContain('compareWindows(daily.value, a, b, dailyRowPredicate())')
  })

  it('a carga do daily.json fica na projeção, uma única vez por ativação', () => {
    expect(dashboard).toContain('watch(() => compareMode.active')
    expect(dashboard).toContain('void loadDaily()')
    expect(cards).not.toContain('loadDaily')
  })

  it('a timeline usa o predicado do perfil quando há author (não o global)', () => {
    expect(timeline).toContain('dailyRowPredicate(props.author)')
  })
})
