<script setup lang="ts">
/**
 * Shell do dashboard (rail + painel + navbar) — o guard global garante que
 * nenhuma rota filha monta sem dados carregados (stats.json), e o setup
 * (wizard/settings) renderiza fora daqui.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { collectError, collecting, collectLog, collectStep, collectSucceeded, startCollect } from '@/collect'
import AppNav from '@/components/AppNav.vue'
import CandidatesBanner from '@/components/CandidatesBanner.vue'
import JobsPanel from '@/components/JobsPanel.vue'
import LangSelect from '@/components/LangSelect.vue'
import WeeklySummary from '@/components/WeeklySummary.vue'
import { useCollectToasts } from '@/composables/useCollectToasts'
import { rangeLabel, stats } from '@/data'
import { fmtDateTime } from '@/format'
import { loadGithub } from '@/github'
import { startJobs } from '@/jobs'
import { loadReleases } from '@/releases'
import { serverMode } from '@/router/guards'
import { DETAIL_ROUTES } from '@/router/meta'
import { initUrlState } from '@/urlState'

definePage({
  meta: {
    requiresData: true,
  },
})

const route = useRoute()
const { t, locale } = useI18n({ useScope: 'global' })

// feedback de conclusão/erro de qualquer coleta disparada pela UI (navbar,
// manutenção, salvar + recoletar) — o popover/log mostra o progresso
useCollectToasts()

// github/releases são "nice to have" (algumas páginas não usam) — disparam no
// boot mas não bloqueiam navegação; cada seção trata o estado vazio próprio.
onMounted(loadGithub)
// fila de jobs da v2 (issue #325): SSE do progresso — só em dev (no build
// estático o /api/jobs não existe; o shell nem monta o botão de coleta)
onMounted(() => {
  if (serverMode)
    startJobs()
})
onMounted(loadReleases)

// filtros sincronizados com a URL (escopo por route.meta.filters)
initUrlState()

// navbar: título por rota — param nas páginas de detalhe, meta.title nas demais
// (chave i18n: traduzida aqui via t()), e no dashboard em geral o período
// atual (DETAIL_ROUTES tipado em router/meta)
const navTitle = computed(() => {
  if (route.name != null && DETAIL_ROUTES.has(route.name))
    return String(route.params.name ?? '')
  if (route.meta.title)
    return t(route.meta.title)
  return rangeLabel.value
})

// coleta pela UI: só em dev (a fila de jobs /api/jobs é middleware do Vite)
const isDev = import.meta.env.DEV
const collectOpen = ref(false)
const logEl = ref<HTMLElement | null>(null)

function onCollectClick(full = false) {
  collectOpen.value = true
  startCollect(full)
}

// autoscroll do log de progresso
watch(() => collectLog.value.length, async () => {
  await nextTick()
  logEl.value?.scrollTo({ top: logEl.value.scrollHeight })
})

// frescor dos dados no navbar — uso manual antes de reuniões, destacar dados velhos
const dataAge = computed(() => {
  if (!stats.value)
    return null
  const hours = (Date.now() - new Date(stats.value.generatedAt).getTime()) / 3_600_000
  const label = hours < 1
    ? t('navbar.ageNow')
    : hours < 24
      ? t('navbar.ageHours', { n: Math.floor(hours) })
      : t('navbar.ageDays', { n: Math.floor(hours / 24) })
  return { label, stale: hours >= 24, generatedAt: stats.value.generatedAt }
})
</script>

<template>
  <!-- #264: chave por locale — trocar idioma remonta o shell, e os computeds
       que formatam (fmtCompact etc., sem dep reativa de locale) e o aria-label
       DOM-derivado do USwitch re-avaliam na hora, sem esperar reload -->
  <div :key="locale" class="flex h-screen overflow-clip">
    <AppNav />

    <!-- body sem padding: cada view controla seu próprio padding/container
         (dashboard: faixa de abas full-bleed colada no navbar) -->
    <UDashboardPanel :ui="{ body: 'p-0 sm:p-0 gap-0 sm:gap-0' }" class="flex-1 min-w-0">
      <template #header>
        <UDashboardNavbar :title="navTitle">
          <template #right>
            <UTooltip v-if="dataAge" :text="t('navbar.generatedAt', { date: fmtDateTime(dataAge.generatedAt) })">
              <span
                class="hidden sm:inline-flex items-center gap-1 text-xs"
                :class="dataAge.stale ? 'text-warning' : 'text-dimmed'"
              >
                <UIcon :name="dataAge.stale ? 'i-lucide-triangle-alert' : 'i-lucide-clock'" class="size-3.5" />
                {{ dataAge.label }}
              </span>
            </UTooltip>
            <WeeklySummary v-if="stats" />
            <UPopover v-if="isDev" v-model:open="collectOpen" :ui="{ content: 'w-96' }">
              <UTooltip :text="t('navbar.refreshTooltip')">
                <UButton
                  icon="i-lucide-refresh-cw"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  :loading="collecting"
                  :aria-label="t('navbar.refresh')"
                  @click="onCollectClick()"
                />
              </UTooltip>
              <template #content>
                <div class="p-3 flex flex-col gap-2">
                  <div class="flex items-center gap-2 text-sm font-medium">
                    <UIcon
                      :name="collectError ? 'i-lucide-circle-x' : collecting ? 'i-lucide-loader-circle' : collectSucceeded ? 'i-lucide-circle-check' : 'i-lucide-refresh-cw'"
                      :class="[collecting && 'animate-spin', collectError ? 'text-error' : collectSucceeded && !collecting ? 'text-success' : 'text-primary']"
                    />
                    <span v-if="collectError">{{ t('navbar.collectError') }}</span>
                    <span v-else-if="collecting">{{ t('navbar.collecting', { step: collectStep ?? '' }) }}</span>
                    <span v-else-if="collectSucceeded">{{ t('navbar.collectDone') }}</span>
                    <span v-else>{{ t('navbar.refresh') }}</span>
                  </div>
                  <JobsPanel />
                  <pre
                    v-if="collectLog.length"
                    ref="logEl"
                    class="max-h-64 overflow-auto rounded bg-accented p-2 font-mono text-xs leading-relaxed whitespace-pre-wrap"
                  >{{ collectLog.join('\n') }}</pre>
                  <p v-if="collectError" class="text-xs text-error">
                    {{ collectError }}
                  </p>
                  <div v-if="!collecting" class="flex justify-end">
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="link"
                      :label="t('navbar.collectFull')"
                      @click="onCollectClick(true)"
                    />
                  </div>
                </div>
              </template>
            </UPopover>
            <!-- #264: seletor de idioma no fim do navbar (ponto mínimo) -->
            <LangSelect />
          </template>
        </UDashboardNavbar>
      </template>

      <template #body>
        <CandidatesBanner v-if="route.meta.filters === 'full'" />
        <!-- landmark main: o conteúdo da rota (banner fica fora) -->
        <main>
          <RouterView />
        </main>
      </template>
    </UDashboardPanel>
  </div>
</template>
