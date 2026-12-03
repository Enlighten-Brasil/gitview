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
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { compareWindows, lastNDaysWindow, pairFromWindow, todayYmd } from '@/compare'
import { compareFlow } from '@/compareFlow'
import { compareQueryForStorage, compareQueryOf } from '@/compareQuery'
import { buildCompareReport } from '@/compareReport'
import CompareCards from '@/components/compare/CompareCards.vue'
import CompareDevBars from '@/components/compare/CompareDevBars.vue'
import CompareFlowCards from '@/components/compare/CompareFlowCards.vue'
import CompareTable from '@/components/compare/CompareTable.vue'
import CompareTimelineChart from '@/components/compare/CompareTimelineChart.vue'
import CompareTypesChart from '@/components/compare/CompareTypesChart.vue'
import CompareWindowBar from '@/components/compare/CompareWindowBar.vue'
import { useMarkdownExport } from '@/composables/useMarkdownExport'
import { usePdfExport } from '@/composables/usePdfExport'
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

const route = useRoute()
const router = useRouter()

// janelas da URL (vocabulário próprio aFrom/aTo/bFrom/bTo, issue #303) ou o
// default do período do dashboard — o par viaja completo ou não viaja
const fromUrl = compareQueryOf(route.query as Record<string, unknown>)
const initial = fromUrl ?? pairFromWindow(anchorWindow())
const a = ref<CompareWindow>(initial.a)
const b = ref<CompareWindow>(initial.b)

// troca de janela → query reproduzível (demais params — filtros — preservados);
// imediato: o link da barra de endereço SEMPRE reflete as janelas atuais
watch([a, b], () => {
  void router.replace({
    query: { ...route.query, ...compareQueryForStorage({ a: a.value, b: b.value }) },
    hash: route.hash,
  })
}, { immediate: true })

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

// ---------------------------------------------------------------------------
// exportação (issue #303) — o MESMO markdown sai no clipboard/.md e no PDF
// nativo (composables compartilhadas com /reports e o resumo semanal)
// ---------------------------------------------------------------------------
const report = computed(() => {
  if (!result.value)
    return null
  return buildCompareReport({
    a: a.value,
    b: b.value,
    result: result.value,
    flow: flow.value,
    labels: {
      title: t('nav.sections.compare'),
      windows: t('compare.report.windows'),
      windowA: t('compare.windowA'),
      windowB: t('compare.windowB'),
      metrics: t('compare.cardsTitle'),
      flow: t('compare.flow.title'),
      authors: t('compare.table.authors'),
      repos: t('compare.table.repos'),
      metric: {
        commits: t('compare.metric.commits'),
        additions: t('compare.metric.linesPlus'),
        deletions: t('compare.metric.linesMinus'),
        activeDays: t('compare.metric.activeDays'),
        commitsPerActiveDay: t('compare.metric.commitsPerDay'),
        authors: t('compare.metric.devs'),
        repos: t('compare.metric.repos'),
        weekendShare: t('compare.metric.weekend'),
        nightShare: t('compare.metric.night'),
      },
      prMerged: t('compare.pr.merged'),
      prOpened: t('compare.pr.opened'),
      prCycle: t('compare.pr.cycle'),
      prReviews: t('compare.pr.reviews'),
      prNoReview: t('compare.pr.noReview'),
      releaseCount: t('compare.release.count'),
      releaseCadence: t('compare.release.cadence'),
      entityDev: t('compare.table.dev'),
      entityRepo: t('compare.table.repo'),
      colMetric: t('compare.report.colMetric'),
      colA: t('compare.table.a'),
      colB: t('compare.table.b'),
      colDelta: t('compare.table.delta'),
      colPct: t('compare.table.pct'),
      newLabel: t('compare.new'),
      caveatPr: t('compare.pr.caveat'),
      caveatTypes: t('compare.types.caveat'),
    },
  })
})

const { copied, hasCopyPath, copy, download } = useMarkdownExport('comparativo')
const { exporting, exportPdf } = usePdfExport()

function fileSlug(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function onCopy() {
  if (report.value)
    copy(report.value.markdown)
}
function onDownload() {
  if (report.value)
    download(report.value.markdown, `${fileSlug(report.value.title)}.md`)
}
function onPdf() {
  if (report.value)
    void exportPdf(report.value.markdown, { title: report.value.title, filename: `${fileSlug(report.value.title)}.pdf` })
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <CompareWindowBar v-model:a="a" v-model:b="b" />
    <div v-if="report" class="flex flex-wrap items-center gap-1.5">
      <UButton size="xs" color="neutral" variant="soft" icon="i-lucide-copy" :disabled="!hasCopyPath" @click="onCopy">
        {{ copied ? t('compare.export.copied') : t('compare.export.copy') }}
      </UButton>
      <UButton size="xs" color="neutral" variant="soft" icon="i-lucide-file-down" @click="onDownload">
        {{ t('compare.export.download') }}
      </UButton>
      <UButton size="xs" color="neutral" variant="soft" icon="i-lucide-file-text" :loading="exporting" @click="onPdf">
        {{ t('compare.export.pdf') }}
      </UButton>
    </div>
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
