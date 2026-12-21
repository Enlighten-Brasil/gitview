/**
 * Limpeza dos dados gerados — tudo é regenerável pelos coletores.
 * Compartilhada entre o CLI (`pnpm clean`) e o endpoint /api/maintenance/clean.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join, relative } from 'node:path'
import { rootDir } from './config'

/** entradas de `data/` que a limpeza NUNCA apaga (dado de gestão, não regenerável) */
export function isProtectedDataEntry(entry: string): boolean {
  // dado de GESTÃO (não regenerável): registro de repos e settings globais
  return entry === 'repos.json' || entry === 'settings.json'
}

/**
 * Apaga o banco (data/*, exceto os clones) e os JSONs (public/data/*.json).
 * includeRepos=true também remove os clones gerenciados (data/repos) — a
 * próxima coleta precisa re-clonar (pesado), então fica fora do padrão.
 * O registro de repos (data/repos.json, issue #323) é dado de GESTÃO — como
 * team.local.json, não é regenerável: fica fora da limpeza em qualquer modo
 * (o seed repõe os clones existentes, mas refs/excludePaths do usuário não).
 * Retorna os caminhos removidos (relativos à raiz) para log.
 */
export function cleanLocalData(includeRepos = false): string[] {
  const removed: string[] = []
  const rm = (p: string) => {
    if (!existsSync(p))
      return
    rmSync(p, { recursive: true, force: true })
    removed.push(relative(rootDir, p))
  }

  const dataDir = join(rootDir, 'data')
  if (existsSync(dataDir)) {
    for (const f of readdirSync(dataDir)) {
      if (f === 'repos' && !includeRepos)
        continue
      if (isProtectedDataEntry(f))
        continue
      rm(join(dataDir, f)) // gitview.db (+ -wal/-shm) e, opcionalmente, repos/
    }
  }

  const publicData = join(rootDir, 'public', 'data')
  if (existsSync(publicData)) {
    for (const f of readdirSync(publicData)) {
      if (f.endsWith('.json'))
        rm(join(publicData, f))
    }
  }

  return removed
}
