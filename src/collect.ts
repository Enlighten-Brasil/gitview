/**
 * Compat layer da coleta disparada pela UI (issue #325): a fonte é a fila de
 * jobs da v2 (`@/jobs`, SSE `/api/jobs/events`). Mantém as refs que os
 * consumidores já usam (`collecting`, `collectLog`, `collectStep`,
 * `collectError`, `collectSucceeded`) — derivadas do job ATIVO/ÚLTIMO do
 * conjunto, não de um SSE próprio.
 *
 * `startCollect(full)` = "atualizar todos" (fan-out por repo + job global).
 * `light` = recoleta leve pós-edição de time (`POST /api/collect/light` → job
 * global leve: reaggregate + github + team + check-data).
 * `clean` = limpa dados e depois "atualizar todos" (o antigo --clean).
 */
import { computed, ref, watch } from 'vue'
import { loadCommits, loadDaily, loadStats, recentCommits } from './data'
import { loadGithub } from './github'
import { collectAll, jobs, jobsActive, startJobs } from './jobs'
import { loadReleases } from './releases'
import { loadReportCommits, reportCommitsActive } from './report-commits-loader'
import { loadTeam } from './team'

async function reloadData(): Promise<void> {
  recentCommits.value = null // força refetch na próxima visita ao perfil do dev
  const loads = [
    loadStats(true),
    loadGithub(true),
    loadReleases(true),
    loadCommits(true),
    loadDaily(true),
    loadTeam(true),
  ]
  if (reportCommitsActive.value)
    loads.push(loadReportCommits(true))
  await Promise.all(loads)
}

const lightError = ref<string | null>(null)

/** POST + mensagem de erro do JSON (mesmo contrato do api.ts) */
async function postApi<T>(url: string, body: unknown = {}): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok)
    throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`)
  return json as T
}

// ---------------------------------------------------------------------------
// refs compat (derivadas da fila de jobs)
// ---------------------------------------------------------------------------
const lastDoneIds = ref<Set<string>>(new Set())

export const collecting = computed(() => jobsActive.value || lightError.value === '__running__')

/** passo atual: a fase running do job ativo */
export const collectStep = computed<string | null>(() => {
  const active = Object.values(jobs.value).find(j => j.status === 'running')
  if (!active)
    return null
  const phase = active.phases.find(p => p.status === 'running')
  return `${active.repoId ?? 'global'} · ${phase?.name ?? ''}`.trim()
})

/** log: as linhas do job ativo (ou do último criado) */
export const collectLog = computed<string[]>(() => {
  const list = Object.values(jobs.value).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const active = list.find(j => j.status === 'running' || j.status === 'queued')
  return (active ?? list[0])?.log ?? []
})

/** erro: o do job mais recente com status error */
export const collectError = computed<string | null>(() => {
  if (lightError.value && lightError.value !== '__running__')
    return lightError.value
  const list = Object.values(jobs.value).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const failed = list.find(j => j.status === 'error')
  return failed?.error ?? null
})

/** vira true quando algum job termina com sucesso (e não há mais nada ativo) */
export const collectSucceeded = computed<boolean>(() => {
  if (jobsActive.value)
    return false
  const list = Object.values(jobs.value)
  if (!list.length)
    return false
  const latest = list.reduce((a, b) => (a.createdAt > b.createdAt ? a : b))
  return latest.status === 'done' && !lastDoneIds.value.has(latest.id)
})

// ao terminar qualquer job (done/error) e a fila ficar ociosa, recarrega os loaders
watch(jobsActive, async (active, wasActive) => {
  if (wasActive && !active) {
    const list = Object.values(jobs.value)
    if (list.some(j => j.status === 'done')) {
      await reloadData()
      lastDoneIds.value = new Set(list.filter(j => j.status === 'done').map(j => j.id))
    }
  }
})

/**
 * Dispara a coleta pela UI.
 * - `light` (salvar + recoletar em /teams): job global leve (`/api/collect/light`)
 * - `clean`: limpa os dados gerados e dispara "atualizar todos"
 * - senão: "atualizar todos" pela fila (um job repo por repo + global)
 */
export function startCollect(full = false, clean = false, lightMode = false): void {
  startJobs()
  if (lightMode && !full && !clean) {
    lightError.value = '__running__'
    void postApi('/api/collect/light').then(() => {
      lightError.value = null
    }).catch((err: Error) => {
      lightError.value = err.message
    })
    return
  }
  if (clean) {
    lightError.value = '__running__'
    void postApi('/api/maintenance/clean', { repos: false }).then(() => {
      lightError.value = null
      return collectAll({ full: true })
    }).catch((err: Error) => {
      lightError.value = err.message
    })
    return
  }
  lastDoneIds.value = new Set()
  void collectAll({ full }).catch(() => {
    // sem API (build estático): o botão nem aparece; falha silenciosa aqui
  })
}
