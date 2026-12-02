<script setup lang="ts">
/**
 * Tabela de evolução por entidade do comparativo (issue #301) — dev ou repo,
 * colunas A · B · Δ · %. Ordem já vem do motor (delta de commits desc);
 * pct null (B = 0) mostra "novo"/"—" em vez de percentual fabricado.
 */
import type { EntityCompare, MetricDelta } from '@/compare'
import { useI18n } from 'vue-i18n'
import { fmtCompact } from '@/format'

const props = defineProps<{
  rows: EntityCompare[]
  title: string
  /** cabeçalho da coluna de entidade (chave i18n) */
  keyLabel: string
}>()

const { t } = useI18n({ useScope: 'global' })

/** % com sinal; B = 0 → "novo" (A positivo) ou "—" */
function pctCell(d: MetricDelta): string {
  if (d.pct != null) {
    const pct = Math.round(d.pct * 100)
    return `${pct > 0 ? '+' : ''}${pct}%`
  }
  return d.a > 0 ? t('compare.new') : '—'
}

function deltaCell(d: MetricDelta): string {
  return `${d.delta > 0 ? '+' : ''}${fmtCompact(d.delta)}`
}

function deltaClass(d: MetricDelta): string {
  return d.delta > 0 ? 'text-success' : d.delta < 0 ? 'text-error' : 'text-dimmed'
}
</script>

<template>
  <div>
    <div class="cards-label">
      {{ props.title }}
    </div>
    <div v-if="props.rows.length === 0" class="text-sm text-dimmed">
      {{ t('compare.empty') }}
    </div>
    <div v-else class="overflow-x-auto">
      <table class="data-table">
        <thead>
          <tr>
            <th>{{ t(props.keyLabel) }}</th>
            <th class="text-right">
              {{ t('compare.table.a') }}
            </th>
            <th class="text-right">
              {{ t('compare.table.b') }}
            </th>
            <th class="text-right">
              {{ t('compare.table.delta') }}
            </th>
            <th class="text-right">
              {{ t('compare.table.pct') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in props.rows" :key="row.key">
            <td class="font-medium">
              {{ row.key }}
            </td>
            <td class="text-right tabular-nums">
              {{ fmtCompact(row.commits.a) }}
            </td>
            <td class="text-right tabular-nums">
              {{ fmtCompact(row.commits.b) }}
            </td>
            <td class="text-right tabular-nums" :class="deltaClass(row.commits)">
              {{ deltaCell(row.commits) }}
            </td>
            <td class="text-right tabular-nums" :class="deltaClass(row.commits)">
              {{ pctCell(row.commits) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="text-xs text-dimmed mt-2">
      {{ t('compare.tableNote') }}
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
