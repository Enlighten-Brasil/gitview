import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MANAGED_REPOS_DIR } from '../scripts/lib/repos'
import { addRepo, parseFullName, patchRepo, readRegistry, removeRepo, repoRegistryPath, sanitizeExcludePaths, sanitizeRepoId, sanitizeRepoRefs, seedRegistry, writeRegistry } from '../scripts/lib/repos-registry'

/**
 * Registro `Repo` (#323): persistência em data/repos.json, seed dos clones
 * existentes, sanitização de entrada e CRUD puro. Tudo com tmpdir — sem tocar
 * no data/ real.
 */

const dirs: string[] = []
function tempFile(name = 'repos.json'): string {
  const dir = mkdtempSync(join(tmpdir(), 'gitview-reg-'))
  dirs.push(dir)
  return join(dir, name)
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('sanitizeRepoId', () => {
  it('aceita nome de pasta normal e faz trim', () => {
    expect(sanitizeRepoId('  demo-api  ')).toBe('demo-api')
    expect(sanitizeRepoId('my.repo_1')).toBe('my.repo_1')
  })

  it('recusa vazio, barra, traversal e nome longo', () => {
    for (const bad of ['', '   ', '../x', 'a/b', 'a\\b', '.', '..', 'x'.repeat(101), 42, null])
      expect(() => sanitizeRepoId(bad), String(bad)).toThrow()
  })
})

describe('parseFullName', () => {
  it('aceita owner/repo, URL https e sufixo .git', () => {
    expect(parseFullName('acme/demo-api')).toEqual({ owner: 'acme', name: 'demo-api', fullName: 'acme/demo-api' })
    expect(parseFullName('https://github.com/acme/demo-api.git')).toEqual({ owner: 'acme', name: 'demo-api', fullName: 'acme/demo-api' })
    expect(parseFullName('https://github.com/acme/demo-api')).toMatchObject({ fullName: 'acme/demo-api' })
  })

  it('recusa o que não é owner/repo', () => {
    for (const bad of ['', 'demo-api', 'a/b/c', 'acme/', '/repo', 'acme/..', 'http://gitlab.com/a/b', 42, null])
      expect(parseFullName(bad), String(bad)).toBeNull()
  })
})

describe('sanitizeRepoRefs', () => {
  it('normaliza refs e descarta as vazias', () => {
    expect(sanitizeRepoRefs({ production: ' main ', integration: ['develop', ' ', 'staging'] }))
      .toEqual({ production: 'main', integration: ['develop', 'staging'] })
    expect(sanitizeRepoRefs({ production: '', integration: [] })).toEqual({})
    expect(sanitizeRepoRefs(null)).toEqual({})
  })

  it('aceita integration como CSV e deduplica', () => {
    expect(sanitizeRepoRefs({ integration: 'develop,develop,staging' })).toEqual({ integration: ['develop', 'staging'] })
  })

  it('recusa ref com espaço/aspa e tipo errado', () => {
    expect(() => sanitizeRepoRefs({ production: 'bad ref' })).toThrow()
    expect(() => sanitizeRepoRefs({ integration: 42 })).toThrow()
    expect(() => sanitizeRepoRefs([])).toThrow()
  })
})

describe('sanitizeExcludePaths', () => {
  it('lista/CSV → array limpo; vazio → undefined', () => {
    expect(sanitizeExcludePaths([' dist/** ', ''])).toEqual(['dist/**'])
    expect(sanitizeExcludePaths('a/**,b/**')).toEqual(['a/**', 'b/**'])
    expect(sanitizeExcludePaths([])).toBeUndefined()
    expect(sanitizeExcludePaths(null)).toBeUndefined()
    expect(() => sanitizeExcludePaths(42)).toThrow()
  })
})

describe('store em disco', () => {
  it('arquivo ausente = registro vazio; ida e volta preserva os repos', () => {
    const file = tempFile()
    expect(readRegistry(file)).toEqual({ version: 1, repos: [] })
    const reg = { version: 1 as const, repos: [{ id: 'demo-api', fullName: 'acme/demo-api', path: join(MANAGED_REPOS_DIR, 'demo-api'), source: 'managed' as const, refs: { production: 'main' } }] }
    writeRegistry(file, reg)
    expect(readRegistry(file)).toEqual(reg)
  })

  it('jSON corrompido ou shape errado lança', () => {
    const file = tempFile()
    writeFileSync(file, '{oops')
    expect(() => readRegistry(file)).toThrow()
    writeFileSync(file, JSON.stringify({ version: 1, repos: 'x' }))
    expect(() => readRegistry(file)).toThrow()
  })

  it('seed adiciona os clones descobertos sem sobrescrever entrada existente', () => {
    const existing = { version: 1 as const, repos: [{ id: 'demo-api', fullName: 'acme/demo-api', path: join(MANAGED_REPOS_DIR, 'demo-api'), source: 'managed' as const, refs: { production: 'main' } }] }
    const seeded = seedRegistry(existing, [
      { name: 'demo-api', path: join(MANAGED_REPOS_DIR, 'demo-api') },
      { name: 'demo-web', path: join(MANAGED_REPOS_DIR, 'demo-web') },
      { name: 'outside', path: 'C:/elsewhere/outside' },
    ])
    expect(seeded.repos.map(r => r.id)).toEqual(['demo-api', 'demo-web', 'outside'])
    // a entrada existente fica intacta (refs do usuário)
    expect(seeded.repos[0].refs).toEqual({ production: 'main' })
    expect(seeded.repos[1].source).toBe('managed')
    expect(seeded.repos[2].source).toBe('external')
  })

  it('seed é idempotente e deduplica por case', () => {
    const first = seedRegistry({ version: 1, repos: [] }, [{ name: 'demo-api', path: '/x/demo-api' }, { name: 'Demo-API', path: '/x/Demo-API' }])
    expect(first.repos).toHaveLength(1)
    const second = seedRegistry(first, [{ name: 'demo-api', path: '/x/demo-api' }])
    expect(second.repos).toHaveLength(1)
  })
})

describe('cRUD puro', () => {
  it('addRepo recusa id duplicado por case', () => {
    const repo = { id: 'demo-api', fullName: null, path: '/x/demo-api', source: 'managed' as const, refs: {} }
    const reg = addRepo({ version: 1, repos: [] }, repo)
    expect(() => addRepo(reg, { ...repo, id: 'DEMO-API' })).toThrow('já registrado')
  })

  it('removeRepo devolve o removido ou null sem alterar o registro', () => {
    const repo = { id: 'demo-api', fullName: null, path: '/x/demo-api', source: 'managed' as const, refs: {} }
    const reg = { version: 1 as const, repos: [repo] }
    const { registry, removed } = removeRepo(reg, 'demo-api')
    expect(registry.repos).toEqual([])
    expect(removed).toBe(repo)
    expect(removeRepo(reg, 'nada').removed).toBeNull()
  })

  it('patchRepo aplica refs/excludePaths sem mutar o registro original', () => {
    const repo = { id: 'demo-api', fullName: null, path: '/x', source: 'managed' as const, refs: {} }
    const reg = { version: 1 as const, repos: [repo] }
    const out = patchRepo(reg, 'demo-api', { refs: { production: 'main' }, excludePaths: ['dist/**'] })
    expect(out.repo.refs).toEqual({ production: 'main' })
    expect(out.repo.excludePaths).toEqual(['dist/**'])
    expect(reg.repos[0].refs).toEqual({})
    // null/[] limpa excludePaths
    expect(patchRepo(out.registry, 'demo-api', { excludePaths: null }).repo.excludePaths).toBeUndefined()
  })

  it('patchRepo em id inexistente lança', () => {
    expect(() => patchRepo({ version: 1, repos: [] }, 'x', { refs: {} })).toThrow('não encontrado')
  })

  it('repoRegistryPath aponta para data/repos.json', () => {
    expect(repoRegistryPath.replaceAll('\\', '/')).toMatch(/\/data\/repos\.json$/)
  })

  it('writeRegistry grava JSON com newline final', () => {
    const file = tempFile()
    writeRegistry(file, { version: 1, repos: [] })
    expect(readFileSync(file, 'utf-8').endsWith('\n')).toBe(true)
  })
})

describe('limpeza de dados', () => {
  it('protege o registro de repos da limpeza; o resto de data/ é regenerável', async () => {
    const { isProtectedDataEntry } = await import('../scripts/lib/clean')
    expect(isProtectedDataEntry('repos.json')).toBe(true)
    expect(isProtectedDataEntry('settings.json')).toBe(true)
    expect(isProtectedDataEntry('gitview.db')).toBe(false)
    expect(isProtectedDataEntry('repos')).toBe(false)
    expect(isProtectedDataEntry('logs')).toBe(false)
  })
})
