<script setup lang="ts">
/**
 * Cards KPI do comparativo (issue #301) — cada card mostra o valor da janela
 * A (base) e o delta % vs janela B (comparado), no padrão do SummaryCards:
 * métricas de volume "sobem = bom", linhas neutras; pct null (B = 0) omite o
 * delta (sem divisão por zero) e o tooltip mostra o valor de B para contexto.
 */
import type { MetricDelta, MetricKey, WindowMetrics } from '@/compare'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import StatCard from '@/components/StatCard.vue'
import { fmtCompact } from '@/format'
import { DELTA_FLAT_PCT } from '@/thresholds'

const props = defineProps<{ a: WindowMetrics, b: WindowMetrics }>()

const { t } = useI18n({ useScope: 'global' })

interface MetricSpec {
  key: MetricKey
  label: string
  icon: string
  /** métrica de volume: subida é boa (cor no delta); linhas ficam neutras */
  judge: boolean
  /** compacto (linhas/commits) · inteiro · 1 casa decimal · percentual (taxas) */
  fmt: 'compact' | 'int' | 'decimal' | 'percent'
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

function fmtValue(v: number, fmt: MetricSpec['fmt']): string {
  if (fmt === 'compact')
    return fmtCompact(v)
  if (fmt === 'decimal')
    return v.toFixed(1)
  if (fmt === 'percent')
    return `${Math.round(v * 100)}%`
  return String(v)
}

/** delta pro StatCard — cor pela regra `judge`; pct null omite (B = 0) */
function cardDelta(d: MetricDelta, judge: boolean) {
  if (d.pct == null)
    return undefined
  const pct = Math.round(d.pct * 100)
  const dir = pct > DELTA_FLAT_PCT ? 'up' as const : pct < -DELTA_FLAT_PCT ? 'down' as const : 'flat' as const
  const cls = !judge ? 'text-dimmed' : dir === 'up' ? 'text-success' : dir === 'down' ? 'text-error' : 'text-dimmed'
  return { pct: Math.abs(pct), dir, class: cls, tooltip: t('compare.cardsBTooltip', { value: fmtValue(d.b, 'compact') }) }
}

const cards = computed(() => METRICS.map(m => ({
  key: m.key,
  value: fmtValue(props.a[m.key], m.fmt),
  label: t(m.label),
  icon: m.icon,
  delta: cardDelta({ a: props.a[m.key], b: props.b[m.key], delta: props.a[m.key] - props.b[m.key], pct: props.b[m.key] !== 0 ? (props.a[m.key] - props.b[m.key]) / props.b[m.key] : null }, m.judge),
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

<style scoped>
.cards-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--ui-text-dimmed);
  margin-bottom: 6px;
}
</style>
