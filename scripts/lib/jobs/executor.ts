import type { Buffer } from 'node:buffer'
/**
 * Executor real dos jobs (issue #325): roda cada fase do job como processo
 * filho (`tsx scripts/collect.ts --repo X --phase Y` / os coletores globais),
 * capturando stdout/stderr linha a linha para o `onLog`.
 *
 * O spawn fica atrás de `spawnPhase` (injetável) para os testes não
 * precisarem de git/rede: o módulo expõe a tabela de comandos por fase
 * (`commandsFor`) que os testes verificam sem executar nada.
 */
import type { Job } from './queue'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..', '..', '..')
const tsxCli = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs')

export interface PhaseCommand { script: string, args: string[] }

/**
 * Comandos de cada fase:
 * - job `repo`: collect.ts em modo fase (--repo X --phase fetch|scan|classify|prune|compose)
 * - job `global`: os coletores que NÃO são por repo (github, branches, graph,
 *   releases, team) + check-data — cada um é uma fase do job global.
 */
export function commandsFor(job: Job, phase: string): PhaseCommand | null {
  if (job.kind === 'repo' && job.repoId) {
    switch (phase) {
      case 'clone':
      case 'fetch':
      case 'scan':
      case 'classify':
      case 'prune':
      case 'compose':
        return { script: 'scripts/collect.ts', args: ['--repo', job.repoId, '--phase', phase, ...(job.full ? ['--full'] : [])] }
      default:
        return null
    }
  }
  if (job.kind === 'global') {
    switch (phase) {
      case 'reaggregate':
        return { script: 'scripts/collect.ts', args: ['--reaggregate'] }
      case 'github':
        return { script: 'scripts/collect-github.ts', args: job.full ? ['--full'] : [] }
      case 'branches':
        return { script: 'scripts/collect-branches.ts', args: [] }
      case 'graph':
        return { script: 'scripts/collect-graph.ts', args: [] }
      case 'releases':
        return { script: 'scripts/collect-releases.ts', args: [] }
      case 'team':
        return { script: 'scripts/collect-team.ts', args: [] }
      case 'check-data':
        return { script: 'scripts/check-data.ts', args: [] }
      default:
        return null
    }
  }
  return null
}

/** spawn de um comando, streaming de linhas para onLog; resolve com o exit code */
export function spawnPhase(cmd: PhaseCommand, onLog: (line: string) => void): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [tsxCli, cmd.script, ...cmd.args], { cwd: root })
    let buf = ''
    const onData = (c: Buffer) => {
      buf += c.toString('utf-8')
      const lines = buf.split(/\r?\n/)
      buf = lines.pop() ?? ''
      for (const line of lines) {
        if (line.trim())
          onLog(line)
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('error', reject)
    child.on('close', (code) => {
      if (buf.trim())
        onLog(buf)
      resolvePromise(code ?? 1)
    })
  })
}

/** executor default do runner (produção): usa spawnPhase */
export function spawnExecutor(deps: { onSpawn?: (cmd: PhaseCommand) => void } = {}) {
  return {
    async runPhase(job: Job, phase: string, onLog: (line: string) => void) {
      const cmd = commandsFor(job, phase)
      if (!cmd)
        return { ok: false, error: `fase desconhecida: ${job.kind}/${phase}` }
      deps.onSpawn?.(cmd)
      const code = await spawnPhase(cmd, onLog)
      return code === 0 ? { ok: true } : { ok: false, error: `${cmd.script} saiu com código ${code}` }
    },
  }
}
