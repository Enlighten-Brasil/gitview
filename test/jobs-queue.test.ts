import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { commandsFor } from '../scripts/lib/jobs/executor'
import { activeJobForRepo, appendLog, emptyQueue, enqueueFanout, enqueueGlobal, enqueueRepo, finishJob, finishPhase, jobView, lastJobForRepo, loadQueue, markInterrupted, MAX_LOG_LINES, newJobId, nextQueued, phasesFor, saveQueue, startJob, startPhase } from '../scripts/lib/jobs/queue'
import { createJobRunner } from '../scripts/lib/jobs/runner'

/**
 * Fila de jobs (#325): coalescing por repo, fan-out ("atualizar todos"),
 * interrupted no boot, poda de finalizados, fases e log truncado — fixtures
 * inline, sem disco/git/rede (o runner é dirigido com um executor fake).
 */

const NOW = () => new Date('2026-12-19T12:00:00.000Z')

describe('enqueueRepo', () => {
  it('cria job queued com fases do kind e coalesce pedido repetido do mesmo repo', () => {
    const st = emptyQueue()
    const a = enqueueRepo(st, 'demo-api', { now: NOW() })
    expect(a.created).toBe(true)
    expect(a.job).toMatchObject({ kind: 'repo', repoId: 'demo-api', status: 'queued', full: false })
    expect(a.job.phases.map(p => p.name)).toEqual(['clone', 'fetch', 'scan', 'classify', 'prune', 'compose'])
    const b = enqueueRepo(st, 'demo-api', { now: NOW() })
    expect(b.created).toBe(false)
    expect(b.job.id).toBe(a.job.id)
    expect(st.jobs).toHaveLength(1)
  })

  it('não coalesce repos diferentes nem job de outro kind', () => {
    const st = emptyQueue()
    enqueueRepo(st, 'demo-api', { now: NOW() })
    enqueueRepo(st, 'demo-web', { now: NOW() })
    enqueueGlobal(st, { now: NOW() })
    expect(st.jobs).toHaveLength(3)
  })

  it('propaga full no job', () => {
    const st = emptyQueue()
    const { job } = enqueueRepo(st, 'demo-api', { full: true, now: NOW() })
    expect(job.full).toBe(true)
  })
})

describe('enqueueGlobal e enqueueFanout', () => {
  it('global coalesce quando já existe queued/running', () => {
    const st = emptyQueue()
    const a = enqueueGlobal(st, { now: NOW() })
    const b = enqueueGlobal(st, { now: NOW() })
    expect(a.created).toBe(true)
    expect(b.created).toBe(false)
    expect(a.job.phases.map(p => p.name)).toEqual(['github', 'branches', 'graph', 'releases', 'team', 'check-data'])
  })

  it('fan-out: um job repo por repo + UM global no fim (coalescing por repo)', () => {
    const st = emptyQueue()
    const existing = enqueueRepo(st, 'demo-web', { now: NOW() }).job
    const jobs = enqueueFanout(st, ['demo-api', 'demo-web', 'demo-sdk'], { now: NOW() })
    expect(jobs).toHaveLength(4)
    expect(jobs.slice(0, 3).map(j => j.repoId)).toEqual(['demo-api', 'demo-web', 'demo-sdk'])
    expect(jobs[1].id).toBe(existing.id) // coalescido
    expect(jobs[3].kind).toBe('global')
    expect(st.jobs.filter(j => j.kind === 'repo')).toHaveLength(3)
    expect(st.jobs.filter(j => j.kind === 'global')).toHaveLength(1)
  })
})

