<script setup lang="ts">
/**
 * Repositórios (issue #326) — CRUD dos repos registrados sobre a API local:
 * adicionar um a um (busca na org via `/api/github/repos`), acompanhar a
 * coleta por linha (fila de jobs #325), editar refs, remover com confirmação
 * (opcionalmente purgando o clone). A seção "Análise" recolhida guarda os
 * painéis cross-repo até a reformulação do menu Repos.
 *
 * O layout usa SÓ os primitivos do kit (`@/components/ui`): PageShell >
 * PageHeader > Panel > AsyncState.
 */
import type { GithubRepoEntry, RepoRecord } from '@/repos-api'
import { useToast } from '@nuxt/ui/composables'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import CommitTypes from '@/components/CommitTypes.vue'
import LinesFlow from '@/components/LinesFlow.vue'
import RepoMonthHeatmap from '@/components/RepoMonthHeatmap.vue'
import RepoReleasesGrid from '@/components/RepoReleasesGrid.vue'
import RepoShare from '@/components/RepoShare.vue'
import RepoTable from '@/components/RepoTable.vue'
import AsyncState from '@/components/ui/AsyncState.vue'
import EmptyState from '@/components/ui/EmptyState.vue'
import JobProgress from '@/components/ui/JobProgress.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import PageShell from '@/components/ui/PageShell.vue'
import Panel from '@/components/ui/Panel.vue'
import StatusPill from '@/components/ui/StatusPill.vue'
import { useConfirm } from '@/composables/useConfirm'
import { stats } from '@/data'
import { activeJobFor, collectRepo, lastJobFor } from '@/jobs'
import { addRepo, deleteRepo, listOrgRepos, listOrgs, listRepos, patchRepo } from '@/repos-api'
import { addMatches as filterMatches, orgValue, refsSummary } from '@/repos-helpers'
import { serverMode } from '@/router/guards'

definePage({
  meta: {
    section: 'repos',
    filters: 'full',
  },
})

const { t } = useI18n({ useScope: 'global' })
const toast = useToast()
const confirm = useConfirm()
const router = useRouter()

// dev = a API local existe (CRUD); no build estático a página é só leitura
const isDev = serverMode

const repos = ref<RepoRecord[]>([])
const loading = ref(false)
const error = ref<string | null>(null)

async function loadRepos(): Promise<void> {
  if (!isDev) {
    // build estático: sem API — cai no comportamento da v1 (análise)
    loading.value = false
    return
  }
  loading.value = true
  error.value = null
  try {
    const { repos: list } = await listRepos()
    repos.value = list
  }
  catch (err) {
    error.value = (err as Error).message
  }
  finally {
    loading.value = false
  }
}

onMounted(loadRepos)

/** linha da tabela: repo + job ativo/último (store SSE de #325) */
const rows = computed(() => repos.value.map(r => ({
  repo: r,
  active: activeJobFor(r.id),
  last: lastJobFor(r.id),
})))

// ---------------------------------------------------------------------------
// adicionar repositório (um a um; busca na org)
// ---------------------------------------------------------------------------
const addOpen = ref(false)
const addOrgs = ref<{ login: string, personal?: boolean }[]>([])
const addOrg = ref('')
const addOptions = ref<GithubRepoEntry[]>([])
const addBusy = ref(false)
const addError = ref<string | null>(null)
const addQuery = ref('')

/** repos da org filtrados pela busca e escondendo os já registrados */
const addMatches = computed(() => filterMatches(addOptions.value, repos.value.map(r => r.id), addQuery.value))

async function openAdd(): Promise<void> {
  addOpen.value = true
  addError.value = null
  addQuery.value = ''
  addBusy.value = true
  try {
    addOrgs.value = await listOrgs()
    if (!addOrg.value && addOrgs.value.length)
      addOrg.value = orgValue(addOrgs.value[0])
    if (addOrg.value)
      addOptions.value = await listOrgRepos(addOrg.value)
  }
  catch (err) {
    addError.value = (err as Error).message
  }
  finally {
    addBusy.value = false
  }
}

async function onOrgChange(): Promise<void> {
  addBusy.value = true
  addError.value = null
  try {
    addOptions.value = await listOrgRepos(addOrg.value)
  }
  catch (err) {
    addError.value = (err as Error).message
  }
  finally {
    addBusy.value = false
  }
}

async function onAdd(entry: GithubRepoEntry): Promise<void> {
  addBusy.value = true
  addError.value = null
  try {
    await addRepo(`${addOrg.value}/${entry.name}`)
    toast.add({ title: t('ui.repos.added'), description: entry.name, color: 'success' })
    await loadRepos()
  }
  catch (err) {
    addError.value = (err as Error).message
  }
  finally {
    addBusy.value = false
  }
}

// ---------------------------------------------------------------------------
// ações da linha
// ---------------------------------------------------------------------------
async function onCollect(repo: RepoRecord, full = false): Promise<void> {
  try {
    await collectRepo(repo.id, { full })
  }
  catch (err) {
    toast.add({ title: t('navbar.collectError'), description: (err as Error).message, color: 'error' })
  }
}

