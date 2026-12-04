import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Contrato da página /compare (issue #301) — mesmo padrão do reports-page:
 * o teste lê o fonte e valida os pontos de integração (meta da rota, wiring do
 * motor, predicado de filtros e a degradação sem daily.json). A lógica de
 * métricas vive testada em test/compare.test.ts; aqui é o encaixe da página.
 */

const page = readFileSync(new URL('../src/pages/(app)/compare.vue', import.meta.url), 'utf8')

describe('página /compare — contrato', () => {
  it('define a rota na seção compare com filtros full e título de nav', () => {
    expect(page).toContain('section: \'compare\'')
    expect(page).toContain('filters: \'full\'')
    expect(page).toContain('title: \'nav.sections.compare\'')
  })

  it('conecta o motor compareWindows com o predicado único de seleção', () => {
    expect(page).toContain('compareWindows(daily.value, a.value, b.value, pred)')
    expect(page).toContain('repoSelected(r.repo)')
    expect(page).toContain('authorSelected(r.author, isBot(r.author))')
    expect(page).toContain('scopeMatches(r)')
  })

  it('default das janelas: A do período do dashboard (custom/cutoff/30d) e B anterior', () => {
    expect(page).toContain('isCustomRange()')
    expect(page).toContain('cutoff()')
    expect(page).toContain('dashboardPresetWindow(todayDataTz(cut), today)')
    expect(page).toContain('lastNDaysWindow(30, today)')
    expect(page).toContain('pairFromWindow(anchorWindow())')
  })

  it('carrega o daily.json no mount e degrada com aviso quando ausente', () => {
    expect(page).toContain('onMounted(loadDaily)')
    expect(page).toContain('v-else-if="!daily"')
    expect(page).toContain('t(\'compare.noDaily\')')
  })

  it('separa loading, erro de rede/servidor (retry) e arquivo ausente (recolete)', () => {
    expect(page).toContain('dailyLoading')
    expect(page).toContain('dailyNetworkError')
    expect(page).toContain('dailyServerError')
    expect(page).toContain('loadDaily(true)')
  })

  it('janelas viajam na URL (aFrom/aTo/bFrom/bTo) e a exportação sai do mesmo markdown', () => {
    expect(page).toContain('compareQueryOf(')
    expect(page).toContain('compareQueryForStorage(')
    expect(page).toContain('buildCompareReport(')
    expect(page).toContain('exportPdf(report.value.markdown')
  })

  it('renderiza cards, gráficos e as tabelas de evolução por dev/repo', () => {
    expect(page).toContain('<CompareCards')
    expect(page).toContain('<CompareTimelineChart')
    expect(page).toContain('<CompareFlowCards')
    expect(page).toContain('<CompareTypesChart')
    expect(page).toContain('compareFlow(')
    expect(page).toContain('<CompareDevBars')
    expect(page).toContain('result.byAuthor')
    expect(page).toContain('result.byRepo')
  })
})
