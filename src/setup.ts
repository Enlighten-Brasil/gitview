/**
 * Cliente dos endpoints de onboarding (apenas dev — middleware do Vite,
 * não existe no build estático). Cobre auth (device flow/PAT/gh) e o setup
 * de repositórios (listar orgs/repos, clonar com progresso SSE).
 */
import { getJson, postJson } from './api'
import { useSseProgress } from './sse'

export interface RepoRefs {
  name: string
  /** produção resolvida (nome curto) — null só quando nada é resolvível (error) */
  production: string | null
  /** integração resolvida (filtrada por existência no repo); vazia é legítimo */
  integration: string[]
  /** GITVIEW_PRODUCTION_REF explícito não existe neste repo — a coleta cai na detecção automática */
  productionFallback: boolean
  error?: string
}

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
  /** resolvido por repo — só com { refs: true } (spawna git no servidor, com cache) */
  resolvedRefs?: RepoRefs[]
}

export interface OrgEntry { login: string, personal?: boolean }
export interface RepoEntry { name: string, archived: boolean, pushed_at: string | null, private: boolean }

export function fetchSetupStatus(opts: { refs?: boolean } = {}): Promise<SetupStatus> {
  return getJson(`/api/status${opts.refs ? '?refs=1' : ''}`)
}

/** salva as refs do card "Refs dos repositórios" no .env (dev only) */
export function saveRepoRefs(payload: { productionRef: string, integrationRefs: string[] }): Promise<{ ok: true, productionRef: string | null, integrationRefs: string[] }> {
  return postJson('/__setup/refs', payload)
}

export function fetchOrgs(): Promise<OrgEntry[]> {
  return getJson('/api/github/orgs')
}

export function fetchRepos(org: string): Promise<RepoEntry[]> {
  return getJson(`/api/github/repos?org=${encodeURIComponent(org)}`)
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

// ---------------------------------------------------------------------------
// apply (clone) com progresso via SSE
// ---------------------------------------------------------------------------
const applyProgress = useSseProgress('/__setup/apply', {
  busyMessage: 'já existe um setup em andamento',
  disconnectMessage: 'conexão com o dev server caiu durante o setup',
})

export const setupApplying = applyProgress.running
export const setupLog = applyProgress.log
export const setupError = applyProgress.error
export const setupDone = applyProgress.done

export function startSetupApply(org: string, repos: string[], opts: { dry?: boolean, remove?: string[] } = {}) {
  const params: Record<string, string> = { org, repos: repos.join(',') }
  if (opts.dry)
    params.dry = '1'
  if (opts.remove?.length)
    params.remove = opts.remove.join(',')
  applyProgress.start(params)
}
