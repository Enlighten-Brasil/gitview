/**
 * Settings globais (issue #328) — a config de máquina que NÃO é segredo nem
 * ambiente: timezone, janela do grafo, dias de branch pousada, exclusões,
 * bots, org e client id do GitHub. Persistida em `data/settings.json`
 * (gitignored, dado de gestão como `repos.json` — `cleanLocalData` não apaga).
 *
 * Precedência efetiva (ver `loadConfig` em `./config.ts`):
 *   shell (GITVIEW_*)  >  settings.json  >  .env legado (aviso único)  >  default
 *
 * Módulo PURO para os testes usarem tmpdir: o caminho do arquivo é parâmetro.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface Settings {
  /** fuso canônico dos buckets de tempo (IANA); default America/Sao_Paulo */
  timezone?: string
  /** commits por repo na janela de topologia dos graph-*.json; inteiro > 0 */
  graphWindow?: number
  /** dias sem atividade para branch com aheadProd=0 virar "pousada"; inteiro >= 0 */
  branchStaleDays?: number
  /** globs extras de exclusão nas métricas de linhas (SOMA à lista default) */
  excludePaths?: string[]
  /** nomes exatos de branch de bot (extras ao BOT_BRANCH_RE) */
  botBranches?: string[]
  /** nomes canônicos de bot no git (além do padrão `[bot]`) */
  bots?: string[]
  /** logins de bot no GitHub (soma à lista default) */
  githubBots?: string[]
  /** org do GitHub — default do picker de repos e da importação de times */
  githubOrg?: string
  /** client_id público do OAuth/GitHub App — habilita o device flow */
  githubClientId?: string
}

export interface SettingsFile extends Settings {
  version: 1
}

export const SETTINGS_VERSION = 1

/** chaves do .env que viraram LEGADO quando migraram para settings.json (ou por repo) */
export const LEGACY_ENV_KEYS = ['GITVIEW_DEFAULT_REPOS', 'GITVIEW_PRODUCTION_REF', 'GITVIEW_INTEGRATION_REFS'] as const

/** chaves do .env que ainda têm homônimo em settings (lidas como fallback legado) */
const SETTINGS_FROM_ENV: Record<string, keyof Settings> = {
  GITVIEW_TIMEZONE: 'timezone',
  GITVIEW_GRAPH_WINDOW: 'graphWindow',
  GITVIEW_BRANCH_STALE_DAYS: 'branchStaleDays',
  GITVIEW_EXCLUDE_PATHS: 'excludePaths',
  GITVIEW_BOT_BRANCHES: 'botBranches',
  GITVIEW_GITHUB_ORG: 'githubOrg',
  GITVIEW_GITHUB_CLIENT_ID: 'githubClientId',
}

/** defaults efetivos (espelham os defaults dos coletores) */
export const SETTINGS_DEFAULTS = {
  timezone: 'America/Sao_Paulo',
  graphWindow: 1000,
  branchStaleDays: 30,
  excludePaths: [] as string[],
  botBranches: [] as string[],
  bots: [] as string[],
  githubBots: [] as string[],
  githubOrg: '' as string,
  githubClientId: '' as string,
}

export function emptySettings(): SettingsFile {
  return { version: SETTINGS_VERSION }
}

function isValidTimezone(tz: string): boolean {
  try {
    // construtor lança RangeError para fuso inválido — o valor não é usado
    const _fmt = new Intl.DateTimeFormat(undefined, { timeZone: tz })
    void _fmt
    return true
  }
  catch {
    return false
  }
}

function toStringList(value: unknown, field: string, max = 200): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : null
  if (!list)
    throw new Error(`${field} deve ser uma lista (ou CSV)`)
  const out: string[] = []
  for (const item of list) {
    if (typeof item !== 'string')
      throw new Error(`${field}: itens devem ser strings`)
    const s = item.trim()
    if (s)
      out.push(s)
  }
  return [...new Set(out)].slice(0, max)
}

/**
 * Sanitiza um patch de settings (o que veio do PATCH /api/settings). Cada
 * campo presente é validado; `null` LIMPA o campo (volta ao default). Campo
 * desconhecido é erro (pega typo do cliente). Campo ausente não mexe.
 */
