<script setup lang="ts">
/**
 * Mix de tipos de commit do comparativo (issue #302) — barras agrupadas
 * A × B por tipo (feat/fix/…). monthlyTypes é agregado por MÊS: meses que
 * tocam as janelas entram inteiros — a limitação fica rotulada sob o gráfico.
 */
import type { EChartsOption } from 'echarts'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { axisLabel, legendText, PALETTE, splitLine, tooltipBase } from '@/chartTheme'
import ChartPanel from '@/components/ChartPanel.vue'

const props = defineProps<{ types: readonly { key: string, a: number, b: number }[] }>()

const { t } = useI18n({ useScope: 'global' })

const option = computed<EChartsOption>(() => ({
  color: PALETTE,
  tooltip: tooltipBase({ trigger: 'axis', axisPointer: { type: 'shadow' } }),
  legend: { top: 0, textStyle: legendText() },
  grid: { left: 40, right: 20, top: 40, bottom: 30 },
  xAxis: { type: 'category', data: props.types.map(x => x.key), axisLabel: axisLabel() },
  yAxis: { type: 'value', axisLabel: axisLabel(), splitLine: splitLine() },
  series: [
    { name: t('compare.windowA'), type: 'bar', data: props.types.map(x => x.a), barGap: '20%' },
    { name: t('compare.windowB'), type: 'bar', data: props.types.map(x => x.b) },
  ],
}))
</script>

<template>
  <div>
    <ChartPanel
      :title="t('compare.types.title')"
      :option="option"
      icon="i-lucide-tags"
    />
    <p class="text-xs text-dimmed mt-2">
      {{ t('compare.types.caveat') }}
    </p>
  </div>
</template>
