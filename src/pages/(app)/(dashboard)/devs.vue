<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import ActivityHeatmap from '@/components/ActivityHeatmap.vue'
import AuthorMonthHeatmap from '@/components/AuthorMonthHeatmap.vue'
import DevTable from '@/components/DevTable.vue'
import EvolutionChart from '@/components/EvolutionChart.vue'
import PaceAlert from '@/components/PaceAlert.vue'
import PeriodHighlight from '@/components/PeriodHighlight.vue'
import WeeklyChampions from '@/components/WeeklyChampions.vue'

const { t } = useI18n({ useScope: 'global' })
</script>

<template>
  <div class="flex flex-col gap-4">
    <PeriodHighlight />
    <!-- resposta principal primeiro: evolução de cada dev/time no período -->
    <EvolutionChart />
    <DevTable />

    <!-- blocos secundários ficam acessíveis, mas não disputam a leitura -->
    <UCollapsible>
      <template #default="{ open }">
        <UButton color="neutral" variant="ghost" class="w-full justify-between px-2">
          <span class="flex items-center gap-2 text-sm font-semibold">
            <UIcon name="i-lucide-trophy" class="size-4 text-warning" />
            {{ t('chart.devs.highlights') }}
          </span>
          <UIcon :name="open ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="size-4" />
        </UButton>
      </template>
      <template #content>
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
          <WeeklyChampions />
          <PaceAlert />
        </div>
      </template>
    </UCollapsible>

    <UCollapsible>
      <template #default="{ open }">
        <UButton color="neutral" variant="ghost" class="w-full justify-between px-2">
          <span class="flex items-center gap-2 text-sm font-semibold">
            <UIcon name="i-lucide-calendar-days" class="size-4 text-primary" />
            {{ t('chart.devs.activityMaps') }}
          </span>
          <UIcon :name="open ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="size-4" />
        </UButton>
      </template>
      <template #content>
        <div class="flex flex-col gap-4 pt-2">
          <AuthorMonthHeatmap />
          <ActivityHeatmap />
        </div>
      </template>
    </UCollapsible>
  </div>
</template>
