/**
 * Runner da fila de jobs (issue #325) — executa os jobs UM por vez, em
 * segundo plano (fora do request HTTP), reportando fase a fase. O runner é
 * INJETÁVEL (`JobExecutor`) para os testes dirigirem a fila com fakes: o
 * plugin Vite usa o executável real (`spawnCollectPhase`), que chama o
 * `collect.ts` em modo fase (`--repo X --phase Y`).
 *
 * Ciclo: `pump()` pega o próximo `queued` (ordem de criação), abre o job,
 * roda cada fase (marcando running/done/error), grava log truncado e fecha.
 * Toda mutação do estado persiste (`saveQueue`) — F5/reinício restauram o
 * progresso do arquivo; job que ficou `running` vira `interrupted` no load.
 */
import type { Job, QueueState } from './queue'
import { appendLog, finishJob, finishPhase, nextQueued, startJob, startPhase } from './queue'

/** roda uma fase de um job; resolve ok=false com erro quando falha */
export interface PhaseResult { ok: boolean, error?: string }

export interface JobExecutor {
  /** lista de fases a rodar no job — o runner chama uma por vez */
  runPhase: (job: Job, phaseName: string, onLog: (line: string) => void) => Promise<PhaseResult>
}

export interface RunnerHooks {
  /** chamado depois de cada mutação do job (persistência + SSE) */
  onChange: (job: Job, state: QueueState) => void
}

export interface JobRunner {
  /** processa a fila até esvaziar (chamado pelo enfileirar e no boot) */
  pump: () => Promise<void>
  /** true enquanto há job rodando */
  isRunning: () => boolean
}

export function createJobRunner(deps: {
  state: QueueState
  executor: JobExecutor
  hooks: RunnerHooks
  save: (state: QueueState) => void
  now?: () => Date
}): JobRunner {
  const now = deps.now ?? (() => new Date())
  let running = false
  let pumping = false
  // garante que só um pump roda por vez; enfileirar durante um pump ativo
  // apenas sinaliza que há mais trabalho (o loop confere `nextQueued` a cada volta)
  async function pump(): Promise<void> {
    if (pumping)
      return
    pumping = true
    running = true
    try {
      for (let job = nextQueued(deps.state); job !== null; job = nextQueued(deps.state))
        await runJob(job)
    }
    finally {
      pumping = false
      running = false
    }
  }

  async function runJob(job: Job): Promise<void> {
    startJob(job, { now: now() })
    deps.save(deps.state)
    deps.hooks.onChange(job, deps.state)
    let failed: string | null = null
    for (const phase of job.phases) {
      if (failed)
        break
      startPhase(job, phase.name, { now: now() })
      deps.save(deps.state)
      deps.hooks.onChange(job, deps.state)
      const onLog = (line: string) => {
        appendLog(job, line)
        deps.hooks.onChange(job, deps.state)
      }
      try {
        const result = await deps.executor.runPhase(job, phase.name, onLog)
        if (result.ok) {
          finishPhase(job, phase.name, true, { now: now() })
        }
        else {
          failed = result.error ?? `fase ${phase.name} falhou`
          finishPhase(job, phase.name, false, { now: now() })
        }
      }
      catch (err) {
        failed = String((err as Error)?.message ?? err)
        finishPhase(job, phase.name, false, { now: now() })
      }
      deps.save(deps.state)
      deps.hooks.onChange(job, deps.state)
    }
    finishJob(job, failed ? { ok: false, error: failed } : { ok: true }, { now: now() })
    deps.save(deps.state)
    deps.hooks.onChange(job, deps.state)
  }

  return {
    pump,
    isRunning: () => running,
  }
}
