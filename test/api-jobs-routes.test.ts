import type { QueueState } from '../scripts/lib/jobs/queue'
import { describe, expect, it } from 'vitest'
import { jobsRoutes } from '../scripts/lib/api/jobs-routes'
import { createRouter } from '../scripts/lib/api/router'
import { emptyQueue, enqueueGlobal, enqueueRepo } from '../scripts/lib/jobs/queue'

/**
 * Rotas /api/jobs e /api/repos/:id/collect|collect-all (#325) com estado em
 * memória e spies de persist/kick — sem disco, sem runner real.
 */

function fake(initial?: (st: QueueState) => void) {
  const st = emptyQueue()
  initial?.(st)
  const spy = { persisted: 0, kicked: 0 }
  const router = createRouter(jobsRoutes({
    state: () => st,
    persist: () => { spy.persisted++ },
    kick: () => { spy.kicked++ },
    repoIds: () => ['demo-api', 'demo-web'],
    hasRepo: id => ['demo-api', 'demo-web'].includes(id),
  }))
  return { st, spy, router }
}

function call(router: ReturnType<typeof createRouter>, method: string, path: string, body: Record<string, unknown> | null = null) {
  return router.handle({ method, path, query: new URLSearchParams(), body })
}

describe('lista de jobs (GET /api/jobs)', () => {
  it('lista os jobs mais recentes primeiro, com fases e log', async () => {
    const f = fake((st) => {
      enqueueRepo(st, 'demo-api', { now: new Date('2026-12-19T12:00:00Z') })
      enqueueRepo(st, 'demo-web', { now: new Date('2026-12-19T12:01:00Z') })
    })
    const res = await call(f.router, 'GET', '/api/jobs')
    expect(res.status).toBe(200)
    const jobs = (res.body as { jobs: { repoId: string, phases: unknown[], log: string[] }[] }).jobs
    expect(jobs.map(j => j.repoId)).toEqual(['demo-web', 'demo-api'])
    expect(jobs[0].phases).toHaveLength(5)
  })
})

describe('detalhe do job (GET /api/jobs/:id)', () => {
  it('devolve o job ou 404', async () => {
    const f = fake((st) => {
      enqueueRepo(st, 'demo-api', { now: new Date('2026-12-19T12:00:00Z') })
    })
    const id = f.st.jobs[0].id
    expect((await call(f.router, 'GET', `/api/jobs/${id}`)).status).toBe(200)
    expect((await call(f.router, 'GET', '/api/jobs/nada')).status).toBe(404)
  })
})

describe('enfileirar coleta de um repo (POST /api/repos/:id/collect)', () => {
  it('enfileira 202 com job, persiste e dá kick no runner', async () => {
    const f = fake()
    const res = await call(f.router, 'POST', '/api/repos/demo-api/collect', {})
    expect(res.status).toBe(202)
    expect(res.body).toMatchObject({ created: true, job: { kind: 'repo', repoId: 'demo-api', status: 'queued' } })
    expect(f.spy.persisted).toBe(1)
    expect(f.spy.kicked).toBe(1)
  })

  it('segundo pedido no mesmo repo devolve o MESMO job (coalescing) e não persiste de novo', async () => {
    const f = fake()
    const a = await call(f.router, 'POST', '/api/repos/demo-api/collect', {})
    const b = await call(f.router, 'POST', '/api/repos/demo-api/collect', {})
    expect(b.body).toMatchObject({ created: false })
    expect((b.body as { job: { id: string } }).job.id).toBe((a.body as { job: { id: string } }).job.id)
    expect(f.spy.persisted).toBe(1)
    expect(f.st.jobs).toHaveLength(1)
  })

  it('full: true propaga; repo inexistente → 404; corpo inválido → 400', async () => {
    const f = fake()
    const res = await call(f.router, 'POST', '/api/repos/demo-api/collect', { full: true })
    expect((res.body as { job: { full: boolean } }).job.full).toBe(true)
    expect((await call(f.router, 'POST', '/api/repos/nada/collect', {})).status).toBe(404)
    expect((await call(f.router, 'POST', '/api/repos/demo-api/collect', null)).status).toBe(400)
  })
})

describe('atualizar todos (POST /api/repos/collect-all)', () => {
  it('fan-out: um job por repo + um global, 202, persist e kick uma vez', async () => {
    const f = fake()
    const res = await call(f.router, 'POST', '/api/repos/collect-all', {})
    expect(res.status).toBe(202)
    const jobs = (res.body as { jobs: { kind: string, repoId: string | null }[] }).jobs
    expect(jobs.map(j => j.kind)).toEqual(['repo', 'repo', 'global'])
    expect(jobs.map(j => j.repoId)).toEqual(['demo-api', 'demo-web', null])
    expect(f.spy.persisted).toBe(1)
    expect(f.spy.kicked).toBe(1)
  })

  it('sem corpo (null) é aceito como {} — collect-all from UI sem body', async () => {
    const f = fake()
    const res = await call(f.router, 'POST', '/api/repos/collect-all', null)
    expect(res.status).toBe(202)
  })

  it('coalescing: collect-all com jobs já ativos devolve os existentes', async () => {
    const f = fake((st) => {
      enqueueRepo(st, 'demo-api', { now: new Date('2026-12-19T12:00:00Z') })
      enqueueGlobal(st, { now: new Date('2026-12-19T12:00:00Z') })
    })
    const res = await call(f.router, 'POST', '/api/repos/collect-all', {})
    expect(f.st.jobs).toHaveLength(3) // + demo-web apenas
    expect((res.body as { jobs: unknown[] }).jobs).toHaveLength(3)
  })
})
