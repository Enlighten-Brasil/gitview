/**
 * Store da fila de jobs (issue #325) — a UI acompanha a coleta em segundo
 * plano por SSE (`/api/jobs/events`): lista de jobs, o job ativo por repo e o
 * último finalizado. Conexão única, reconecta com backoff; snapshot inicial
 * no connect garante o estado mesmo entrando no meio de um job (F5).
 *
 * Só existe em dev (`serverMode`): no build estático não há API.
 */
import { computed, ref } from 'vue'

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'interrupted'
export type JobKind = 'repo' | 'global'

export interface JobPhase {
  name: string
  status: 'pending' | 'running' | 'done' | 'error' | 'skipped'
  startedAt: string | null
  endedAt: string | null
}

export interface Job {
  id: string
  kind: JobKind
  repoId: string | null
  full: boolean
  status: JobStatus
  phases: JobPhase[]
  log: string[]
  createdAt: string
  startedAt: string | null
  endedAt: string | null
  error: string | null
}

/** jobs por id — a fonte da verdade do store (substituídos a cada evento) */
export const jobs = ref<Record<string, Job>>({})
/** conectado ao SSE */
export const jobsConnected = ref(false)
/** última falha de conexão (para a UI avisar) */
export const jobsSseError = ref<string | null>(null)

let source: EventSource | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let reconnectAttempts = 0
let started = false

/** true quando há qualquer job ativo (queued/running) */
export const jobsActive = computed(() => Object.values(jobs.value).some(j => j.status === 'queued' || j.status === 'running'))

export const activeJobs = computed(() => Object.values(jobs.value).filter(j => j.status === 'queued' || j.status === 'running'))

/** job ativo de um repo (ou null) */
export function activeJobFor(repoId: string): Job | null {
  return Object.values(jobs.value).find(j => j.kind === 'repo' && j.repoId === repoId && (j.status === 'queued' || j.status === 'running')) ?? null
}

/** último job (ativo ou não) de um repo */
export function lastJobFor(repoId: string): Job | null {
  const list = Object.values(jobs.value).filter(j => j.kind === 'repo' && j.repoId === repoId)
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
}

function put(job: Job): void {
  jobs.value = { ...jobs.value, [job.id]: job }
}

function handleSnapshot(payload: { jobs: Job[] }): void {
  const next: Record<string, Job> = {}
  for (const j of payload.jobs ?? [])
    next[j.id] = j
  jobs.value = next
}

function connect(): void {
  if (source)
    return
  source = new EventSource('/api/jobs/events')
  source.onopen = () => {
    jobsConnected.value = true
    jobsSseError.value = null
    reconnectAttempts = 0
  }
  source.addEventListener('snapshot', (e) => {
    try {
      handleSnapshot(JSON.parse((e as MessageEvent).data))
    }
    catch { /* payload malformado: ignora */ }
  })
  source.addEventListener('job', (e) => {
    try {
      const { job } = JSON.parse((e as MessageEvent).data) as { job: Job }
      if (job)
        put(job)
    }
    catch { /* ignora */ }
  })
  source.onerror = () => {
    // EventSource re-tenta sozinho, mas fecha em alguns casos (HTTP não-200) —
    // fechamos e reconectamos com backoff para não deixar a UI sem estado
    jobsConnected.value = false
    jobsSseError.value = 'conexão com a fila de jobs caiu — reconectando…'
    source?.close()
    source = null
    if (reconnectTimer)
      return
    reconnectAttempts++
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(reconnectAttempts, 5))
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      connect()
    }, delay)
  }
}

/** abre a conexão SSE uma vez (chamado pelo shell em dev) */
export function startJobs(): void {
  if (started || typeof EventSource === 'undefined')
    return
  started = true
  connect()
}

/** fecha a conexão (testes/HMR) */
export function stopJobs(): void {
  source?.close()
  source = null
  if (reconnectTimer)
    clearTimeout(reconnectTimer)
  reconnectTimer = null
  started = false
  jobsConnected.value = false
}

/** busca a lista por REST (fallback quando o SSE ainda não chegou) */
export async function refreshJobs(): Promise<void> {
  try {
    const res = await fetch('/api/jobs')
    if (!res.ok)
      return
    const body = await res.json() as { jobs: Job[] }
    handleSnapshot(body)
  }
  catch {
    // rede fora: o SSE reconecta
  }
}

async function post(url: string, body: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok)
    throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`)
  return json
}

/** enfileira a coleta de um repo (POST /api/repos/:id/collect) */
export async function collectRepo(repoId: string, opts: { full?: boolean } = {}): Promise<Job | null> {
  const body = await post(`/api/repos/${encodeURIComponent(repoId)}/collect`, { full: opts.full === true }) as { job?: Job }
  if (body.job)
    put(body.job)
  return body.job ?? null
}

/** "atualizar todos": fan-out por repo + job global (POST /api/repos/collect-all) */
export async function collectAll(opts: { full?: boolean } = {}): Promise<Job[]> {
  const body = await post('/api/repos/collect-all', { full: opts.full === true }) as { jobs?: Job[] }
  for (const j of body.jobs ?? [])
    put(j)
  return body.jobs ?? []
}
