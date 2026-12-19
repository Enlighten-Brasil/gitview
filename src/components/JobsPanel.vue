<script setup lang="ts">
/**
 * Progresso da fila de jobs do navbar (issue #325) — uma linha por job
 * (repo ou global), com a fase atual e as fases já concluídas. Lê o store
 * `@/jobs` (SSE) e só aparece quando há algo na fila (ativo ou recém-
 * finalizado); o log textual segue no popover pai.
 */
import type { Job } from '@/jobs'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { jobs } from '@/jobs'

const { t } = useI18n({ useScope: 'global' })

/** jobs ativos primeiro, depois os recém-finalizados; no máximo 8 linhas */
const rows = computed<Job[]>(() => {
  const list = Object.values(jobs.value)
  const active = list.filter(j => j.status === 'queued' || j.status === 'running')
  const done = list.filter(j => j.status !== 'queued' && j.status !== 'running')
    .sort((a, b) => (b.endedAt ?? b.createdAt).localeCompare(a.endedAt ?? a.createdAt))
  return [...active, ...done].slice(0, 8)
})

function phaseOf(job: Job): string {
  if (job.status === 'queued')
    return t('navbar.jobs.queued')
  if (job.status === 'done')
    return t('navbar.jobs.done')
  if (job.status === 'interrupted')
    return t('navbar.jobs.interrupted')
  if (job.status === 'error')
    return job.phases.find(p => p.status === 'error')?.name ?? t('navbar.jobs.error')
  return job.phases.find(p => p.status === 'running')?.name ?? ''
}

function doneCount(job: Job): number {
  return job.phases.filter(p => p.status === 'done').length
}

function statusClass(job: Job): string {
  if (job.status === 'error' || job.status === 'interrupted')
    return 'text-error'
  if (job.status === 'done')
    return 'text-success'
  if (job.status === 'running')
    return 'text-primary'
  return 'text-dimmed'
}

function statusIcon(job: Job): string {
  if (job.status === 'error')
    return 'i-lucide-circle-x'
  if (job.status === 'interrupted')
    return 'i-lucide-circle-slash'
  if (job.status === 'done')
    return 'i-lucide-circle-check'
  if (job.status === 'running')
    return 'i-lucide-loader-circle'
  return 'i-lucide-clock'
}
</script>

<template>
  <ul v-if="rows.length" class="flex flex-col gap-1 max-h-56 overflow-auto" :aria-label="t('navbar.jobs.title')">
    <li v-for="job in rows" :key="job.id" class="flex items-center gap-2 text-xs">
      <UIcon
        :name="statusIcon(job)"
        :class="[statusClass(job), job.status === 'running' && 'animate-spin', 'size-3.5 shrink-0']"
      />
      <span class="font-medium truncate max-w-40">{{ job.repoId ?? t('navbar.jobs.global') }}</span>
      <span class="text-dimmed truncate">{{ phaseOf(job) }}</span>
      <span class="ml-auto text-dimmed tabular-nums">{{ doneCount(job) }}/{{ job.phases.length }}</span>
    </li>
  </ul>
</template>
