<script setup lang="ts">
/**
 * Barras comparativas A × B por dev do comparativo (issue #302) — a mesma
 * decomposição da tabela de evolução em formato visual: duas barras por dev
 * (A sólida, B mais clara), ordem já vindo do motor (maior evolução primeiro).
 */
import type { EChartsOption } from 'echarts'
import type { EntityCompare } from '@/compare'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { axisLabel, legendText, PALETTE, splitLine, tooltipBase } from '@/chartTheme'
import ChartPanel from '@/components/ChartPanel.vue'

const props = defineProps<{ rows: readonly EntityCompare[] }>()

const { t } = useI18n({ useScope: 'global' })

const option = computed<EChartsOption>(() => {
  // eixo de devs: menor evolução em cima (o ECharts desenha o eixo de baixo pra cima)
  const devs = [...props.rows].map(r => r.key).reverse()
  const a = [...props.rows].map(r => r.commits.a).reverse()
  const b = [...props.rows].map(r => r.commits.b).reverse()
  return {
    color: PALETTE,
    tooltip: tooltipBase({ trigger: 'axis', axisPointer: { type: 'shadow' } }),
    legend: { top: 0, textStyle: legendText() },
    grid: { left: 70, right: 24, top: 40, bottom: 10 },
    xAxis: { type: 'value', axisLabel: axisLabel(), splitLine: splitLine() },
    yAxis: { type: 'category', data: devs, axisLabel: axisLabel() },
    series: [
      { name: t('compare.windowA'), type: 'bar', data: a, barGap: '20%' },
      { name: t('compare.windowB'), type: 'bar', data: b },
    ],
  }
})
</script>

<template>
  <ChartPanel
    :title="t('compare.chart.devs')"
    :option="option"
    icon="i-lucide-chart-bar"
  />
</template>