async function onRemove(repo: RepoRecord): Promise<void> {
  const ok = await confirm({
    title: t('ui.repos.remove.title'),
    description: t('ui.repos.remove.description'),
    confirmLabel: t('ui.repos.remove.confirm'),
  })
  if (!ok)
    return
  // segundo passo: para repo gerenciado, oferece purgar o clone e os commits
  let purge = false
  if (repo.source === 'managed') {
    purge = await confirm({
      title: t('ui.repos.remove.purge'),
      description: `${repo.id} — ${t('ui.repos.remove.description')}`,
      confirmLabel: t('ui.repos.remove.confirm'),
      color: 'neutral',
    })
  }
  try {
    await deleteRepo(repo.id, { purge })
    toast.add({ title: t('ui.repos.remove.done'), description: repo.id, color: 'success' })
    await loadRepos()
  }
  catch (err) {
    toast.add({ title: t('navbar.collectError'), description: (err as Error).message, color: 'error' })
  }
}

// refs por repo
const refsOpen = ref(false)
const refsRepo = ref<RepoRecord | null>(null)
const refsProd = ref('')
const refsInt = ref('')
const refsBusy = ref(false)
const refsError = ref<string | null>(null)

function openRefs(repo: RepoRecord): void {
  refsRepo.value = repo
  refsProd.value = repo.refs.production ?? ''
  refsInt.value = (repo.refs.integration ?? []).join(', ')
  refsError.value = null
  refsOpen.value = true
}

async function saveRefs(): Promise<void> {
  if (!refsRepo.value)
    return
  refsBusy.value = true
  refsError.value = null
  try {
    await patchRepo(refsRepo.value.id, {
      refs: {
        ...(refsProd.value.trim() ? { production: refsProd.value.trim() } : {}),
        ...(refsInt.value.trim() ? { integration: refsInt.value.split(',').map(s => s.trim()).filter(Boolean) } : {}),
      },
    })
    toast.add({ title: t('ui.repos.refs.saved'), description: refsRepo.value.id, color: 'success' })
    refsOpen.value = false
    await loadRepos()
  }
  catch (err) {
    refsError.value = (err as Error).message
  }
  finally {
    refsBusy.value = false
  }
}

function refsLabel(repo: RepoRecord): string {
  return refsSummary(repo.refs)
}

function openRepo(repo: RepoRecord): void {
  router.push({ name: '/repos/[name]', params: { name: repo.id } })
}

// análise recolhida (painéis cross-repo — reformulação do menu vem depois)
const analysisOpen = ref(false)
</script>

