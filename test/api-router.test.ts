import { describe, expect, it } from 'vitest'
import { ApiError, createRouter, isLoopback, matchPath, normalizePath, requireBody } from '../scripts/lib/api/router'

/**
 * Roteador REST local (#322): casamento por SEGMENTO EXATO (nunca prefixo —
 * foi a classe do bug `/__auth/device` engolindo `/poll`), 404/405 com Allow,
 * erro de handler virando `{ error }`, e a guarda de loopback do middleware.
 */

function makeRouter() {
  return createRouter([
    { method: 'GET', path: '/api/status', handler: () => ({ ok: true }) },
    { method: 'GET', path: '/api/auth/device', handler: () => ({ step: 'start' }) },
    { method: 'POST', path: '/api/auth/device/poll', handler: ({ body }) => ({ code: body?.deviceCode }) },
    { method: 'GET', path: '/api/repos/:id', handler: ({ params }) => ({ id: params.id }) },
    { method: 'DELETE', path: '/api/repos/:id', handler: () => ({ deleted: true }), status: 202 },
  ])
}

function call(r: ReturnType<typeof makeRouter>, method: string, path: string, body: Record<string, unknown> | null = null) {
  return r.handle({ method, path, query: new URLSearchParams(), body })
}

describe('normalizePath', () => {
  it('remove barra final e preserva a raiz', () => {
    expect(normalizePath('/api/status/')).toBe('/api/status')
    expect(normalizePath('/api/status')).toBe('/api/status')
    expect(normalizePath('/')).toBe('/')
    expect(normalizePath('///')).toBe('/')
  })
})

describe('matchPath', () => {
  it('casa estático e captura :param', () => {
    expect(matchPath('/api/repos/:id', '/api/repos/en-space')).toEqual({ id: 'en-space' })
    expect(matchPath('/api/status', '/api/status')).toEqual({})
  })

  it('contagem de segmentos diferente nunca casa (sem prefixo)', () => {
    // o bug do connect: '/__auth/device' engolia '/__auth/device/poll'
    expect(matchPath('/api/auth/device', '/api/auth/device/poll')).toBeNull()
    expect(matchPath('/api/auth/device/poll', '/api/auth/device')).toBeNull()
    expect(matchPath('/api/status', '/api/status/extra')).toBeNull()
  })

  it('param decodifica %XX e %zz inválido vira sem-match em vez de exceção', () => {
    expect(matchPath('/api/repos/:id', '/api/repos/en%20space')).toEqual({ id: 'en space' })
    expect(matchPath('/api/repos/:id', '/api/repos/%zz')).toBeNull()
  })
})

describe('createRouter', () => {
  it('rota desconhecida → 404 com mensagem', async () => {
    const res = await call(makeRouter(), 'GET', '/api/nada')
    expect(res.status).toBe(404)
    expect((res.body as { error: string }).error).toContain('GET /api/nada')
  })

  it('método errado → 405 com Allow listando os métodos do caminho', async () => {
    const res = await call(makeRouter(), 'PUT', '/api/status')
    expect(res.status).toBe(405)
    expect(res.headers).toEqual({ Allow: 'GET' })
  })

  it('casa por método + caminho e devolve o status da rota (202 do DELETE)', async () => {
    const r = makeRouter()
    expect(await call(r, 'GET', '/api/status')).toEqual({ status: 200, body: { ok: true } })
    expect(await call(r, 'POST', '/api/auth/device/poll', { deviceCode: 'abc' })).toEqual({ status: 200, body: { code: 'abc' } })
    expect(await call(r, 'DELETE', '/api/repos/en-admin')).toEqual({ status: 202, body: { deleted: true } })
  })

  it('status 405 escolhe Allow do MESMO caminho, não de outros', async () => {
    const res = await call(makeRouter(), 'GET', '/api/auth/device/poll')
    expect(res.status).toBe(405)
    expect(res.headers).toEqual({ Allow: 'POST' })
  })

  it('apiError do handler vira status + { error }; exceção comum vira 500 com a mensagem', async () => {
    const r = createRouter([
      { method: 'GET', path: '/api/400', handler: () => { throw new ApiError(409, 'conflito') } },
      { method: 'GET', path: '/api/boom', handler: () => { throw new Error('explodiu') } },
      { method: 'GET', path: '/api/handlers', handler: () => {}, status: 204 },
      { method: 'GET', path: '/api/undef', handler: () => undefined },
    ])
    expect(await call(r, 'GET', '/api/400')).toEqual({ status: 409, body: { error: 'conflito' } })
    expect(await call(r, 'GET', '/api/boom')).toEqual({ status: 500, body: { error: 'explodiu' } })
    expect(await call(r, 'GET', '/api/handlers')).toEqual({ status: 204, body: {} })
    expect(await call(r, 'GET', '/api/undef')).toEqual({ status: 200, body: {} })
  })

  it('rejeição assíncrona do handler não escapa do handle', async () => {
    const r = createRouter([
      { method: 'GET', path: '/api/async', handler: async () => { throw new ApiError(403, 'negado') } },
    ])
    expect(await call(r, 'GET', '/api/async')).toEqual({ status: 403, body: { error: 'negado' } })
  })
})

describe('requireBody', () => {
  it('corpo null (JSON inválido) → 400', () => {
    expect(() => requireBody({ method: 'POST', path: '/x', params: {}, query: new URLSearchParams(), body: null }))
      .toThrowError('corpo JSON inválido')
  })

  it('corpo objeto passa', () => {
    const body = { token: 'x' }
    expect(requireBody({ method: 'POST', path: '/x', params: {}, query: new URLSearchParams(), body })).toBe(body)
  })
})

describe('isLoopback', () => {
  it('aceita 127.0.0.1, ::1 e o IPv4 mapeado em IPv6; nega o resto', () => {
    expect(isLoopback('127.0.0.1')).toBe(true)
    expect(isLoopback('::1')).toBe(true)
    expect(isLoopback('::ffff:127.0.0.1')).toBe(true)
    expect(isLoopback('192.168.0.10')).toBe(false)
    expect(isLoopback('::ffff:10.0.0.1')).toBe(false)
    expect(isLoopback(undefined)).toBe(false)
  })
})
