<script setup lang="ts">
/**
 * Cards de fluxo do comparativo (issue #302) — PRs e releases por janela
 * (A/B/Δ) com a semântica da casa (cycle mediano, merge sem review) e o
 * caveat rotulado da janela do coletor (~400d de merged no github.json).
 * Cycle e "sem review" têm cor invertida (menos é melhor).
 */
import type { MetricDelta } from '@/compare'
import type { FlowCompare } from '@/compareFlow'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import StatCard from '@/components/StatCard.vue'
import { fmtDuration } from '@/format'
import { DELTA_FLAT_PCT } from '@/thresholds'

const props = defineProps<{ flow: FlowCompare }>()

const { t, locale } = useI18n({ useScope: 'global' })

interface FlowCard {
  key: string
  value: string
  label: string
  icon: string
  /** 'down' = menos é melhor (cor invertida) */
  good: 'up' | 'down' | 'neutral'
  delta?: { pct: number, dir: 'up' | 'down' | 'flat', class: string, tooltip?: string }
}

/** delta pronto pro StatCard — 'down' inverte a cor (menos é melhor) */
function cardDelta(d: MetricDelta | null, good: FlowCard['good']) {
  if (!d || d.pct == null)
    return undefined
  const pct = Math.round(d.pct * 100)
  const dir = pct > DELTA_FLAT_PCT ? 'up' as const : pct < -DELTA_FLAT_PCT ? 'down' as const : 'flat' as const
  let cls = 'text-dimmed'
  if (good !== 'neutral' && dir !== 'flat')
    cls = (dir === 'up') === (good === 'up') ? 'text-success' : 'text-error'
  return { pct: Math.abs(pct), dir, class: cls }
}

const cards = computed<FlowCard[]>(() => {
  const f = props.flow
  const cycle = (side: 'a' | 'b'): string | null =>
    f[side].cycleMedianHours != null ? fmtDuration(f[side].cycleMedianHours, locale.value) : null
  const cadence = (side: 'a' | 'b'): string | null => {
    const days = f.releases[side].cadenceDays
    return days != null ? `${Math.round(days)}d` : null
  }
  const both = (k: keyof typeof f.deltas): MetricDelta | null =>
    f.a[k] != null && f.b[k] != null ? f.deltas[k] : null
  const relDelta = (k: 'releases' | 'cadenceDays'): MetricDelta | null => {
    const a = k === 'releases' ? f.releases.a.releases : f.releases.a.cadenceDays
    const b = k === 'releases' ? f.releases.b.releases : f.releases.b.cadenceDays
    return a != null && b != null ? { a, b, delta: a - b, pct: b !== 0 ? (a - b) / b : null } : null
  }
  return [
    { key: 'merged', value: String(f.a.merged), label: t('compare.pr.merged'), icon: 'i-lucide-git-merge', good: 'up', delta: cardDelta(f.deltas.merged, 'up') },
    { key: 'opened', value: String(f.a.opened), label: t('compare.pr.opened'), icon: 'i-lucide-git-pull-request', good: 'neutral', delta: cardDelta(f.deltas.opened, 'neutral') },
    { key: 'cycle', value: cycle('a') ?? '—', label: t('compare.pr.cycle'), icon: 'i-lucide-timer', good: 'down', delta: cardDelta(both('cycleMedianHours'), 'down') },
    { key: 'reviews', value: String(f.a.reviews), label: t('compare.pr.reviews'), icon: 'i-lucide-message-square-text', good: 'up', delta: cardDelta(f.deltas.reviews, 'up') },
    { key: 'noReview', value: String(f.a.mergedWithoutReview), label: t('compare.pr.noReview'), icon: 'i-lucide-git-pull-request-closed', good: 'down', delta: cardDelta(f.deltas.mergedWithoutReview, 'down') },
    { key: 'releases', value: String(f.releases.a.releases), label: t('compare.release.count'), icon: 'i-lucide-rocket', good: 'neutral', delta: cardDelta(relDelta('releases'), 'neutral') },
    { key: 'cadence', value: cadence('a') ?? '—', label: t('compare.release.cadence'), icon: 'i-lucide-calendar-clock', good: 'neutral', delta: cardDelta(relDelta('cadenceDays'), 'neutral') },
  ]
})
</script>

<template>
  <div>
    <div class="cards-label">
      {{ t('compare.flow.title') }}
    </div>
    <div class="cards-grid">
      <StatCard
        v-for="c in cards"
        :key="c.key"
        :value="c.value"
        :label="c.label"
        :icon="c.icon"
        :delta="c.delta"
      />
    </div>
    <p class="text-xs text-dimmed mt-2">
      {{ t('compare.pr.caveat') }}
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
