<script setup lang="ts">
import type { OrgEntry, RepoEntry, SetupStatus } from '@/setup'
/**
 * Escolha de repositórios da org — usado pelo passo 2 do wizard. O modo
 * `manage` (gerenciar repos nas configurações) morreu na #326: a partir dela
 * o CRUD vive na página `/repos` sobre a API local.
 */
import { computed, onMounted, ref, watch } from 'vue'
import { fetchOrgs, fetchRepos } from '@/setup'

const props = defineProps<{
  status: SetupStatus | null
}>()
const emit = defineEmits<{
  submit: [payload: { org: string, repos: string[] }]
}>()

const orgs = ref<OrgEntry[]>([])
const selectedOrg = ref<string | null>(null)
const orgItems = computed(() => orgs.value.map(o => ({
  label: o.personal ? `${o.login} (pessoal)` : o.login,
  value: o.personal ? '@user' : o.login,
})))

const repos = ref<RepoEntry[]>([])
const loadingRepos = ref(false)
const reposError = ref<string | null>(null)
const checked = ref<string[]>([])
const search = ref('')

const filteredRepos = computed(() => {
  const q = search.value.trim().toLowerCase()
  return q ? repos.value.filter(r => r.name.toLowerCase().includes(q)) : repos.value
})

/** o usuário já mexeu na seleção/org — o refresh de status não pode descartar isso */
const touched = ref(false)
/** token de ordem das listagens de repos — uma resposta atrasada de uma org
 * anterior não pode sobrescrever a lista/seleção da org atual */
let reqId = 0

function precheck(list: RepoEntry[]) {
  const names = list.map(r => r.name)
  // pré-seleciona o padrão do time (ou tudo que não está arquivado)
  const defaults = (props.status?.defaultRepos ?? []).map(n => n.toLowerCase())
  const inDefaults = names.filter(n => defaults.includes(n.toLowerCase()))
  checked.value = inDefaults.length ? inDefaults : list.filter(r => !r.archived).map(r => r.name)
}

async function loadRepos(org: string) {
  const id = ++reqId
  loadingRepos.value = true
  reposError.value = null
  repos.value = []
  try {
    const list = await fetchRepos(org)
    // resposta de uma org anterior chegou atrasada — descarta
    if (id !== reqId)
      return
    repos.value = list
    precheck(list)
  }
  catch (err) {
    if (id === reqId)
      reposError.value = (err as Error).message
  }
  finally {
    if (id === reqId)
      loadingRepos.value = false
  }
}

onMounted(async () => {
  try {
    orgs.value = await fetchOrgs()
    const defaultOrg = props.status?.defaultOrg
    selectedOrg.value = orgItems.value.find(o => o.value === defaultOrg)?.value ?? orgItems.value[0]?.value ?? null
  }
  catch (err) {
    reposError.value = (err as Error).message
  }
})

/** troca de org escolhida pelo usuário — conta como interação */
function selectOrg(value: string | null) {
  touched.value = true
  selectedOrg.value = value
}

watch(selectedOrg, (org) => {
  if (org)
    loadRepos(org)
})

// o status chega antes/depois da lista de repos (mount do filho corre antes do
// await do pai) — corrige a org default e refaz a pré-seleção quando ele chega.
// Se o usuário já interagiu (touched), a seleção manual sobrevive.
watch(() => props.status, (st) => {
  if (!st || touched.value)
    return
  let orgChanged = false
  if (st.defaultOrg && selectedOrg.value !== st.defaultOrg) {
    const match = orgItems.value.find(o => o.value === st.defaultOrg)
    if (match) {
      selectedOrg.value = match.value
      orgChanged = true
    }
  }
  // com a org trocada o loadRepos já refaz a pré-seleção da lista nova
  if (!orgChanged && repos.value.length)
    precheck(repos.value)
})

function toggle(name: string, on: boolean) {
  touched.value = true
  checked.value = on ? [...checked.value, name] : checked.value.filter(n => n !== name)
}

/** seleção rápida: padrão do time (GITVIEW_DEFAULT_REPOS), caindo pra tudo não-arquivado */
function applyTimeDefault() {
  touched.value = true
  const defaults = (props.status?.defaultRepos ?? []).map(n => n.toLowerCase())
  const sel = repos.value.filter(r => defaults.includes(r.name.toLowerCase())).map(r => r.name)
  checked.value = sel.length ? sel : repos.value.filter(r => !r.archived).map(r => r.name)
}

function selectAll() {
  touched.value = true
  checked.value = repos.value.filter(r => !r.archived).map(r => r.name)
}

function clearSelection() {
  touched.value = true
  checked.value = []
}

function submit() {
  const org = selectedOrg.value === '@user'
    ? (props.status?.auth?.login ?? '')
    : (selectedOrg.value ?? '')
  emit('submit', { org, repos: [...checked.value] })
}
</script>

<template>
  <UCard>
    <div class="flex flex-col gap-4">
      <div class="flex items-center gap-2 font-medium">
        <UIcon name="i-lucide-package" class="size-5" />
        Quais repositórios entram no dashboard?
      </div>

      <UFormField label="organização">
        <USelectMenu
          :model-value="selectedOrg"
          :items="orgItems"
          value-key="value"
          placeholder="organização"
          class="w-full"
          @update:model-value="selectOrg"
        />
      </UFormField>

      <UFormField label="buscar repositórios" :ui="{ label: 'sr-only' }">
        <UInput v-model="search" icon="i-lucide-search" placeholder="filtrar repositórios…" />
      </UFormField>

      <UAlert v-if="reposError" color="error" variant="subtle" icon="i-lucide-circle-x" :title="reposError" />
      <div v-if="loadingRepos" class="flex items-center gap-2 text-sm text-dimmed">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
        listando repositórios…
      </div>

      <div v-else class="max-h-72 overflow-auto rounded-lg border border-default">
        <label
          v-for="r in filteredRepos"
          :key="r.name"
          class="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-accented"
          :class="r.archived && 'opacity-50'"
        >
          <UCheckbox
            :model-value="checked.includes(r.name)"
            :disabled="r.archived"
            :aria-label="r.name"
            @update:model-value="toggle(r.name, $event === true)"
          />
          <span class="flex-1">{{ r.name }}</span>
          <UBadge v-if="r.archived" color="neutral" variant="soft" size="sm">
            arquivado
          </UBadge>
        </label>
        <p v-if="!filteredRepos.length" class="px-3 py-2 text-sm text-dimmed">
          nenhum repo encontrado
        </p>
      </div>

      <div class="flex items-center justify-between">
        <div class="flex items-center gap-1 text-xs text-dimmed">
          <span>{{ checked.length }} de {{ repos.length }} selecionados</span>
          <UButton label="padrão do time" size="xs" color="neutral" variant="link" @click="applyTimeDefault" />
          <UButton
            label="todos"
            size="xs"
            color="neutral"
            variant="link"
            @click="selectAll"
          />
          <UButton label="nenhum" size="xs" color="neutral" variant="link" @click="clearSelection" />
        </div>
      </div>

      <div class="flex justify-between">
        <!-- slot p/ o botão "voltar" do chamador (wizard: voltar ao passo 1) -->
        <slot name="back" />
        <UButton
          label="clonar e coletar"
          trailing-icon="i-lucide-arrow-right"
          :disabled="!checked.length"
          @click="submit"
        />
      </div>
    </div>
  </UCard>
</template>
