<script setup lang="ts">
/**
 * Cards KPI do comparativo (issue #301) — cada card mostra o valor da janela
 * A (base) e o delta % vs janela B (comparado), no padrão do SummaryCards:
 * métricas de volume "sobem = bom", linhas neutras; pct null (B = 0) omite o
 * delta (sem divisão por zero) e o tooltip mostra o valor de B para contexto.
 */
import type { MetricDelta, MetricKey, WindowMetrics } from '@/compare'
import type { CompareCardFormat } from '@/compareCards'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { compareCardDelta, fmtCompareCardValue } from '@/compareCards'
import StatCard from '@/components/StatCard.vue'

const props = defineProps<{ a: WindowMetrics, b: WindowMetrics, deltas: Record<MetricKey, MetricDelta> }>()

const { t } = useI18n({ useScope: 'global' })

interface MetricSpec {
  key: MetricKey
  label: string
  icon: string
  /** métrica de volume: subida é boa (cor no delta); linhas ficam neutras */
  judge: boolean
  /** compacto (linhas/commits) · inteiro · 1 casa decimal · percentual (taxas) */
  fmt: CompareCardFormat
}

const METRICS: MetricSpec[] = [
  { key: 'commits', label: 'compare.metric.commits', icon: 'i-lucide-git-commit-horizontal', judge: true, fmt: 'compact' },
  { key: 'additions', label: 'compare.metric.linesPlus', icon: 'i-lucide-plus', judge: false, fmt: 'compact' },
  { key: 'deletions', label: 'compare.metric.linesMinus', icon: 'i-lucide-minus', judge: false, fmt: 'compact' },
  { key: 'activeDays', label: 'compare.metric.activeDays', icon: 'i-lucide-calendar-check', judge: true, fmt: 'int' },
  { key: 'commitsPerActiveDay', label: 'compare.metric.commitsPerDay', icon: 'i-lucide-gauge', judge: true, fmt: 'decimal' },
  { key: 'authors', label: 'compare.metric.devs', icon: 'i-lucide-users', judge: true, fmt: 'int' },
  { key: 'repos', label: 'compare.metric.repos', icon: 'i-lucide-git-branch', judge: true, fmt: 'int' },
  // off-hours em TAXA sobre commits (issue #301) — não contagem
  { key: 'weekendShare', label: 'compare.metric.weekend', icon: 'i-lucide-calendar-off', judge: false, fmt: 'percent' },
  { key: 'nightShare', label: 'compare.metric.night', icon: 'i-lucide-moon', judge: false, fmt: 'percent' },
]

const cards = computed(() => METRICS.map(m => ({
  key: m.key,
  value: fmtCompareCardValue(props.a[m.key], m.fmt),
  label: t(m.label),
  icon: m.icon,
  delta: compareCardDelta(props.deltas[m.key], m.judge, m.fmt, value => t('compare.cardsBTooltip', { value })),
  // "novo" só para contagens: taxa 0 em B significa 0%, não ausência de dado
  sub: m.fmt !== 'percent' && props.b[m.key] === 0 && props.a[m.key] > 0 ? t('compare.new') : undefined,
})))
</script>

<template>
  <div>
    <div class="cards-label">
      {{ t('compare.cardsTitle') }}
    </div>
    <div class="cards-grid">
      <StatCard
        v-for="c in cards"
        :key="c.key"
        :value="c.value"
        :label="c.label"
        :icon="c.icon"
        :sub="c.sub"
        :delta="c.delta"
      />
    </div>
    <p class="text-xs text-dimmed mt-2">
      {{ t('compare.cardsNote') }}
    </p>
  </div>
</template>
