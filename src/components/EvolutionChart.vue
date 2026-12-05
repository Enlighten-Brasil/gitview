<script setup lang="ts">
import type { EChartsOption } from 'echarts'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { axisLabel, chartPalette, legendText, splitLine, tooltipBase } from '../chartTheme'
import { filteredMonthly, filteredWeekly } from '../data'
import { buildEvolution } from '../evolution'
import { loadTeam, team } from '../team'
import ChartPanel from './ChartPanel.vue'

/**
 * Evolução de commits por dev ou time ao longo do período — UMA resposta
 * visual direta (linhas por entidade), sem cruzar tabelas/heatmaps. Usa as
 * mesmas projeções filtradas do dashboard (período, repos, devs, escopo).
 */
const { t } = useI18n({ useScope: 'global' })

const entity = ref<'dev' | 'team'>('dev')
const granularity = ref<'week' | 'month'>('week')
const topN = ref(5)

// team.json só quando o modo Times é escolhido (a FilterBar já carrega em /devs)
watch(entity, (v) => {
  if (v === 'team')
    void loadTeam()
})

const sourceRows = computed(() =>
  granularity.value === 'week'
    ? filteredWeekly.value.map(r => ({ period: r.week, author: r.author, commits: r.commits }))
    : filteredMonthly.value.map(r => ({ period: r.month, author: r.author, commits: r.commits })),
)

const teamByAuthor = computed(() => new Map((team.value?.devs ?? []).map(d => [d.name, d.teams])))

const evolution = computed(() => buildEvolution(sourceRows.value, {
  entity: entity.value,
  topN: topN.value,
  teamByAuthor: teamByAuthor.value,
}))

const hasTeams = computed(() => (team.value?.teams.length ?? 0) > 0)

const title = computed(() => t('chart.evolution.title', {
  entity: entity.value === 'dev' ? t('chart.evolution.devs') : t('chart.evolution.teams'),
}))

const option = computed<EChartsOption>(() => ({
  color: chartPalette(),
  tooltip: tooltipBase({ trigger: 'axis', axisPointer: { type: 'line' } }),
  legend: { type: 'scroll', top: 0, textStyle: legendText() },
  grid: { left: 50, right: 20, top: 40, bottom: 40 },
  xAxis: {
    type: 'category',
    data: evolution.value.periods,
    axisLabel: axisLabel({ hideOverlap: true }),
  },
  yAxis: { type: 'value', axisLabel: axisLabel(), splitLine: splitLine() },
  series: evolution.value.series.map(s => ({
    name: s.name,
    type: 'line' as const,
    showSymbol: evolution.value.periods.length <= 16,
    symbolSize: 5,
    lineStyle: { width: 2 },
    emphasis: { focus: 'series' as const },
    data: s.values,
  })),
}))
</script>

<template>
  <div>
    <div class="mb-2 flex flex-wrap items-center gap-1.5">
      <UButton
        size="xs"
        :color="entity === 'dev' ? 'primary' : 'neutral'"
        :variant="entity === 'dev' ? 'soft' : 'outline'"
        :aria-pressed="entity === 'dev'"
        @click="entity = 'dev'"
      >
        {{ t('chart.evolution.devs') }}
      </UButton>
      <UButton
        size="xs"
        :color="entity === 'team' ? 'primary' : 'neutral'"
        :variant="entity === 'team' ? 'soft' : 'outline'"
        :aria-pressed="entity === 'team'"
        @click="entity = 'team'"
      >
        {{ t('chart.evolution.teams') }}
      </UButton>
      <span class="mx-1 h-4 w-px bg-border" />
      <UButton
        size="xs"
        :color="granularity === 'week' ? 'primary' : 'neutral'"
        :variant="granularity === 'week' ? 'soft' : 'outline'"
        :aria-pressed="granularity === 'week'"
        @click="granularity = 'week'"
      >
        {{ t('chart.week') }}
      </UButton>
      <UButton
        size="xs"
        :color="granularity === 'month' ? 'primary' : 'neutral'"
        :variant="granularity === 'month' ? 'soft' : 'outline'"
        :aria-pressed="granularity === 'month'"
        @click="granularity = 'month'"
      >
        {{ t('chart.month') }}
      </UButton>
      <span class="mx-1 h-4 w-px bg-border" />
      <UButton
        v-for="n in [3, 5, 10]"
        :key="n"
        size="xs"
        :color="topN === n ? 'primary' : 'neutral'"
        :variant="topN === n ? 'soft' : 'outline'"
        :aria-pressed="topN === n"
        @click="topN = n"
      >
        {{ t('chart.evolution.topN', { n }) }}
      </UButton>
      <span v-if="evolution.totalEntities" class="ml-auto text-xs text-dimmed">
        {{ t('chart.evolution.shown', { shown: evolution.series.length, total: evolution.totalEntities }) }}
      </span>
    </div>

    <ChartPanel
      :title="title"
      icon="i-lucide-trending-up"
      :option="option"
      tall
      :empty="entity === 'team' ? !hasTeams : !evolution.series.length"
      :empty-text="entity === 'team' && !hasTeams ? t('chart.evolution.noTeams') : t('chart.evolution.empty')"
    />
    <div v-if="entity === 'team' && !hasTeams" class="mt-2">
      <UButton to="/teams" size="xs" icon="i-lucide-users" variant="soft">
        {{ t('chart.evolution.configureTeams') }}
      </UButton>
    </div>
  </div>
</template>
