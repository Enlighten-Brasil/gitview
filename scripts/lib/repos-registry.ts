/**
 * Registro de repositórios (issue #323) — a entidade `Repo` da v2.
 *
 * Até a v1, "repositório" era uma pasta descoberta por `discoverRepos` em
 * `data/repos` — não dava para adicionar/remover um a um, e remover era podar
 * por diferença. Aqui o registro é persistido em `data/repos.json` (gitignored
 * como o resto de `data/`), com seed automático dos clones existentes: quem
 * já tem clones em `data/repos` ganha o registro na primeira leitura, sem
 * migração manual.
 *
 * O arquivo NÃO é apagado por `cleanLocalData` (dado de gestão, como
 * `team.local.json`) — `data/repos` e o banco são regeneráveis, o registro não.
 *
 * Módulo PURO de I/O: recebe o caminho do arquivo (`repoStorePath`) para os
 * testes usarem tmpdir; o plugin passa o caminho real.
 */
import type { RepoInfo } from './repos'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { rootDir } from './config'
import { isManagedRepo } from './repos'

export type RepoSource = 'managed' | 'external'

/** refs explícitas do repo (vazio/ausente = detecção automática por repo) */
export interface RepoRefsConfig {
  production?: string
  integration?: string[]
}

export interface Repo {
  /** id estável = nome curto do repo (= pasta do clone) */
  id: string
  /** owner/name no GitHub quando conhecido */
  fullName: string | null
  /** caminho do clone no disco (absoluto) */
  path: string
  source: RepoSource
  refs: RepoRefsConfig
  excludePaths?: string[]
  /** enriquecimento opcional da última coleta (issue #324 preenche no compose) */
  summary?: {
    commits: number
    authors: number
    lastCommit: string | null
  }
}

export interface RepoRegistry {
  version: 1
  repos: Repo[]
}

export const REPO_REGISTRY_VERSION = 1
/** caminho canônico do registro (gitignored, ao lado do banco) */
export const repoRegistryPath = join(rootDir, 'data', 'repos.json')

/** nome de repo aceitável (mesma classe do nome de pasta do clone): sem separador, sem `.`/`..` */
export function sanitizeRepoId(value: unknown): string {
  if (typeof value !== 'string')
    throw new Error('nome de repositório inválido')
  const id = value.trim()
  if (!id)
    throw new Error('nome de repositório vazio')
  if (id.length > 100)
    throw new Error('nome de repositório longo demais (máx. 100)')
  if (!/^[\w.-]+$/.test(id) || id === '.' || id === '..')
    throw new Error(`nome de repositório inválido: "${id}"`)
  return id
}

/** owner/name do GitHub → { owner, name }; aceita URL https e `.git` */
export function parseFullName(value: unknown): { owner: string, name: string, fullName: string } | null {
  if (typeof value !== 'string')
    return null
  let s = value.trim()
  if (!s)
    return null
  const urlMatch = s.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i)
  if (urlMatch)
    s = `${urlMatch[1]}/${urlMatch[2]}`
  const m = s.match(/^([\w.-]+)\/([\w.-]+)$/)
  if (!m)
    return null
  if (m[1] === '.' || m[1] === '..' || m[2] === '.' || m[2] === '..')
    return null
  return { owner: m[1], name: m[2], fullName: `${m[1]}/${m[2]}` }
}

function sanitizeRef(v: unknown, field: string): string | undefined {
  if (v === undefined || v === null)
    return undefined
  if (typeof v !== 'string')
    throw new Error(`${field} deve ser string`)
  const s = v.trim()
  if (!s)
    return undefined
  if (s.length > 200 || !/^\w[\w./-]*$/.test(s))
    throw new Error(`ref inválida em ${field}: "${s}" — use nomes de branch (ex.: main, release/1.2)`)
  return s
}

/** refs do repo: `production` string (vazia = auto) e `integration` lista (vazia = default global) */
export function sanitizeRepoRefs(input: unknown): RepoRefsConfig {
  if (input == null)
    return {}
  if (typeof input !== 'object' || Array.isArray(input))
    throw new Error('refs deve ser um objeto { production?, integration? }')
  const raw = input as Record<string, unknown>
  const out: RepoRefsConfig = {}
  const production = sanitizeRef(raw.production, 'production')
  if (production)
    out.production = production
  const integrationRaw = raw.integration
  if (integrationRaw !== undefined && integrationRaw !== null) {
    const list = Array.isArray(integrationRaw) ? integrationRaw : typeof integrationRaw === 'string' ? integrationRaw.split(',') : null
    if (!list)
      throw new Error('refs.integration deve ser uma lista (ou CSV)')
    const integ = [...new Set(list.map((x, i) => sanitizeRef(x, `integration[${i}]`)).filter((x): x is string => !!x))]
    if (integ.length)
      out.integration = integ
  }
  return out
}

