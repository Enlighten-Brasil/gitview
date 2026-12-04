<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { nestBySum } from '../aggregations'
import { axisLabel, chartPalette, legendText, PALETTE, splitLine, tooltipBase } from '../chartTheme'
import { todayYmd } from '../compare'
import { compareMode, currentWindowNow, windowB } from '../compare-mode'
import { relativeCommits } from '../compareSeries'
import { authorSelected, daily, filteredMonthly, filteredWeekly, inPeriodMonth, isBot, loadDaily, repoSelected, scopeMatches, stats } from '../data'
import ChartPanel from './ChartPanel.vue'

/**
 * Timeline de commits por dev. Sem `author`, é o painel do dashboard (linhas já
 * filtradas pelo store, série por dev); com `author` (perfil do dev, issue #41)
 * corta só as linhas desse autor por período — a mesma regra dos cards. O
 * escopo de trabalho (issue #129) vale nos dois branches: o do dashboard herda
 * das projeções filtradas; o do perfil aplica scopeMatches direto.
 */
const props = defineProps<{ author?: string }>()

const granularity = ref<'week' | 'month'>('week')

// modo Comparar (issue #314): a MESMA timeline passa a sobrepor A × B diário
// (alinhada pelo dia relativo) — sem mudar o painel, só o que ele mostra
watch(() => compareMode.active, (v) => {
  if (v)
    void loadDaily()
}, { immediate: true })

const { t } = useI18n({ useScope: 'global' })

// título do painel: unidade (mesma chave dos botões); o sufixo "(por dev)" fica
// no DASHBOARD (sem `author`) — mesma semântica do template original
const title = computed(() => {
  if (compareMode.active && daily.value)
    return t('chart.compare.title')
  const unit = granularity.value === 'week' ? t('chart.week') : t('chart.month')
  const base = t('chart.timeline.byUnit', { unit })
  return props.author ? base : `${base} ${t('chart.timeline.perAuthor')}`
})

// linhas normalizadas para o eixo — o perfil ignora a seleção de repo/autores
// do dashboard (a rota /devs/:name só tem filtro de período + escopo)
const rows = computed(() => {
  if (props.author) {
    return granularity.value === 'week'
      ? (stats.value?.weekly ?? [])
          .filter(r => r.author === props.author && inPeriodMonth(r.week) && scopeMatches(r))
          .map(r => ({ author: r.author, period: r.week, commits: r.commits }))
      : (stats.value?.monthly ?? [])
          .filter(r => r.author === props.author && inPeriodMonth(r.month) && scopeMatches(r))
          .map(r => ({ author: r.author, period: r.month, commits: r.commits }))
  }
  return granularity.value === 'week'
    ? filteredWeekly.value.map(r => ({ author: r.author, period: r.week, commits: r.commits }))
    : filteredMonthly.value.map(r => ({ author: r.author, period: r.month, commits: r.commits }))
})

const option = computed<EChartsOption>(() => {
  // modo Comparar: duas linhas diárias A × B (A sólida com área, B tracejada)
  if (compareMode.active && daily.value) {
    const a = currentWindowNow(todayYmd())
    const b = windowB(a, compareMode.preset, compareMode.custom)
    const points = relativeCommits(daily.value, a, b, r =>
      repoSelected(r.repo) && authorSelected(r.author, isBot(r.author)) && scopeMatches(r))
    return {
      color: PALETTE,
      tooltip: tooltipBase({ trigger: 'axis', axisPointer: { type: 'line' } }),
      legend: { top: 0, textStyle: legendText() },
      grid: { left: 50, right: 20, top: 40, bottom: 60 },
      xAxis: { type: 'category', data: points.map(p => String(p.index)), axisLabel: axisLabel({ hideOverlap: true }) },
      yAxis: { type: 'value', axisLabel: axisLabel(), splitLine: splitLine() },
      dataZoom: [{ type: 'inside' }, { type: 'slider', height: 18, bottom: 8 }],
      series: [
        { name: t('chart.compare.a'), type: 'line', showSymbol: points.length < 10, symbolSize: 5, areaStyle: { opacity: 0.12 }, data: points.map(p => p.a) },
        { name: t('chart.compare.b'), type: 'line', showSymbol: points.length < 10, symbolSize: 5, lineStyle: { type: 'dashed' }, data: points.map(p => p.b) },
      ],
    }
  }
  const periods = [...new Set(rows.value.map(r => r.period))].sort()
  const byAuthor = nestBySum(rows.value, r => r.author, r => r.period)
  const authors = [...byAuthor.keys()].sort()

  const series = authors.map(author => ({
    name: author,
    type: 'bar' as const,
    stack: 'commits',
    emphasis: { focus: 'series' as const },
    // autor sempre existe no mapa (authors vem de byAuthor.keys()); `?.` cobre a folha
    data: periods.map(p => byAuthor.get(author)?.get(p) ?? 0),
  }))

  return {
    color: chartPalette(),
    tooltip: tooltipBase({ trigger: 'axis', axisPointer: { type: 'shadow' } }),
    // perfil do dev: autor único, legenda dispensável; `top` explícito — o
    // default do ECharts é BASE e a legenda caía sobre o slider do dataZoom
    legend: props.author ? undefined : { type: 'scroll', top: 0, textStyle: legendText() },
    grid: { left: 50, right: 20, top: props.author ? 20 : 40, bottom: 60 },
    xAxis: { type: 'category', data: periods, axisLabel: axisLabel() },
    yAxis: { type: 'value', axisLabel: axisLabel(), splitLine: splitLine() },
    dataZoom: [{ type: 'inside' }, { type: 'slider', height: 18, bottom: 8 }],
    series,
  }
})
</script>

<template>
  <ChartPanel
    :title="title"
    :option="option"
    icon="i-lucide-chart-column-stacked"
    :tall="!author"
  >
    <template #actions>
      <UButton size="xs" :color="granularity === 'week' ? 'primary' : 'neutral'" :variant="granularity === 'week' ? 'soft' : 'ghost'" :aria-pressed="granularity === 'week'" @click="granularity = 'week'">
        {{ t('chart.week') }}
      </UButton>
      <UButton size="xs" :color="granularity === 'month' ? 'primary' : 'neutral'" :variant="granularity === 'month' ? 'soft' : 'ghost'" :aria-pressed="granularity === 'month'" @click="granularity = 'month'">
        {{ t('chart.month') }}
      </UButton>
    </template>
  </ChartPanel>
</template>
