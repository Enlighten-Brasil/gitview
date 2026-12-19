/**
 * Cliente da API REST de repositórios (issue #326/#323) — CRUD sobre
 * `/api/repos` (só dev: o plugin Vite expõe a API; no build estático a
 * página fica somente leitura com os dados já coletados).
 */
import { getJson, postJson } from './api'

export interface RepoRefsConfig {
  production?: string
  integration?: string[]
}

export interface RepoRecord {
  id: string
  fullName: string
  path: string
  source: 'managed' | 'external'
  refs: RepoRefsConfig
  excludePaths?: string[]
  summary?: { commits?: number, lastCommit?: string | null }
}

export interface ResolvedRepoRefs {
  name: string
  production: string | null
  integration: string[]
  productionFallback: boolean
  error?: string
}

export interface GithubOrg { login: string, personal?: boolean }
export interface GithubRepoEntry { name: string, archived: boolean, pushed_at: string | null, private: boolean }

export function listRepos(): Promise<{ repos: RepoRecord[] }> {
  return getJson('/api/repos')
}

export function getRepo(id: string): Promise<{ repo: RepoRecord, resolvedRefs: ResolvedRepoRefs }> {
  return getJson(`/api/repos/${encodeURIComponent(id)}`)
}

export function addRepo(fullName: string): Promise<{ repo: RepoRecord, jobId: string }> {
  return postJson('/api/repos', { fullName })
}

export async function patchRepo(id: string, patch: { refs?: RepoRefsConfig, excludePaths?: string[] | null }): Promise<{ repo: RepoRecord }> {
  const res = await fetch(`/api/repos/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok)
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`)
  return body as { repo: RepoRecord }
}

export async function deleteRepo(id: string, opts: { purge?: boolean } = {}): Promise<{ ok: true, purged?: { clone: boolean, rows: number } }> {
  const res = await fetch(`/api/repos/${encodeURIComponent(id)}${opts.purge ? '?purge=1' : ''}`, { method: 'DELETE' })
  const body = await res.json().catch(() => ({}))
  if (!res.ok)
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`)
  return body as { ok: true }
}

export function listOrgs(): Promise<GithubOrg[]> {
  return getJson('/api/github/orgs')
}

export function listOrgRepos(org: string): Promise<GithubRepoEntry[]> {
  return getJson(`/api/github/repos?org=${encodeURIComponent(org)}`)
}
