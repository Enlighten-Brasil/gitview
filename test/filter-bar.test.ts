import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const filterBar = readFileSync(new URL('../src/components/FilterBar.vue', import.meta.url), 'utf8')

describe('filterBar — visibilidade do período', () => {
  it('oculta Período só em branches e compare, preservando os demais filtros', () => {
    expect(filterBar).toContain('const showPeriod = computed(() => route.meta.section !== \'branches\' && route.meta.section !== \'compare\')')
    expect(filterBar).toContain('route.meta.section !== \'branches\',')
  })
})
