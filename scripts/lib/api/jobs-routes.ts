/**
 * Rotas de jobs da API `/api` (issue #325).
 *
 *   GET  /api/jobs                 lista (mais recentes primeiro)
 *   GET  /api/jobs/:id             detalhe com fases + log
 *   GET  /api/jobs/events          SSE: job criado/atualizado/finalizado
 *   POST /api/repos/:id/collect    { full? } → 202 { job }
 *   POST /api/repos/collect-all    { full? } → 202 { jobs } (um por repo + global)
 *
 * O estado vem do `JobStore` injetado (o plugin usa `data/jobs.json`); a
 * execução real fica no runner (o mesmo injetado).
 */
import type { Job, QueueState } from '../jobs/queue'
import type { ApiRoute } from './router'
import { activeJobForRepo, enqueueFanout, enqueueGlobal, enqueueRepo, jobView, lastJobForRepo } from '../jobs/queue'
import { ApiError } from './router'

export interface JobsRoutesDeps {
  /** lê o estado atual da fila (o plugin é quem guarda o objeto em memória) */
  state: () => QueueState
  /** muda o estado e persiste + dispara o runner; `changed` = job(s) afetado(s) para o SSE */
  persist: () => void
  /** enfileira e dispara o pump do runner */
  kick: () => void
  /** ids dos repos registrados (fan-out do collect-all) */
  repoIds: () => string[]
  /** registro do repo existe? (POST collect de repo inexistente = 404) */
  hasRepo: (id: string) => boolean
}

export function jobsRoutes(deps: JobsRoutesDeps): ApiRoute[] {
  const routes: ApiRoute[] = []

  routes.push({
    method: 'GET',
    path: '/api/jobs',
    async handler() {
      const st = deps.state()
      // mais recentes primeiro; enriquece cada job com o progresso por repo
      return { jobs: [...st.jobs].reverse().map(jobView) }
    },
  })

  routes.push({
    method: 'GET',
    path: '/api/jobs/:id',
    async handler({ params }) {
      const job = deps.state().jobs.find(j => j.id === params.id)
      if (!job)
        throw new ApiError(404, `job não encontrado: ${params.id}`)
      return { job: jobView(job) }
    },
  })

  routes.push({
    method: 'POST',
    path: '/api/repos/:id/collect',
    status: 202,
    async handler(ctx) {
      const id = ctx.params.id
      if (!deps.hasRepo(id))
        throw new ApiError(404, `repositório não encontrado: ${id}`)
      const body = ctx.body
      if (body === null)
        throw new ApiError(400, 'corpo JSON inválido')
      const full = body.full === true
      const { job, created } = enqueueRepo(deps.state(), id, { full })
      if (created)
        deps.persist()
      deps.kick()
      return { job: jobView(job), created }
    },
  })

  routes.push({
    method: 'POST',
    path: '/api/repos/collect-all',
    status: 202,
    async handler(ctx) {
      const body = ctx.body === null ? {} : ctx.body
      const full = body.full === true
      const ids = deps.repoIds()
      const jobs = enqueueFanout(deps.state(), ids, { full })
      deps.persist()
      deps.kick()
      return { jobs: jobs.map(jobView) }
    },
  })

  // recoleta leve (pós-edição de time em /teams): o antigo /__collect?light=1
  routes.push({
    method: 'POST',
    path: '/api/collect/light',
    status: 202,
    async handler() {
      const { job, created } = enqueueGlobal(deps.state(), { light: true })
      if (created)
        deps.persist()
      deps.kick()
      return { job: jobView(job), created }
    },
  })

  return routes
}

/** helpers para o plugin expor o estado por repo (a UI lê o estado do job da linha) */
export function jobStateByRepo(state: QueueState, ids: string[]): Record<string, { active: Job | null, last: Job | null }> {
  const out: Record<string, { active: Job | null, last: Job | null }> = {}
  for (const id of ids)
    out[id] = { active: activeJobForRepo(state, id), last: lastJobForRepo(state, id) }
  return out
}
