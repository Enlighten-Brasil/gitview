<script setup lang="ts">
/**
 * JobProgress (issue #326) — progresso de UM job da fila (fase atual,
 * contagem de fases, barra e status). Lê o shape `Job` de `@/jobs`; a página
 * decide a fonte (job ativo da linha, último job do repo).
 */
import type { Job } from '@/jobs'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  job: Job | null
  /** mostra o log recolhível do job */
  showLog?: boolean
}>()

const { t } = useI18n({ useScope: 'global' })

const done = computed(() => props.job?.phases.filter(p => p.status === 'done').length ?? 0)
const total = computed(() => props.job?.phases.length ?? 0)
const pct = computed(() => total.value ? Math.round((done.value / total.value) * 100) : 0)
const runningPhase = computed(() => props.job?.phases.find(p => p.status === 'running')?.name ?? null)
const failedPhase = computed(() => props.job?.phases.find(p => p.status === 'error')?.name ?? null)

const tone = computed<'neutral' | 'info' | 'success' | 'warning' | 'error'>(() => {
  switch (props.job?.status) {
    case 'done': return 'success'
    case 'error': return 'error'
    case 'interrupted': return 'warning'
    case 'running': return 'info'
    default: return 'neutral'
  }
})

const label = computed(() => {
  const j = props.job
  if (!j)
    return t('ui.jobs.never')
  if (j.status === 'queued')
    return t('ui.jobs.queued')
  if (j.status === 'done')
    return t('ui.jobs.done')
  if (j.status === 'interrupted')
    return t('ui.jobs.interrupted')
  if (j.status === 'error')
    return t('ui.jobs.errorPhase', { phase: failedPhase.value ?? '' })
  return t('ui.jobs.runningPhase', { phase: runningPhase.value ?? '' })
})

const icon = computed(() => {
  switch (props.job?.status) {
    case 'done': return 'i-lucide-circle-check'
    case 'error': return 'i-lucide-circle-x'
    case 'interrupted': return 'i-lucide-circle-slash'
    case 'running': return 'i-lucide-loader-circle'
    case 'queued': return 'i-lucide-clock'
    default: return undefined
  }
})
</script>

<template>
  <div class="flex flex-col gap-1 min-w-0">
    <div class="flex items-center gap-2 text-xs">
      <StatusPill :tone="tone" :icon="icon" :spin="job?.status === 'running'" :label="label" />
      <span v-if="job && total" class="text-dimmed tabular-nums ml-auto">{{ done }}/{{ total }}</span>
    </div>
    <div v-if="job && job.status === 'running'" class="h-1 rounded bg-elevated overflow-hidden">
      <div class="h-full bg-primary transition-all" :style="{ width: `${pct}%` }" />
    </div>
    <p v-if="job?.error" class="text-xs text-error truncate">
      {{ job.error }}
    </p>
    <details v-if="showLog && job?.log.length" class="text-xs">
      <summary class="cursor-pointer text-dimmed">log</summary>
      <pre class="mt-1 max-h-40 overflow-auto rounded bg-accented p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">{{ job.log.join('\n') }}</pre>
    </details>
  </div>
</template>
