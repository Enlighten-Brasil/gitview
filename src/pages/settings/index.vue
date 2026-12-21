<script setup lang="ts">
/**
 * Configurações — Geral (issue #328): settings globais via API REST do kit
 * (`GET/PATCH /api/settings` → `data/settings.json`), manutenção dos dados
 * locais e resumo da conta. Refs e excludePaths agora são POR REPO (no CRUD
 * `/repos`); o card global "Refs dos repositórios" saiu.
 */
import type { SettingsResponse } from '@/settings-api'
import { useToast } from '@nuxt/ui/composables'
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { collectError, collecting, collectLog, collectSucceeded, startCollect } from '@/collect'
import AsyncState from '@/components/ui/AsyncState.vue'
import Panel from '@/components/ui/Panel.vue'
import { useConfirm } from '@/composables/useConfirm'
import { stats } from '@/data'
import { getCachedStatus, resetBoot, serverMode } from '@/router/guards'
import { getSettings, patchSettings } from '@/settings-api'
import { cleanLocalData } from '@/setup'

const { t } = useI18n({ useScope: 'global' })
const router = useRouter()
const toast = useToast()
const confirm = useConfirm()

const loading = ref(true)
const error = ref<string | null>(null)
const data = ref<SettingsResponse | null>(null)

// form (strings para os inputs; convertidos no save)
const timezone = ref('')
const graphWindow = ref('')
const branchStaleDays = ref('')
const excludePaths = ref('')
const botBranches = ref('')
const bots = ref('')
const githubBots = ref('')
const githubOrg = ref('')
const githubClientId = ref('')
const saving = ref(false)
const saveError = ref<string | null>(null)

function fillForm(s: SettingsResponse | null): void {
  if (!s)
    return
  timezone.value = s.settings.timezone ?? ''
  graphWindow.value = String(s.settings.graphWindow ?? '')
  branchStaleDays.value = String(s.settings.branchStaleDays ?? '')
  excludePaths.value = (s.settings.excludePaths ?? []).join(', ')
  botBranches.value = (s.settings.botBranches ?? []).join(', ')
  bots.value = (s.settings.bots ?? []).join(', ')
  githubBots.value = (s.settings.githubBots ?? []).join(', ')
  githubOrg.value = s.settings.githubOrg ?? ''
  githubClientId.value = s.settings.githubClientId ?? ''
}

async function load(): Promise<void> {
  if (!serverMode) {
    loading.value = false
    return
  }
  loading.value = true
  error.value = null
  try {
    data.value = await getSettings()
    fillForm(data.value)
  }
  catch (err) {
    error.value = (err as Error).message
  }
  finally {
    loading.value = false
  }
}

onMounted(load)

const splitCsv = (s: string): string[] => s.split(',').map(x => x.trim()).filter(Boolean)
const emptyToNull = (s: string): string | null => (s.trim() ? s.trim() : null)

async function save(): Promise<void> {
  if (!serverMode)
    return
  saving.value = true
  saveError.value = null
  try {
    const res = await patchSettings({
      timezone: emptyToNull(timezone.value),
      graphWindow: graphWindow.value.trim() ? Number(graphWindow.value) : null,
      branchStaleDays: branchStaleDays.value.trim() ? Number(branchStaleDays.value) : null,
      excludePaths: splitCsv(excludePaths.value),
      botBranches: splitCsv(botBranches.value),
      bots: splitCsv(bots.value),
      githubBots: splitCsv(githubBots.value),
      githubOrg: emptyToNull(githubOrg.value),
      githubClientId: emptyToNull(githubClientId.value),
    })
    data.value = data.value ? { ...data.value, settings: res.settings, stored: res.stored } : data.value
    fillForm(data.value)
    toast.add({ title: 'Settings salvos', description: 'gravados em data/settings.json — valem na próxima coleta.', color: 'success' })
  }
  catch (err) {
    saveError.value = (err as Error).message
    toast.add({ title: 'Falha ao salvar os settings', description: saveError.value, color: 'error' })
  }
  finally {
    saving.value = false
  }
}

// ---------------------------------------------------------------------------
// manutenção: recoletar tudo / limpar+recoletar / apagar dados
// ---------------------------------------------------------------------------
const maintenanceRan = ref(false)

function recollectAll(): void {
  maintenanceRan.value = true
  startCollect(true)
}

async function wipeAndRecollect(): Promise<void> {
  const ok = await confirm({
    title: 'Limpar e recoletar?',
    description: 'O banco e os JSONs são apagados e recriados na sequência (coleta completa). Os clones não são tocados.',
    confirmLabel: 'limpar e recoletar',
  })
  if (!ok)
    return
  maintenanceRan.value = true
  startCollect(false, true)
}

// "apagar dados" NÃO apaga o registro de repos nem os clones por padrão
const deleteRepos = ref(false)
const deleting = ref(false)
const deleteError = ref<string | null>(null)

async function deleteAllData(): Promise<void> {
  const ok = await confirm({
    title: 'Apagar os dados locais?',
    description: deleteRepos.value
      ? 'Banco, JSONs e os clones em data/repos serão apagados — volta ao setup, sem recoletar.'
      : 'Banco e JSONs são apagados (os clones e o registro de repos ficam) — volta ao setup, sem recoletar.',
    confirmLabel: 'apagar dados',
  })
  if (!ok)
    return
  deleting.value = true
  deleteError.value = null
  try {
    await cleanLocalData(deleteRepos.value)
    toast.add({ title: 'Dados apagados', description: 'de volta ao setup.', color: 'neutral' })
    stats.value = null
    resetBoot()
    await router.replace('/setup')
  }
  catch (err) {
    deleteError.value = (err as Error).message
    toast.add({ title: 'Falha ao apagar os dados', description: deleteError.value, color: 'error' })
    deleting.value = false
  }
}

