/**
 * Fila de jobs de coleta (issue #325) — a base da v2 para coleta em segundo
 * plano por repositório. Módulo PURO: o estado é um JSON (`data/jobs.json`)
 * que o runner (plugin Vite) carrega, muta e salva; os testes exercitam as
 * regras sem disco, com fixtures inline.
 *
 * Modelo:
 * - `kind: 'repo'`    — job de UM repositório (fases: fetch → scan → classify →
 *   prune → compose). `repoId` identifica o repo.
 * - `kind: 'global'`  — job dos coletores que NÃO são por repo (fases: github →
 *   branches → graph → releases → team → check-data). `repoId: null`.
 * - Estado de cada job: `queued | running | done | error | interrupted`.
 * - Coalescing: pedido repetido para o mesmo `(kind, repoId)` enquanto existe
 *   job `queued`/`running` devolve o job existente (não cria outro).
 * - Fan-out: `enqueueFanout(queue, repoIds, { full })` = um job `repo` por
 *   repo + UM job `global` no fim (o worker é sequencial, então o global roda
 *   depois de todos os repos — o frescor dos coletores globais respeita a
 *   ordem).
 * - Reinício no meio: ao carregar, todo job `running`/`queued` vira
 *   `interrupted` (a fila não retoma sozinha — o usuário reenfileira).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { rootDir } from '../config'

export type JobKind = 'repo' | 'global'
export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'interrupted'
export type PhaseStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped'

export interface JobPhase {
  name: string
  status: PhaseStatus
  startedAt: string | null
  endedAt: string | null
}

export interface Job {
  id: string
  kind: JobKind
  /** repo do job (kind 'repo'); null no global */
  repoId: string | null
  /** --full: re-scan completo do repo / refetch total dos coletores globais */
  full: boolean
  /** global leve: recoleta rápida pós-edição de time (reaggregate+github+team+check-data) */
  light?: boolean
  status: JobStatus
  phases: JobPhase[]
  /** log truncado (últimas MAX_LOG_LINES linhas) */
  log: string[]
  createdAt: string
  startedAt: string | null
  endedAt: string | null
  error: string | null
}

export interface QueueState {
  version: 1
  jobs: Job[]
}

export const QUEUE_VERSION = 1
/** quantas linhas de log cada job guarda (o resto é descartado — o job é efêmero) */
export const MAX_LOG_LINES = 200
/** quantos jobs concluídos ficam no arquivo (os mais recentes) — evita crescer sem fim */
export const MAX_FINISHED_JOBS = 50

export const REPO_PHASES = ['clone', 'fetch', 'scan', 'classify', 'prune', 'compose'] as const
export const GLOBAL_PHASES = ['github', 'branches', 'graph', 'releases', 'team', 'check-data'] as const
/** fases do job global LEVE (recoleta rápida pós-edição de time — o antigo /__collect?light=1) */
export const GLOBAL_LIGHT_PHASES = ['reaggregate', 'github', 'team', 'check-data'] as const

export const jobRegistryPath = join(rootDir, 'data', 'jobs.json')

export function emptyQueue(): QueueState {
  return { version: QUEUE_VERSION, jobs: [] }
}

export function phasesFor(kind: JobKind, light = false): JobPhase[] {
  const names = kind === 'repo' ? REPO_PHASES : light ? GLOBAL_LIGHT_PHASES : GLOBAL_PHASES
  return names.map(name => ({ name, status: 'pending', startedAt: null, endedAt: null }))
}

export function loadQueue(path: string = jobRegistryPath): QueueState {
  if (!existsSync(path))
    return emptyQueue()
  const raw = JSON.parse(readFileSync(path, 'utf-8')) as Partial<QueueState>
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.jobs))
    return emptyQueue()
  return { version: QUEUE_VERSION, jobs: raw.jobs as Job[] }
}

export function saveQueue(state: QueueState, path: string = jobRegistryPath): void {
  mkdirSync(dirname(path), { recursive: true })
  // poda jobs finalizados antigos (mantém os MAX_FINISHED_JOBS mais recentes)
  const finished = state.jobs.filter(j => j.status !== 'queued' && j.status !== 'running')
  const active = state.jobs.filter(j => j.status === 'queued' || j.status === 'running')
  const kept = finished.length > MAX_FINISHED_JOBS
    ? finished.slice(finished.length - MAX_FINISHED_JOBS)
    : finished
  const pruned: QueueState = { version: QUEUE_VERSION, jobs: [...kept, ...active] }
  writeFileSync(path, `${JSON.stringify(pruned, null, 2)}\n`)
}

/**
 * Marca os jobs que estavam `running`/`queued` como `interrupted` — chamado
 * ao carregar no início do processo (o runner anterior morreu). Devolve a
 * quantidade marcada.
 */
export function markInterrupted(state: QueueState): number {
  let n = 0
  for (const job of state.jobs) {
    if (job.status === 'running' || job.status === 'queued') {
      job.status = 'interrupted'
      job.error = job.error ?? 'interrompido: o servidor reiniciou no meio do job'
      for (const ph of job.phases) {
        if (ph.status === 'running')
          ph.status = 'error'
      }
      job.endedAt = job.endedAt ?? new Date().toISOString()
      n++
    }
  }
  return n
}

/** id de job: `job-<timestamp>-<seq>` (único por processo; persiste entre reinícios pelo ts) */
let jobSeq = 0
export function newJobId(now: number = Date.now()): string {
  jobSeq += 1
  return `job-${now}-${jobSeq}`
}

export interface EnqueueOptions {
  full?: boolean
  /** global leve (recoleta pós-edição de time) — só faz sentido em enqueueGlobal */
  light?: boolean
  now?: Date
}

