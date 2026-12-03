<script setup lang="ts">
/**
 * Comparativo entre duas janelas (issue #301, épica #299) — A (base) × B
 * (comparado) sobre o daily.json, com métricas A/B/Δ nos cards e evolução por
 * dev/repo nas tabelas. Rota `filters: 'full'`: herda repos/autor/bots/escopo
 * da sidebar; o seletor de período fica oculto (as janelas A/B vivem aqui —
 * mesma guarda do /branches no FilterBar). Sem daily.json (coleta anterior à
 * issue #175) a página degrada com aviso, nunca exceção.
 */
import type { CompareWindow } from '@/compare'
import type { DailyRow, PullRequest } from '@/types'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { compareWindows, lastNDaysWindow, pairFromWindow, todayYmd } from '@/compare'
import { compareFlow } from '@/compareFlow'
import CompareCards from '@/components/compare/CompareCards.vue'
import CompareDevBars from '@/components/compare/CompareDevBars.vue'
import CompareFlowCards from '@/components/compare/CompareFlowCards.vue'
import CompareTable from '@/components/compare/CompareTable.vue'
import CompareTimelineChart from '@/components/compare/CompareTimelineChart.vue'
import CompareTypesChart from '@/components/compare/CompareTypesChart.vue'
import CompareWindowBar from '@/components/compare/CompareWindowBar.vue'
import { authorSelected, daily, dailyLoading, dailyNetworkError, dailyServerError, filters, isBot, isCustomRange, loadDaily, repoSelected, scopeMatches, stats } from '@/data'
import { cutoff } from '@/filters-core'
import { ghIsBot, ghName, github } from '@/github'
import { releases } from '@/releases'

definePage({
  meta: {
    section: 'compare',
    filters: 'full',
    title: 'nav.sections.compare',
  },
})

const { t } = useI18n({ useScope: 'global' })

// daily.json é lazy/opcional (issue #175/#176) — loader idempotente (cache)
onMounted(loadDaily)

/**
 * janela A default: o período do dashboard quando resolve para datas concretas
 * (range custom → from/to; preset → cutoff..hoje); "Tudo" cai nos últimos 30
 * dias (comparar "tudo × nada" não tem utilidade). B = janela anterior.
 */
function anchorWindow(): CompareWindow {
  const today = todayYmd()
  if (isCustomRange())
    return { from: filters.dateFrom ?? '1970-01-01', to: filters.dateTo ?? today }
  const cut = cutoff()
  if (cut)
    return dashboardPresetWindow(todayYmd(cut), today)
  return lastNDaysWindow(30, today)
}

const initial = pairFromWindow(anchorWindow())
const a = ref<CompareWindow>(initial.a)
const b = ref<CompareWindow>(initial.b)

// predicado único de seleção (repo/autor/bots/escopo) — o mesmo do dashboard;
// o motor de comparação não conhece filtros (issue #300)
function pred(r: DailyRow): boolean {
  return repoSelected(r.repo) && authorSelected(r.author, isBot(r.author)) && scopeMatches(r)
}

const result = computed(() =>
  daily.value ? compareWindows(daily.value, a.value, b.value, pred) : null,
)

// fluxo (PRs/releases/tipos, issue #302) — predicado próprio de PR (login →
// nome canônico + bot do github.json); mensagens de erro ficam nos loaders
function prPred(pr: PullRequest): boolean {
  return repoSelected(pr.repo) && authorSelected(ghName(pr.author), ghIsBot(pr.author))
}

const flow = computed(() => {
  if (!github.value || !releases.value)
    return null
  const tags = releases.value.repos.flatMap(r => r.tags)
  return compareFlow(github.value.prs, tags, stats.value?.monthlyTypes ?? [], a.value, b.value, prPred, ghIsBot)
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <CompareWindowBar v-model:a="a" v-model:b="b" />
    <!-- loading durante o download; erro de rede/servidor oferece retry;
         "recolete" fica restrito à ausência do arquivo -->
    <UAlert
      v-if="!daily && dailyLoading"
      color="neutral"
      variant="subtle"
      icon="i-lucide-loader-circle"
      :title="t('compare.loading')"
    />
    <div v-else-if="!daily && (dailyNetworkError || dailyServerError)" class="flex flex-col gap-2">
      <UAlert
        color="error"
        variant="subtle"
        icon="i-lucide-wifi-off"
        :title="t('compare.loadErrorTitle')"
        :description="t('compare.loadError')"
      />
      <div>
        <UButton size="xs" color="error" variant="soft" icon="i-lucide-refresh-cw" @click="loadDaily(true)">
          {{ t('compare.retry') }}
        </UButton>
      </div>
    </div>
    <UAlert
      v-else-if="!daily"
      color="warning"
      variant="subtle"
      icon="i-lucide-database-zap"
      :title="t('compare.noDailyTitle')"
      :description="t('compare.noDaily')"
    />
    <template v-else-if="result">
      <section id="resumo">
        <CompareCards :a="result.a" :b="result.b" :deltas="result.deltas" />
      </section>
      <section id="graficos" class="flex flex-col gap-4">
        <CompareTimelineChart :rows="daily" :a="a" :b="b" :pred="pred" />
        <CompareDevBars :rows="result.byAuthor" />
        <CompareTypesChart v-if="flow" :types="flow.types" />
      </section>
      <section id="fluxo">
        <CompareFlowCards v-if="flow" :flow="flow" />
      </section>
      <section id="pessoas">
        <CompareTable
          :rows="result.byAuthor"
          :title="t('compare.table.authors')"
          key-label="compare.table.dev"
        />
      </section>
      <section id="repos">
        <CompareTable
          :rows="result.byRepo"
          :title="t('compare.table.repos')"
          key-label="compare.table.repo"
        />
      </section>
    </template>
  </div>
</template>
