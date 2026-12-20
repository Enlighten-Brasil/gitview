/**
 * Cliente da API de settings globais (issue #328) — `GET/PATCH /api/settings`.
 * Os valores vivem em `data/settings.json`; o `.env` guarda só segredo/ambiente.
 */
import { getJson } from './api'

export interface SettingsValues {
  timezone: string
  graphWindow: number
  branchStaleDays: number
  excludePaths: string[]
  botBranches: string[]
  bots?: string[]
  githubBots?: string[]
  githubOrg: string
  githubClientId: string
}

export interface PerRepoRefs { id: string, production: string | null, integration: string[] }

export interface SettingsResponse {
  settings: SettingsValues
  stored: Partial<SettingsValues> & { version?: number }
  defaults: Partial<SettingsValues>
  legacyEnvKeys: string[]
  defaultExcludePaths: string[]
  perRepoRefs: PerRepoRefs[]
}

export function getSettings(): Promise<SettingsResponse> {
  return getJson('/api/settings')
}

export async function patchSettings(patch: Record<string, unknown>): Promise<{ settings: SettingsValues, stored: SettingsResponse['stored'] }> {
  const res = await fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok)
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`)
  return body as { settings: SettingsValues, stored: SettingsResponse['stored'] }
}