/**
 * Enfileira um job `repo` para `repoId`. Coalescing: se já existe job
 * `queued`/`running` para o mesmo repo, devolve o existente (não cria outro).
 * Devolve `{ job, created }`.
 */
export function enqueueRepo(state: QueueState, repoId: string, opts: EnqueueOptions = {}): { job: Job, created: boolean } {
  const existing = state.jobs.find(j => j.kind === 'repo' && j.repoId === repoId && (j.status === 'queued' || j.status === 'running'))
  if (existing)
    return { job: existing, created: false }
  const now = opts.now ?? new Date()
  const job: Job = {
    id: newJobId(now.getTime()),
    kind: 'repo',
    repoId,
    full: opts.full === true,
    status: 'queued',
    phases: phasesFor('repo'),
    log: [],
    createdAt: now.toISOString(),
    startedAt: null,
    endedAt: null,
    error: null,
  }
  state.jobs.push(job)
  return { job, created: true }
}

/**
 * Enfileira UM job `global` (coletores que não são por repo). Coalescing
 * também vale: já existe global `queued`/`running` → devolve o existente.
 * `full` propaga para os coletores que o aceitam (collect-github).
 */
export function enqueueGlobal(state: QueueState, opts: EnqueueOptions = {}): { job: Job, created: boolean } {
  const existing = state.jobs.find(j => j.kind === 'global' && (j.status === 'queued' || j.status === 'running'))
  if (existing)
    return { job: existing, created: false }
  const now = opts.now ?? new Date()
  const light = opts.light === true
  const job: Job = {
    id: newJobId(now.getTime()),
    kind: 'global',
    repoId: null,
    full: opts.full === true,
    ...(light ? { light: true } : {}),
    status: 'queued',
    phases: phasesFor('global', light),
    log: [],
    createdAt: now.toISOString(),
    startedAt: null,
    endedAt: null,
    error: null,
  }
  state.jobs.push(job)
  return { job, created: true }
}

/**
 * "Atualizar todos": um job `repo` por repo (coalescing por repo) + UM job
 * `global` no fim. Devolve os jobs criados/existentes na ordem da fila.
 */
export function enqueueFanout(state: QueueState, repoIds: string[], opts: EnqueueOptions = {}): Job[] {
  const jobs: Job[] = []
  for (const id of repoIds)
    jobs.push(enqueueRepo(state, id, opts).job)
  jobs.push(enqueueGlobal(state, opts).job)
  return jobs
}

/** próximo job `queued` na ordem de criação (o worker é sequencial) */
export function nextQueued(state: QueueState): Job | null {
  return state.jobs.find(j => j.status === 'queued') ?? null
}

export interface StartOptions { now?: Date }

/** marca o job como running e retorna o job (o worker chama `finish` depois) */
export function startJob(job: Job, opts: StartOptions = {}): void {
  const now = opts.now ?? new Date()
  job.status = 'running'
  job.startedAt = now.toISOString()
}

export function startPhase(job: Job, name: string, opts: StartOptions = {}): void {
  const ph = job.phases.find(p => p.name === name)
  if (!ph)
    return
  ph.status = 'running'
  ph.startedAt = (opts.now ?? new Date()).toISOString()
}

export function finishPhase(job: Job, name: string, ok: boolean, opts: StartOptions = {}): void {
  const ph = job.phases.find(p => p.name === name)
  if (!ph)
    return
  ph.status = ok ? 'done' : 'error'
  ph.endedAt = (opts.now ?? new Date()).toISOString()
}

/**
 * Marca as fases restantes como `skipped` (quando uma fase falha, as
 * seguintes não rodam) e fecha o job com erro.
 */
export function finishJob(job: Job, result: { ok: boolean, error?: string | null }, opts: StartOptions = {}): void {
  const now = (opts.now ?? new Date()).toISOString()
  if (result.ok) {
    for (const ph of job.phases) {
      if (ph.status === 'pending') {
        ph.status = 'done'
        ph.endedAt = now
      }
    }
    job.status = 'done'
    job.error = null
  }
  else {
    for (const ph of job.phases) {
      if (ph.status === 'pending')
        ph.status = 'skipped'
    }
    job.status = 'error'
    job.error = result.error ?? 'erro desconhecido'
  }
  job.endedAt = now
}

/** acrescenta uma linha ao log do job, truncando em MAX_LOG_LINES (descarta as mais antigas) */
export function appendLog(job: Job, line: string): void {
  job.log.push(line)
  if (job.log.length > MAX_LOG_LINES)
    job.log.splice(0, job.log.length - MAX_LOG_LINES)
}

/** snapshot público de um job (o que a API devolve) */
export interface JobView {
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

export function jobView(job: Job): JobView {
  return {
    id: job.id,
    kind: job.kind,
    repoId: job.repoId,
    full: job.full,
    status: job.status,
    phases: job.phases.map(p => ({ ...p })),
    log: [...job.log],
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    endedAt: job.endedAt,
    error: job.error,
  }
}

/** o job ativo (queued/running) de um repo, se houver — para a UI mostrar progresso por repo */
export function activeJobForRepo(state: QueueState, repoId: string): Job | null {
  return state.jobs.find(j => j.kind === 'repo' && j.repoId === repoId && (j.status === 'queued' || j.status === 'running')) ?? null
}

/** último job concluído/erro de um repo (para a UI mostrar "última coleta") */
export function lastJobForRepo(state: QueueState, repoId: string): Job | null {
  const finished = state.jobs.filter(j => j.kind === 'repo' && j.repoId === repoId && j.status !== 'queued' && j.status !== 'running')
  return finished[finished.length - 1] ?? null
}