/** lista de globs de exclusão (vazia → campo ausente) */
export function sanitizeExcludePaths(input: unknown): string[] | undefined {
  if (input === undefined || input === null)
    return undefined
  const list = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : null
  if (!list)
    throw new Error('excludePaths deve ser uma lista de globs (ou CSV)')
  const out = [...new Set(list.map(x => typeof x === 'string' ? x.trim() : '').filter(Boolean))]
  return out.length ? out.slice(0, 100) : undefined
}

export function emptyRegistry(): RepoRegistry {
  return { version: REPO_REGISTRY_VERSION, repos: [] }
}

/** lê o arquivo; ausente = registro vazio (o seed cuida do resto); JSON corrompido lança */
export function readRegistry(path: string): RepoRegistry {
  if (!existsSync(path))
    return emptyRegistry()
  const raw = JSON.parse(readFileSync(path, 'utf-8')) as Partial<RepoRegistry>
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.repos))
    throw new Error('data/repos.json inválido: esperado { version, repos: [] }')
  return { version: REPO_REGISTRY_VERSION, repos: raw.repos as Repo[] }
}

export function writeRegistry(path: string, registry: RepoRegistry): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify({ version: REPO_REGISTRY_VERSION, repos: registry.repos }, null, 2)}\n`)
}

/**
 * Seed: dado o que existe em disco (`discoverRepos` de todos os roots), cria
 * as entradas que faltam. `managed` = clones em data/repos; o resto = externo.
 * Idempotente — entrada existente nunca é sobrescrita (refs, excludePaths e
 * summary são do usuário/da coleta).
 */
export function seedRegistry(registry: RepoRegistry, discovered: RepoInfo[]): RepoRegistry {
  const known = new Set(registry.repos.map(r => r.id.toLowerCase()))
  const added: Repo[] = []
  for (const info of discovered) {
    if (known.has(info.name.toLowerCase()))
      continue
    known.add(info.name.toLowerCase())
    added.push({
      id: info.name,
      fullName: null,
      path: info.path,
      source: isManagedRepo(info.path) ? 'managed' : 'external',
      refs: {},
    })
  }
  return { version: REPO_REGISTRY_VERSION, repos: [...registry.repos, ...added] }
}

/** registra um repo novo (dedupe por id case-insensitive) — o chamador valida/normaliza antes */
export function addRepo(registry: RepoRegistry, repo: Repo): RepoRegistry {
  if (registry.repos.some(r => r.id.toLowerCase() === repo.id.toLowerCase()))
    throw new Error(`repositório já registrado: ${repo.id}`)
  return { version: REPO_REGISTRY_VERSION, repos: [...registry.repos, repo] }
}

/** remove do registro (id exato); devolve o registro novo + o repo removido (ou null) */
export function removeRepo(registry: RepoRegistry, id: string): { registry: RepoRegistry, removed: Repo | null } {
  const removed = registry.repos.find(r => r.id === id) ?? null
  if (!removed)
    return { registry, removed: null }
  return { registry: { version: REPO_REGISTRY_VERSION, repos: registry.repos.filter(r => r.id !== id) }, removed }
}

/** aplica patch de refs/excludePaths/summary a um repo; devolve o repo novo e o registro novo */
export function patchRepo(registry: RepoRegistry, id: string, patch: {
  refs?: RepoRefsConfig
  excludePaths?: string[] | null
  summary?: Repo['summary']
}): { registry: RepoRegistry, repo: Repo } {
  const idx = registry.repos.findIndex(r => r.id === id)
  if (idx < 0)
    throw new Error(`repositório não encontrado: ${id}`)
  const current = registry.repos[idx]
  const next: Repo = { ...current }
  if (patch.refs !== undefined)
    next.refs = patch.refs
  if (patch.excludePaths !== undefined) {
    if (patch.excludePaths === null || patch.excludePaths.length === 0)
      delete next.excludePaths
    else
      next.excludePaths = patch.excludePaths
  }
  if (patch.summary !== undefined)
    next.summary = patch.summary
  const repos = [...registry.repos]
  repos[idx] = next
  return { registry: { version: REPO_REGISTRY_VERSION, repos }, repo: next }
}
