/**
 * Plugin Vite (apenas dev) que expõe a API REST local em `/api/*` (issue #322).
 *
 * Glue mínimo: lê corpo JSON, monta `URLSearchParams` e delega ao roteador
 * puro (`scripts/lib/api/router.ts`). Só loopback (a API escreve em disco —
 * `--host` não pode expor token/clone/banco para a rede) e só existe no dev
 * server: no build estático o endpoint não existe.
 *
 * As rotas de auth/status vêm de `scripts/lib/api/auth-routes.ts`; os plugins
 * antigos (`setup-plugin.ts`, `collect-plugin.ts`) seguem com o resto dos
 * endpoints até as issues filhas da v2 (#323+).
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import type { AuthRoutesDeps, RepoRefs } from './lib/api/auth-routes'
import type { ApiRoute } from './lib/api/router'
import { Buffer } from 'node:buffer'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { authRoutes } from './lib/api/auth-routes'
import { createRouter, isLoopback } from './lib/api/router'
import { loadConfig, rootDir, saveConfig } from './lib/config'
import { currentUser, devicePoll, deviceStart, getToken } from './lib/github'
import { displayRefName, resolveIntegRefsAsync, resolveProdRefAsync } from './lib/refs'
import { discoverRepos, resolveReposRootSafe } from './lib/repos'

/**
 * Cache por processo da resolução de refs: o hint spawna git por repo (~0,5 s
 * em Windows), então `/api/status?refs=1` só recalcula quando reposRoot, o
 * conjunto de repos ou os valores configurados mudam. Movido de
 * `setup-plugin.ts` junto com o endpoint.
 */
let refsCache: { key: string, resolved: RepoRefs[] } | null = null

/**
 * Resolução async (#134): spawn streaming por repo — o event loop do dev
 * server fica livre durante a 1ª resolução. Sequencial de propósito: preserva
 * a ordem dos warns entre repos.
 */
async function resolveAllRefs(): Promise<RepoRefs[]> {
  const config = loadConfig()
  const reposRoot = resolveReposRootSafe(config)
  if (!reposRoot)
    return []
  const repos = discoverRepos(reposRoot)
  const key = JSON.stringify([reposRoot, repos.map(r => r.name), config.productionRef ?? '', config.integrationRefs ?? []])
  if (refsCache?.key === key)
    return refsCache.resolved
  const explicit = displayRefName(config.productionRef?.trim() || '')
  const resolved: RepoRefs[] = []
  for (const r of repos) {
    try {
      // #141: o resolvedor devolve a forma resolvível (pode ser longa); o hint
      // de /settings é exibição — segue com nome curto via displayRefName
      const production = displayRefName(await resolveProdRefAsync(r.path, config.productionRef))
      resolved.push({
        name: r.name,
        production,
        integration: (await resolveIntegRefsAsync(r.path, config.integrationRefs)).map(displayRefName),
        productionFallback: !!explicit && explicit !== production,
      })
    }
    catch (err) {
      // repo sem ref de produção resolvível é erro no seam — vira linha com error, não 500
      resolved.push({ name: r.name, production: null, integration: [], productionFallback: false, error: String((err as Error).message ?? err) })
    }
  }
  refsCache = { key, resolved }
  return resolved
}

const authDeps: AuthRoutesDeps = {
  getConfig: loadConfig,
  auth: getToken,
  getUser: currentUser,
  startDevice: deviceStart,
  pollDevice: devicePoll,
  saveConfig,
  reposRoot: config => resolveReposRootSafe(config),
  discover: root => discoverRepos(root),
  hasData: () => existsSync(join(rootDir, 'public', 'data', 'stats.json')),
  resolvedRefs: resolveAllRefs,
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf-8') || '{}')
        // corpo que não é um objeto JSON (`[]`, `"x"`, `42`) é inválido para a API
        resolve(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null)
      }
      catch {
        // corpo ilegível/inválido: null (nunca {} — {} passaria o sanitize como "config vazia")
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

function send(res: ServerResponse, status: number, body: unknown, headers?: Record<string, string>): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  })
  res.end(JSON.stringify(body))
}

/** rotas da v2 — cada issue filha (#323 repos, #325 jobs, #328 settings) acrescenta as suas aqui */
function apiRoutes(): ApiRoute[] {
  return [...authRoutes(authDeps)]
}

export function apiPlugin(): Plugin {
  const router = createRouter(apiRoutes())
  return {
    name: 'gitview-api',
    apply: 'serve',
    configureServer(server) {
      // middleware de mount em '/api': o connect remove o prefixo do req.url,
      // então o caminho DENTRO do handler é '/status', '/repos/x?y=1'… — o
      // roteador recebe o caminho completo ('/api/...') reconstruído abaixo
      server.middlewares.use('/api', async (req, res) => {
        if (!isLoopback(req.socket.remoteAddress)) {
          send(res, 403, { error: 'a API local só responde a loopback' })
          return
        }
        const method = (req.method ?? 'GET').toUpperCase()
        if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
          send(res, 405, { error: `método ${method} não suportado` }, { Allow: 'GET, POST, PATCH, PUT, DELETE' })
          return
        }
        const url = new URL(`/api${req.url ?? '/'}`, 'http://localhost')
        let body: Record<string, unknown> | null = null
        if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
          body = await readBody(req)
          if (body === null) {
            send(res, 400, { error: 'corpo JSON inválido' })
            return
          }
        }
        const result = await router.handle({ method, path: url.pathname, query: url.searchParams, body })
        send(res, result.status, result.body, result.headers)
      })
    },
  }
}
