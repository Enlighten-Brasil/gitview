<script setup lang="ts">
/**
 * Timeline sobreposta A × B do comparativo (issue #302) — as duas janelas
 * alinhadas pelo dia RELATIVO (1..N), o que compara o "formato" dos períodos
 * mesmo com tamanhos/datas diferentes. Linha A sólida, B tracejada (padrão
 * visual de comparativo), painel via ChartPanel (export PNG + empty state).
 */
import type { EChartsOption } from 'echarts'
import type { CompareWindow } from '@/compare'
import type { DailyRow } from '@/types'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { axisLabel, legendText, PALETTE, splitLine, tooltipBase } from '@/chartTheme'
import { relativeCommits } from '@/compareSeries'
import ChartPanel from '@/components/ChartPanel.vue'

const props = defineProps<{ rows: readonly DailyRow[], a: CompareWindow, b: CompareWindow, pred?: (r: DailyRow) => boolean }>()

const { t } = useI18n({ useScope: 'global' })

const option = computed<EChartsOption>(() => {
  const points = relativeCommits(props.rows, props.a, props.b, props.pred)
  return {
    color: PALETTE,
    tooltip: tooltipBase({ trigger: 'axis', axisPointer: { type: 'line' } }),
    legend: { top: 0, textStyle: legendText() },
    grid: { left: 40, right: 20, top: 40, bottom: 30 },
    xAxis: {
      type: 'category',
      data: points.map(p => String(p.index)),
      axisLabel: axisLabel({ hideOverlap: true }),
      name: t('compare.chart.day'),
      nameLocation: 'middle',
      nameGap: 24,
    },
    yAxis: { type: 'value', axisLabel: axisLabel(), splitLine: splitLine() },
    series: [
      {
        name: t('compare.windowA'),
        type: 'line',
        smooth: false,
        // janelas curtas (1-2 dias) ficariam invisíveis sem símbolo
        showSymbol: points.length < 10,
        symbolSize: 5,
        areaStyle: { opacity: 0.12 },
        data: points.map(p => p.a),
      },
      {
        name: t('compare.windowB'),
        type: 'line',
        smooth: false,
        showSymbol: points.length < 10,
        symbolSize: 5,
        lineStyle: { type: 'dashed' },
        data: points.map(p => p.b),
      },
    ],
  }
})
</script>

<template>
  <ChartPanel
    :title="t('compare.chart.timeline')"
    :option="option"
    icon="i-lucide-chart-line"
  />
</template>