describe('ciclo de vida do job', () => {
  it('startJob → startPhase/finishPhase → finishJob ok marca pendentes como done', () => {
    const st = emptyQueue()
    const { job } = enqueueRepo(st, 'demo-api', { now: NOW() })
    startJob(job, { now: NOW() })
    expect(job.status).toBe('running')
    startPhase(job, 'clone', { now: NOW() })
    expect(job.phases[0]).toMatchObject({ status: 'running' })
    finishPhase(job, 'clone', true, { now: NOW() })
    expect(job.phases[0].status).toBe('done')
    finishJob(job, { ok: true }, { now: NOW() })
    expect(job.status).toBe('done')
    expect(job.phases.every(p => p.status === 'done')).toBe(true)
    expect(job.endedAt).not.toBeNull()
  })

  it('finishJob com erro marca pendentes como skipped e guarda a mensagem', () => {
    const st = emptyQueue()
    const { job } = enqueueRepo(st, 'demo-api', { now: NOW() })
    startJob(job, { now: NOW() })
    startPhase(job, 'clone', { now: NOW() })
    finishPhase(job, 'clone', false, { now: NOW() })
    finishJob(job, { ok: false, error: 'boom' }, { now: NOW() })
    expect(job.status).toBe('error')
    expect(job.error).toBe('boom')
    expect(job.phases[0].status).toBe('error')
    expect(job.phases.slice(1).every(p => p.status === 'skipped')).toBe(true)
  })

  it('appendLog trunca em MAX_LOG_LINES mantendo as mais recentes', () => {
    const st = emptyQueue()
    const { job } = enqueueRepo(st, 'demo-api', { now: NOW() })
    for (let i = 0; i < MAX_LOG_LINES + 10; i++) appendLog(job, `linha ${i}`)
    expect(job.log).toHaveLength(MAX_LOG_LINES)
    expect(job.log[0]).toBe('linha 10')
    expect(job.log.at(-1)).toBe(`linha ${MAX_LOG_LINES + 9}`)
  })
})

describe('markInterrupted', () => {
  it('running e queued viram interrupted; done/error ficam', () => {
    const st = emptyQueue()
    const a = enqueueRepo(st, 'demo-api', { now: NOW() }).job
    startJob(a, { now: NOW() })
    startPhase(a, 'clone', { now: NOW() })
    enqueueRepo(st, 'demo-web', { now: NOW() })
    const c = enqueueGlobal(st, { now: NOW() }).job
    startJob(c, { now: NOW() })
    finishJob(c, { ok: true }, { now: NOW() })
    const n = markInterrupted(st)
    expect(n).toBe(2)
    expect(a.status).toBe('interrupted')
    expect(a.phases[0].status).toBe('error')
    expect(st.jobs[1].status).toBe('interrupted')
    expect(c.status).toBe('done')
  })
})

describe('nextQueued e helpers por repo', () => {
  it('nextQueued é FIFO; activeJobForRepo só vê queued/running; lastJobForRepo vê o último finalizado', () => {
    const st = emptyQueue()
    const a = enqueueRepo(st, 'demo-api', { now: NOW() }).job
    const b = enqueueRepo(st, 'demo-web', { now: NOW() }).job
    expect(nextQueued(st)?.id).toBe(a.id)
    expect(activeJobForRepo(st, 'demo-api')?.id).toBe(a.id)
    startJob(a, { now: NOW() })
    finishJob(a, { ok: true }, { now: NOW() })
    expect(nextQueued(st)?.id).toBe(b.id)
    expect(activeJobForRepo(st, 'demo-api')).toBeNull()
    expect(lastJobForRepo(st, 'demo-api')?.id).toBe(a.id)
    expect(lastJobForRepo(st, 'demo-web')).toBeNull()
  })

  it('jobView é um snapshot (mutar o view não afeta o job)', () => {
    const st = emptyQueue()
    const { job } = enqueueRepo(st, 'demo-api', { now: NOW() })
    const v = jobView(job)
    v.phases[0].status = 'done'
    expect(job.phases[0].status).toBe('pending')
    expect(v.id).toBe(job.id)
  })

  it('newJobId é único por chamada', () => {
    expect(newJobId(1)).not.toBe(newJobId(1))
  })

  it('phasesFor: repo tem 5 fases, global tem 6', () => {
    expect(phasesFor('repo')).toHaveLength(6)
    expect(phasesFor('global')).toHaveLength(6)
  })
})