<template>
  <PageShell>
    <PageHeader :title="t('ui.repos.title')" :description="t('ui.repos.description')">
      <template #actions>
        <UButton
          v-if="isDev"
          icon="i-lucide-plus"
          :label="t('ui.repos.add')"
          size="sm"
          @click="openAdd"
        />
      </template>
    </PageHeader>

    <Panel v-if="isDev" :title="t('ui.repos.title')" icon="i-lucide-folder-git-2" :count="rows.length" flush>
      <AsyncState
        :loading="loading && !rows.length"
        :error="error"
        :empty="!loading && !rows.length"
        @retry="loadRepos"
      >
        <template #empty>
          <EmptyState
            icon="i-lucide-folder-git-2"
            :title="t('ui.repos.empty.title')"
            :description="t('ui.repos.empty.description')"
            :action-label="t('ui.repos.add')"
            action-icon="i-lucide-plus"
            @action="openAdd"
          />
        </template>

        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>{{ t('ui.repos.col.repo') }}</th>
                <th>{{ t('ui.repos.col.status') }}</th>
                <th>{{ t('ui.repos.col.job') }}</th>
                <th>{{ t('ui.repos.col.refs') }}</th>
                <th class="text-right">
                  {{ t('ui.repos.col.actions') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.repo.id">
                <td>
                  <button class="text-left hover:underline" @click="openRepo(row.repo)">
                    <span class="font-medium">{{ row.repo.id }}</span>
                    <span class="block text-xs text-dimmed">{{ row.repo.fullName }}</span>
                  </button>
                </td>
                <td>
                  <StatusPill
                    :tone="row.active?.status === 'error' || row.last?.status === 'error' ? 'error' : row.active ? 'info' : 'neutral'"
                    :icon="row.active?.status === 'running' ? 'i-lucide-loader-circle' : row.active ? 'i-lucide-clock' : 'i-lucide-circle-check'"
                    :spin="row.active?.status === 'running'"
                    :label="row.repo.source === 'managed' ? t('ui.repos.source.managed') : t('ui.repos.source.external')"
                  />
                </td>
                <td class="min-w-56">
                  <JobProgress :job="row.active ?? row.last" show-log />
                </td>
                <td class="text-xs text-muted whitespace-nowrap">
                  {{ refsLabel(row.repo) }}
                </td>
                <td>
                  <div class="flex items-center justify-end gap-1">
                    <UButton
                      icon="i-lucide-refresh-cw"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      :loading="row.active?.status === 'running'"
                      :aria-label="t('ui.repos.actions.collect')"
                      @click="onCollect(row.repo)"
                    />
                    <UButton
                      icon="i-lucide-git-branch"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      :aria-label="t('ui.repos.actions.editRefs')"
                      @click="openRefs(row.repo)"
                    />
                    <UButton
                      icon="i-lucide-trash-2"
                      size="xs"
                      color="error"
                      variant="ghost"
                      :aria-label="t('ui.repos.actions.remove')"
                      @click="onRemove(row.repo)"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </AsyncState>
    </Panel>

    <!-- seção Análise: painéis cross-repo recolhidos até a reformulação do menu.
         Sem dados coletados (primeiro acesso em dev) não há o que analisar: a
         página é só o CRUD. -->
    <Panel v-if="stats" :title="t('ui.repos.analysis')" icon="i-lucide-chart-column">
      <template #actions>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          :icon="analysisOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
          :aria-label="t('ui.repos.analysis')"
          @click="analysisOpen = !analysisOpen"
        />
      </template>
      <p v-if="!analysisOpen" class="text-xs text-muted">
        {{ t('ui.repos.analysis.hint') }}
      </p>
      <div v-else class="flex flex-col gap-4">
        <section id="tabela" class="scroll-mt-16">
          <RepoTable />
        </section>
        <section id="linhas" class="scroll-mt-16">
          <LinesFlow />
        </section>
        <section id="distribuicao" class="scroll-mt-16">
          <RepoShare />
        </section>
        <section id="por-mes" class="scroll-mt-16">
          <RepoMonthHeatmap />
        </section>
        <section id="tipos" class="scroll-mt-16">
          <CommitTypes />
        </section>
      </div>
    </Panel>

    <!-- releases seguem visíveis (âncora #releases usada pelas rotas/links) -->
    <section v-if="stats" id="releases" class="scroll-mt-16">
      <RepoReleasesGrid />
    </section>

    <!-- modal: adicionar repositório -->
    <UModal v-model:open="addOpen" :title="t('ui.repos.addTitle')" :description="t('ui.repos.addDescription')">
      <template #body>
        <div class="flex flex-col gap-3">
          <div class="flex flex-col gap-1">
            <label class="text-xs text-muted" for="repo-add-org">{{ t('ui.repos.addOrg') }}</label>
            <USelect
              id="repo-add-org"
              v-model="addOrg"
              :items="addOrgs.map(o => ({ label: o.personal ? `${o.login} (pessoal)` : o.login, value: orgValue(o) }))"
              size="sm"
              class="w-full"
              @update:model-value="onOrgChange"
            />
          </div>
          <UInput
            v-model="addQuery"
            icon="i-lucide-search"
            :placeholder="t('ui.repos.addSearch')"
            size="sm"
            class="w-full"
          />
          <p v-if="addError" class="text-xs text-error">
            {{ addError }}
          </p>
          <div class="max-h-72 overflow-auto rounded border border-default">
            <p v-if="addBusy" class="p-3 text-sm text-muted">
              {{ t('ui.async.loading') }}
            </p>
            <p v-else-if="!addMatches.length" class="p-3 text-sm text-muted">
              {{ addOptions.length && !addQuery ? t('ui.repos.addAll') : t('ui.repos.addEmpty') }}
            </p>
            <ul v-else class="divide-y divide-default">
              <li v-for="entry in addMatches" :key="entry.name" class="flex items-center gap-2 px-3 py-2">
                <span class="text-sm truncate">{{ entry.name }}</span>
                <UBadge v-if="entry.private" color="neutral" variant="subtle" size="sm">
                  private
                </UBadge>
                <UBadge v-if="entry.archived" color="warning" variant="subtle" size="sm">
                  archived
                </UBadge>
                <UButton
                  class="ml-auto"
                  size="xs"
                  :label="t('ui.repos.addAction')"
                  :disabled="addBusy"
                  @click="onAdd(entry)"
                />
              </li>
            </ul>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end">
          <UButton label="fechar" color="neutral" variant="ghost" size="sm" @click="addOpen = false" />
        </div>
      </template>
    </UModal>

    <!-- modal: refs do repo -->
    <UModal v-model:open="refsOpen" :title="refsRepo ? t('ui.repos.refs.title', { repo: refsRepo.id }) : ''">
      <template #body>
        <div class="flex flex-col gap-3">
          <div class="flex flex-col gap-1">
            <label class="text-xs text-muted" for="repo-refs-prod">{{ t('ui.repos.refs.production') }}</label>
            <UInput id="repo-refs-prod" v-model="refsProd" size="sm" placeholder="main" />
          </div>
          <div class="flex flex-col gap-1">
            <label class="text-xs text-muted" for="repo-refs-int">{{ t('ui.repos.refs.integration') }}</label>
            <UInput id="repo-refs-int" v-model="refsInt" size="sm" placeholder="develop, staging" />
          </div>
          <p v-if="refsError" class="text-xs text-error">
            {{ refsError }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton label="cancelar" color="neutral" variant="ghost" @click="refsOpen = false" />
          <UButton :label="t('ui.repos.refs.save')" :loading="refsBusy" @click="saveRefs" />
        </div>
      </template>
    </UModal>
  </PageShell>
</template>
