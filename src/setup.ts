/**
 * Cliente dos endpoints de setup/onboarding (apenas dev — middlewares do Vite,
 * não existem no build estático). Cobre auth (device flow/PAT/gh via /api/auth),
 * status (/api/status) e a limpeza local (/api/maintenance/clean).
 * Na v2 (issue #327) o setup é SÓ conectar o GitHub: repos vêm do CRUD
 * (`src/repos-api.ts`) e a coleta roda pela fila de jobs (`src/jobs.ts`).
 */
import { getJson, postJson } from './api'

export interface SetupStatus {
  auth: { login: string, via: string } | null
  oauthConfigured: boolean
  reposRoot: string | null
  repos: string[]
  hasData: boolean
  defaultOrg: string | null
  defaultRepos: string[]
  /** GITVIEW_PRODUCTION_REF configurado — null = auto por repo */
  productionRef: string | null
  /** GITVIEW_INTEGRATION_REFS efetivo (default develop,staging quando vazio) */
  integrationRefs: string[]
}

export function fetchSetupStatus(opts: { refs?: boolean } = {}): Promise<SetupStatus> {
  return getJson(`/api/status${opts.refs ? '?refs=1' : ''}`)
}

// ---------------------------------------------------------------------------
// device flow
// ---------------------------------------------------------------------------
export interface DeviceFlowStart {
  deviceCode: string
  userCode: string
  verificationUri: string
  interval: number
}

export type DeviceFlowPoll
  = | { status: 'pending' | 'slow_down' | 'expired' | 'denied' }
    | { status: 'ok', login: string }

// ---------------------------------------------------------------------------
// PAT colado + desconexão
// ---------------------------------------------------------------------------
export function submitGithubToken(token: string): Promise<{ login: string }> {
  return postJson<{ login: string }>('/api/auth/token', { token })
}

export function githubLogout(): Promise<{ ok: true }> {
  return postJson<{ ok: true }>('/api/auth/logout', {})
}

export function startDeviceFlow(): Promise<DeviceFlowStart> {
  return getJson('/api/auth/device')
}

export function pollDeviceFlow(deviceCode: string, signal?: AbortSignal): Promise<DeviceFlowPoll> {
  // permite abortar o poll em voo quando o fluxo é cancelado/desmontado
  return postJson<DeviceFlowPoll>('/api/auth/device/poll', { deviceCode }, { signal })
}

// ---------------------------------------------------------------------------
// limpeza local (o "pnpm clean" da UI): apaga banco + JSONs; com repos, os clones
// ---------------------------------------------------------------------------
export async function cleanLocalData(repos: boolean): Promise<string[]> {
  const { removed } = await postJson<{ removed: string[] }>('/api/maintenance/clean', { repos })
  return removed
}