describe('persistência (loadQueue/saveQueue)', () => {
  it('ida e volta preserva o estado; arquivo ausente = fila vazia', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gitview-jobs-'))
    const file = join(dir, 'jobs.json')
    try {
      expect(loadQueue(file)).toEqual({ version: 1, jobs: [] })
      const st = emptyQueue()
      enqueueRepo(st, 'demo-api', { now: NOW() })
      saveQueue(st, file)
      expect(loadQueue(file).jobs.map(j => j.repoId)).toEqual(['demo-api'])
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('poda finalizados além de 50, mantendo os ativos', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gitview-jobs-'))
    const file = join(dir, 'jobs.json')
    try {
      const st = emptyQueue()
      for (let i = 0; i < 60; i++) {
        const { job } = enqueueRepo(st, `demo-${i}`, { now: NOW() })
        startJob(job, { now: NOW() })
        finishJob(job, { ok: true }, { now: NOW() })
      }
      enqueueRepo(st, 'demo-active', { now: NOW() })
      saveQueue(st, file)
      const loaded = loadQueue(file)
      expect(loaded.jobs.filter(j => j.status === 'done')).toHaveLength(50)
      expect(loaded.jobs.some(j => j.repoId === 'demo-active')).toBe(true)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('commandsFor (tabela de comandos do executor)', () => {
  it('job repo: collect.ts --repo X --phase P (+ --full quando full)', () => {
    const st = emptyQueue()
    const { job } = enqueueRepo(st, 'demo-api', { full: true, now: NOW() })
    expect(commandsFor(job, 'scan')).toEqual({ script: 'scripts/collect.ts', args: ['--repo', 'demo-api', '--phase', 'scan', '--full'] })
    expect(commandsFor(job, 'compose')).toEqual({ script: 'scripts/collect.ts', args: ['--repo', 'demo-api', '--phase', 'compose', '--full'] })
    expect(commandsFor(job, 'desconhecida')).toBeNull()
  })

  it('job global: cada fase mapeia um coletor; github aceita --full', () => {
    const st = emptyQueue()
    const { job } = enqueueGlobal(st, { full: true, now: NOW() })
    expect(commandsFor(job, 'github')).toEqual({ script: 'scripts/collect-github.ts', args: ['--full'] })
    expect(commandsFor(job, 'branches')).toEqual({ script: 'scripts/collect-branches.ts', args: [] })
    expect(commandsFor(job, 'graph')).toEqual({ script: 'scripts/collect-graph.ts', args: [] })
    expect(commandsFor(job, 'releases')).toEqual({ script: 'scripts/collect-releases.ts', args: [] })
    expect(commandsFor(job, 'team')).toEqual({ script: 'scripts/collect-team.ts', args: [] })
    expect(commandsFor(job, 'check-data')).toEqual({ script: 'scripts/check-data.ts', args: [] })
  })
})

describe('createJobRunner', () => {
  it('processa a fila em ordem, marca fases e fecha; para no erro da fase', async () => {
    const st = emptyQueue()
    const a = enqueueRepo(st, 'demo-api', { now: NOW() }).job
    const b = enqueueRepo(st, 'demo-web', { now: NOW() }).job
    const calls: string[] = []
    const runner = createJobRunner({
      state: st,
      now: NOW,
      save: () => {},
      hooks: { onChange: () => {} },
      executor: {
        async runPhase(job, phase, onLog) {
          calls.push(`${job.repoId}:${phase}`)
          onLog(`log ${job.repoId} ${phase}`)
          if (job.repoId === 'demo-web' && phase === 'scan')
            return { ok: false, error: 'scan falhou' }
          return { ok: true }
        },
      },
    })
    await runner.pump()
    expect(calls).toEqual(['demo-api:clone', 'demo-api:fetch', 'demo-api:scan', 'demo-api:classify', 'demo-api:prune', 'demo-api:compose', 'demo-web:clone', 'demo-web:fetch', 'demo-web:scan'])
    expect(a.status).toBe('done')
    expect(b.status).toBe('error')
    expect(b.error).toBe('scan falhou')
    expect(b.phases.map(p => p.status)).toEqual(['done', 'done', 'error', 'skipped', 'skipped', 'skipped'])
    expect(b.log).toEqual(['log demo-web clone', 'log demo-web fetch', 'log demo-web scan'])
  })

  it('exceção do executor vira erro da fase (não escapa do pump)', async () => {
    const st = emptyQueue()
    const job = enqueueRepo(st, 'demo-api', { now: NOW() }).job
    const runner = createJobRunner({
      state: st,
      now: NOW,
      save: () => {},
      hooks: { onChange: () => {} },
      executor: {
        async runPhase() {
          throw new Error('spawn explodiu')
        },
      },
    })
    await runner.pump()
    expect(job.status).toBe('error')
    expect(job.error).toBe('spawn explodiu')
  })

  it('pump durante um pump ativo apenas retorna (o loop pega o que ficou na fila)', async () => {
    const st = emptyQueue()
    enqueueRepo(st, 'demo-api', { now: NOW() })
    let pumps = 0
    const runner = createJobRunner({
      state: st,
      now: NOW,
      save: () => {},
      hooks: { onChange: () => {} },
      executor: {
        async runPhase() {
          await new Promise(r => setTimeout(r, 5))
          if (pumps === 0) {
            pumps++
            enqueueRepo(st, 'demo-web', { now: NOW() })
          }
          return { ok: true }
        },
      },
    })
    await Promise.all([runner.pump(), runner.pump()])
    expect(st.jobs.map(j => j.status)).toEqual(['done', 'done'])
  })
})
