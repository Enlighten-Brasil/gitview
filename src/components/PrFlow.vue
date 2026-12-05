<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { axisLabel, ct, legendText, splitLine, tooltipBase } from '../chartTheme'
import { compareMode } from '../compare-mode'
import { compareAB } from '../compareDashboard'
import { prsForWindow } from '../compareFlow'
import { lastNWeekKeys } from '../data'
import { fmtDuration, fmtInt } from '../format'
import { authorSelected, ghIsBot, ghName, github, medianCycleHours, mergedPrs, mergedWithoutReview, openPrs, repoSelected } from '../github'
import { weeklyPrFlow } from '../overview'
import { DELTA_FLAT_PCT } from '../thresholds'
import ChartPanel from './ChartPanel.vue'

/**
 * Fluxo de entrega (PRs) da Visão geral — "está fluindo?": KPIs do período
 * (abertos agora, merged, cycle time, merge sem review) + sparkline merged ×
 * criados nas últimas WEEKS semanas. Janela fixa intencional (convenção do
 * rodapé): a sparkline não segue o filtro de período — os KPIs seguem.
 */
const WEEKS = 12

const { t } = useI18n({ useScope: 'global' })

const weeks = lastNWeekKeys(WEEKS)

// PRs selecionados pela sidebar (repos/devs/bots) sem corte de período — a
// sparkline é janela fixa; "abertos agora" é "agora" por definição
const selectedPrs = computed(() =>
  (github.value?.prs ?? []).filter(pr => repoSelected(pr.repo) && authorSelected(ghName(pr.author), ghIsBot(pr.author))),
)

const flow = computed(() => weeklyPrFlow(selectedPrs.value, weeks))

// modo Comparar (issue #314): os KPIs de fluxo mostram A/B/Δ por janela
// (merged, criados, cycle mediano, reviews, merge sem review) — sparkline igual
const flowCmp = computed(() => {
  if (!compareMode.active || !github.value)
    return null
  const { a, b } = compareAB.value
  // reutiliza selectedPrs (mesmo recorte da sparkline) em vez de outro prPred
  return {
    a: prsForWindow(selectedPrs.value, a, undefined, ghIsBot),
    b: prsForWindow(selectedPrs.value, b, undefined, ghIsBot),
  }
})

/** delta do KPI de fluxo: % com sinal; null vira '' (sem badge) */
function kpiDelta(a: number, b: number, tone: 'upGood' | 'neutral' = 'upGood'): { text: string, cls: string } {
  if (b === 0)
    return { text: '', cls: 'text-dimmed' }
  const pct = Math.round(((a - b) / b) * 100)
  const dir = pct > DELTA_FLAT_PCT ? 'up' : pct < -DELTA_FLAT_PCT ? 'down' : 'flat'
  const cls = tone === 'neutral' ? 'text-dimmed' : dir === 'up' ? 'text-success' : dir === 'down' ? 'text-error' : 'text-dimmed'
  return { text: `${pct > 0 ? '+' : ''}${pct}%`, cls }
}

/** taxa de merge sem review: o que importa é a TAXA, não a contagem — variação em p.p. */
function noReviewRate(m: { merged: number, mergedWithoutReview: number }): number {
  return m.merged ? m.mergedWithoutReview / m.merged : 0
}

function noReviewDelta(a: { merged: number, mergedWithoutReview: number }, b: { merged: number, mergedWithoutReview: number }): { text: string, cls: string } {
  const pp = Math.round((noReviewRate(a) - noReviewRate(b)) * 100)
  // menos merge sem review = melhor (down = verde)
  const cls = pp < 0 ? 'text-success' : pp > 0 ? 'text-error' : 'text-dimmed'
  return { text: `${pp > 0 ? '+' : ''}${pp} p.p.`, cls }
}

const kpis = computed(() => {
  const c = flowCmp.value
  if (!c) {
    return [
      { value: fmtInt(openPrs.value.length), label: t('ui.prFlow.open'), delta: null },
      { value: fmtInt(mergedPrs.value.length), label: t('ui.prFlow.merged'), delta: null },
      { value: mergedPrs.value.length ? fmtDuration(medianCycleHours.value) : t('chart.dash'), label: t('ui.prFlow.median'), delta: null },
      { value: t('ui.pct', { n: mergedWithoutReview.value.pct }), label: t('ui.prFlow.noReview'), delta: null },
    ]
  }
  const m = c
  return [
    { value: fmtInt(openPrs.value.length), label: t('ui.prFlow.open'), delta: null },
    { value: fmtInt(m.a.merged), label: t('ui.prFlow.merged'), delta: kpiDelta(m.a.merged, m.b.merged) },
    { value: m.a.cycleMedianHours != null ? fmtDuration(m.a.cycleMedianHours) : t('chart.dash'), label: t('ui.prFlow.median'), delta: kpiDelta(m.a.cycleMedianHours ?? 0, m.b.cycleMedianHours ?? 0, 'neutral') },
    { value: fmtInt(m.a.reviews), label: t('ui.prFlow.reviews'), delta: kpiDelta(m.a.reviews, m.b.reviews) },
    { value: t('ui.pct', { n: Math.round(noReviewRate(m.a) * 100) }), label: t('ui.prFlow.noReview'), delta: noReviewDelta(m.a, m.b) },
  ]
})

const option = computed<EChartsOption>(() => ({
  tooltip: tooltipBase({ trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: unknown) => fmtInt(Number(v)) }),
  legend: { top: 0, right: 0, textStyle: legendText() },
  grid: { left: 40, right: 20, top: 30, bottom: 24 },
  xAxis: { type: 'category', data: weeks, axisLabel: axisLabel() },
  yAxis: { type: 'value', axisLabel: axisLabel(), splitLine: splitLine() },
  series: [
    {
      name: t('ui.prFlow.seriesMerged'),
      type: 'bar',
      data: flow.value.map(f => f.merged),
      itemStyle: { color: ct.success500 },
      barMaxWidth: 14,
    },
    {
      name: t('ui.prFlow.seriesOpened'),
      type: 'bar',
      data: flow.value.map(f => f.opened),
      itemStyle: { color: ct.warning500 },
      barMaxWidth: 14,
    },
  ],
}))
</script>

<template>
  <ChartPanel :title="t('ui.prFlow.title')" icon="i-lucide-git-pull-request" :option="option">
    <template #pre>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        <div v-for="k in kpis" :key="k.label">
          <div class="text-lg font-semibold leading-tight">
            {{ k.value }}<span v-if="k.delta && k.delta.text" class="text-xs font-normal ml-1" :class="k.delta.cls">{{ k.delta.text }}</span>
          </div>
          <div class="text-xs text-dimmed">
            {{ k.label }}
          </div>
        </div>
      </div>
    </template>
    <template #footer>
      <p class="text-xs text-dimmed">
        {{ t('ui.prFlow.footnote', { n: WEEKS }) }}
      </p>
    </template>
  </ChartPanel>
</template>