// resumo da conta
const status = ref<Awaited<ReturnType<typeof getCachedStatus>>>(null)
onMounted(async () => {
  status.value = await getCachedStatus()
})
</script>

<template>
  <div class="flex flex-col gap-6">
    <Panel :title="t('ui.settings.title')" icon="i-lucide-sliders-horizontal">
      <AsyncState :loading="loading" :error="error" :empty="!serverMode && !data" @retry="load">
        <template #empty>
          <p class="text-sm text-muted">
            Settings só existem no dev server.
          </p>
        </template>

        <div class="flex flex-col gap-4">
          <UAlert
            v-if="data?.legacyEnvKeys.length"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="t('ui.settings.legacyTitle')"
            :description="`${t('ui.settings.legacyDescription')} ${data.legacyEnvKeys.join(', ')}`"
          />

          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="timezone (IANA)">
              <UInput v-model="timezone" placeholder="America/Sao_Paulo" class="w-full" />
            </UFormField>
            <UFormField label="graphWindow (commits)">
              <UInput v-model="graphWindow" type="number" min="1" placeholder="1000" class="w-full" />
            </UFormField>
            <UFormField label="branchStaleDays">
              <UInput v-model="branchStaleDays" type="number" min="0" placeholder="30" class="w-full" />
            </UFormField>
            <UFormField label="githubOrg (default do picker e da importação de times)">
              <UInput v-model="githubOrg" placeholder="minha-org" class="w-full" />
            </UFormField>
            <UFormField label="githubClientId (habilita o device flow)">
              <UInput v-model="githubClientId" placeholder="Iv… / Ov…" class="w-full" />
            </UFormField>
            <UFormField label="excludePaths (globs extras, CSV)">
              <UInput v-model="excludePaths" placeholder="docs/api/**, themes/**/vendor/**" class="w-full" />
            </UFormField>
            <UFormField label="botBranches (CSV)">
              <UInput v-model="botBranches" placeholder="bot/foo" class="w-full" />
            </UFormField>
            <UFormField label="bots (nomes no git, CSV)">
              <UInput v-model="bots" placeholder="dependabot[bot]" class="w-full" />
            </UFormField>
            <UFormField label="githubBots (logins, CSV)">
              <UInput v-model="githubBots" placeholder="dependabot" class="w-full" />
            </UFormField>
          </div>

          <p class="text-xs text-dimmed">
            {{ t('ui.settings.defaultsNote') }}
          </p>

          <p v-if="saveError" class="text-xs text-error">
            {{ saveError }}
          </p>

          <div class="flex justify-end">
            <UButton
              :label="t('ui.settings.save')"
              icon="i-lucide-save"
              :loading="saving"
              :disabled="loading"
              @click="save"
            />
          </div>
        </div>
      </AsyncState>
    </Panel>

    <Panel :title="t('ui.settings.maintenanceTitle')" icon="i-lucide-database">
      <div class="flex flex-col gap-4">
        <p class="text-sm text-dimmed">
          O banco e os JSONs do dashboard são 100% regeneráveis a partir dos repositórios.
          Recoletar só gera dados novos; <strong>limpar e recoletar</strong> apaga e gera de novo na sequência;
          <strong>apagar dados</strong> remove tudo e volta ao setup (os clones em <code>data/repos</code> ficam, a menos que você marque a opção).
        </p>

        <pre
          v-if="collecting && collectLog.length"
          class="max-h-40 overflow-auto rounded bg-accented p-2 font-mono text-xs leading-relaxed whitespace-pre-wrap"
        >{{ collectLog.slice(-8).join('\n') }}</pre>

        <UAlert
          v-if="maintenanceRan && collectSucceeded && !collecting"
          color="success"
          variant="subtle"
          icon="i-lucide-circle-check"
          title="dados regenerados com sucesso"
        />
        <UAlert
          v-if="maintenanceRan && collectError"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-x"
          :title="collectError"
        />
        <UAlert
          v-if="deleteError"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-x"
          :title="deleteError"
        />

        <div class="flex items-center justify-between flex-wrap gap-2">
          <UButton
            label="recoletar tudo"
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="outline"
            :disabled="collecting || deleting"
            @click="recollectAll"
          />
          <div class="flex items-center gap-3">
            <USwitch v-model="deleteRepos" size="sm" label="apagar também os clones (data/repos)" />
            <UButton
              label="apagar dados"
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-lucide-eraser"
              :disabled="collecting || deleting"
              :loading="deleting"
              @click="deleteAllData"
            />
            <UButton
              label="limpar e recoletar"
              color="error"
              variant="soft"
              icon="i-lucide-trash-2"
              :disabled="collecting || deleting"
              @click="wipeAndRecollect"
            />
          </div>
        </div>
      </div>
    </Panel>

    <Panel :title="t('ui.settings.accountTitle')" icon="i-lucide-github">
      <div class="flex items-center gap-2">
        <template v-if="status?.auth">
          <span class="text-sm">
            Conectado como <span class="font-medium">@{{ status.auth.login }}</span>
            <span class="text-dimmed">via {{ status.auth.via }}</span>
          </span>
          <UButton
            label="gerenciar conta"
            size="xs"
            color="neutral"
            variant="link"
            class="ml-auto"
            to="/settings/account"
          />
        </template>
        <template v-else>
          <span class="text-sm text-dimmed">GitHub não conectado — necessário pra gerenciar e coletar.</span>
          <UButton
            label="conectar"
            size="sm"
            class="ml-auto"
            to="/settings/account"
          />
        </template>
      </div>
    </Panel>
  </div>
</template>
