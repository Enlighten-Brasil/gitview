/**
 * Roteador REST local da v2 (issue #322) — PURO: casa método + caminho contra
 * uma tabela explícita de rotas e devolve `{ status, body }`. Sem node:http,
 * sem Vite: o glue HTTP vive em scripts/api-plugin.ts e os testes exercitam
 * este módulo com fixtures inline.
 *
 * Por que existe: os endpoints `/__*` antigos eram middlewares registrados por
 * PREFIXO no connect — `/__auth/device` já engoliu `/poll` uma vez e a única
 * defesa era a ordem de registro. Aqui o casamento é por SEGMENTO EXATO
 * (contagem de segmentos + `:param`), então `/api/auth/device` nunca casa
 * `/api/auth/device/poll`.
 */

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

/** contexto que o handler recebe — corpo já parseado pelo glue HTTP (null = JSON inválido) */
export interface ApiRequestContext {
  method: HttpMethod
  path: string
  params: Record<string, string>
  query: URLSearchParams
  body: Record<string, unknown> | null
}

export type ApiHandler = (ctx: ApiRequestContext) => Promise<unknown> | unknown

export interface ApiRoute {
  method: HttpMethod
  /** segmentos estáticos ou `:param` (ex.: `/api/repos/:id`) — casamento exato, nunca prefixo */
  path: string
  handler: ApiHandler
  /** status de sucesso (default 200) — 201/202 quando a rota cria/enfileira */
  status?: number
}

export interface ApiResult {
  status: number
  body: unknown
  headers?: Record<string, string>
}

export interface Router {
  handle: (input: {
    method: string
    path: string
    query: URLSearchParams
    body: Record<string, unknown> | null
  }) => Promise<ApiResult>
}

/**
 * Erro HTTP lançado por um handler: vira `{ error: message }` com o status
 * dado. O glue nunca deixa uma exceção escapar (sem unhandled rejection em
 * request de fetch).
 */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** corpo obrigatório: JSON inválido/ausente = 400 (mesmo contrato do `/__setup/refs` antigo) */
export function requireBody(ctx: ApiRequestContext): Record<string, unknown> {
  if (ctx.body === null)
    throw new ApiError(400, 'corpo JSON inválido')
  return ctx.body
}

/** `/a/b/` e `/a/b` são o mesmo caminho; raiz vira `/` */
export function normalizePath(path: string): string {
  if (path.length > 1 && path.endsWith('/'))
    return path.replace(/\/+$/, '') || '/'
  return path
}

/**
 * Casa o padrão com o caminho: segmento a segmento, `:param` captura um
 * segmento (decodificado); contagem de segmentos diferente = sem match.
 * Devolve os params ou null. `decodeURIComponent` inválido (%zz) = sem match
 * (nunca lança — path malformado não pode derrubar o roteador).
 */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const patSegs = normalizePath(pattern).split('/').filter(Boolean)
  const pathSegs = normalizePath(path).split('/').filter(Boolean)
  if (patSegs.length !== pathSegs.length)
    return null
  const params: Record<string, string> = {}
  for (let i = 0; i < patSegs.length; i++) {
    const seg = patSegs[i]
    if (seg.startsWith(':')) {
      try {
        params[seg.slice(1)] = decodeURIComponent(pathSegs[i])
      }
      catch {
        return null
      }
    }
    else if (seg !== pathSegs[i]) {
      return null
    }
  }
  return params
}

export function createRouter(routes: ApiRoute[]): Router {
  return {
    async handle(input) {
      const method = input.method.toUpperCase()
      const path = normalizePath(input.path)
      const matches = routes
        .map(route => ({ route, params: matchPath(route.path, path) }))
        .filter((m): m is { route: ApiRoute, params: Record<string, string> } => m.params !== null)

      if (!matches.length)
        return { status: 404, body: { error: `rota não encontrada: ${method} ${path}` } }

      const allowed = [...new Set(matches.map(m => m.route.method))]
      const hit = matches.find(m => m.route.method === method)
      if (!hit) {
        return {
          status: 405,
          body: { error: `método ${method} não permitido em ${path}` },
          headers: { Allow: allowed.join(', ') },
        }
      }

      const ctx: ApiRequestContext = {
        method: method as HttpMethod,
        path,
        params: hit.params,
        query: input.query,
        body: input.body,
      }
      try {
        const body = await hit.route.handler(ctx)
        return { status: hit.route.status ?? 200, body: body ?? {} }
      }
      catch (err) {
        if (err instanceof ApiError)
          return { status: err.status, body: { error: err.message } }
        return { status: 500, body: { error: String((err as Error)?.message ?? err) } }
      }
    },
  }
}

/**
 * Guarda de origem do middleware `/api`: a API escreve em disco (token, clone,
 * banco) e só pode responder a loopback — Vite escuta em localhost por padrão,
 * mas `--host` exporia a API para a rede. `remoteAddress` do node vem como
 * `127.0.0.1`, `::1` ou o IPv4 mapeado em IPv6 `::ffff:127.0.0.1`.
 */
export function isLoopback(address: string | undefined): boolean {
  if (!address)
    return false
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}