export function sanitizeSettingsPatch(input: unknown): Settings {
  if (input == null || typeof input !== 'object' || Array.isArray(input))
    throw new Error('corpo deve ser um objeto de settings')
  const raw = input as Record<string, unknown>
  const out: Settings = {}
  for (const [field, value] of Object.entries(raw)) {
    if (value === undefined)
      continue
    const clear = value === null
    switch (field) {
      case 'timezone': {
        if (clear)
          break
        if (typeof value !== 'string' || !isValidTimezone(value.trim()))
          throw new Error(`timezone inválido: "${String(value)}" — use um nome IANA (ex.: America/Sao_Paulo)`)
        out.timezone = value.trim()
        break
      }
      case 'graphWindow': {
        if (clear)
          break
        const n = typeof value === 'number' ? value : Number(String(value).trim())
        if (!Number.isInteger(n) || n <= 0)
          throw new Error(`graphWindow inválido: "${String(value)}" — esperado inteiro > 0`)
        out.graphWindow = n
        break
      }
      case 'branchStaleDays': {
        if (clear)
          break
        const n = typeof value === 'number' ? value : Number(String(value).trim())
        if (!Number.isInteger(n) || n < 0)
          throw new Error(`branchStaleDays inválido: "${String(value)}" — esperado inteiro >= 0`)
        out.branchStaleDays = n
        break
      }
      case 'excludePaths': {
        if (clear)
          break
        out.excludePaths = toStringList(value, 'excludePaths', 100)
        break
      }
      case 'botBranches': {
        if (clear)
          break
        out.botBranches = toStringList(value, 'botBranches', 100)
        break
      }
      case 'bots': {
        if (clear)
          break
        out.bots = toStringList(value, 'bots', 100)
        break
      }
      case 'githubBots': {
        if (clear)
          break
        const list = toStringList(value, 'githubBots', 100)
        for (const login of list) {
          if (!/^[\w-]+$/.test(login))
            throw new Error(`githubBots: login inválido "${login}"`)
        }
        out.githubBots = list
        break
      }
      case 'githubOrg': {
        if (clear)
          break
        const s = String(value).trim()
        if (s && !/^[\w-]+$/.test(s))
          throw new Error(`githubOrg inválido: "${s}"`)
        out.githubOrg = s
        break
      }
      case 'githubClientId': {
        if (clear)
          break
        const s = String(value).trim()
        if (s && !/^[\w.-]+$/.test(s))
          throw new Error(`githubClientId inválido: "${s}"`)
        out.githubClientId = s
        break
      }
      default:
        throw new Error(`campo de settings desconhecido: "${field}"`)
    }
  }
  return out
}

/**
 * Aplica o patch sobre o settings atual: valor definido substitui; `null` no
 * patch REMOVE a chave (ela some do arquivo e volta ao default). Devolve um
 * objeto novo (não muta o atual).
 */
export function applySettingsPatch(current: Settings | SettingsFile, patch: Settings, cleared: string[] = []): SettingsFile {
  const { version: _drop, ...rest } = current as SettingsFile
  const next: Settings = { ...rest }
  for (const [k, v] of Object.entries(patch))
    (next as Record<string, unknown>)[k] = v
  for (const k of cleared)
    delete (next as Record<string, unknown>)[k]
  return { version: SETTINGS_VERSION, ...next }
}

/** lê settings.json (ausente → vazio; inválido → erro nomeado) */
export function readSettings(path: string): SettingsFile {
  if (!existsSync(path))
    return emptySettings()
  const raw = JSON.parse(readFileSync(path, 'utf-8')) as Partial<SettingsFile>
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('data/settings.json inválido: esperado um objeto')
  const { version: _v, ...rest } = raw
  return { version: SETTINGS_VERSION, ...rest }
}

export function writeSettings(settings: SettingsFile, path: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(settings, null, 2)}\n`)
}

/** chaves que o patch pediu para limpar (valor null) — evita perder a intenção no sanitize */
export function clearedFields(input: unknown): string[] {
  if (input == null || typeof input !== 'object' || Array.isArray(input))
    return []
  return Object.entries(input as Record<string, unknown>).filter(([, v]) => v === null).map(([k]) => k)
}

/** chaves legadas do .env presentes (para o aviso único e para a UI) */
export function legacyEnvPresent(envFile: Record<string, string | undefined>): string[] {
  return LEGACY_ENV_KEYS.filter(k => !!envFile[k]?.trim())
}

/** chaves de settings que ainda estão no .env (fallback legado) */
export function settingsKeysInEnv(envFile: Record<string, string | undefined>): string[] {
  return Object.keys(SETTINGS_FROM_ENV).filter(k => !!envFile[k]?.trim())
}
