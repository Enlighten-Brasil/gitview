/**
 * Lógica pura da página `/repos` (issue #326) — extraída do `.vue` para
 * teste unitário (o template não é testável no ambiente node).
 */
export interface OrgLike { login: string, personal?: boolean }
export interface RepoOptionLike { name: string, archived: boolean }

/**
 * Valor de API de uma org: o usuário pessoal vira `@user` (o endpoint
 * `/api/github/repos` espera assim para listar os repos do próprio login).
 */
export function orgValue(o: OrgLike): string {
  return o.personal ? '@user' : o.login
}

/** rótulo de exibição da org no select (marca a pessoal) */
export function orgLabel(o: OrgLike): string {
  return o.personal ? `${o.login} (pessoal)` : o.login
}

/**
 * Repos oferecidos no modal "adicionar repositório": esconde os já
 * registrados (case-insensitive) e filtra pela busca (substring do nome).
 */
export function addMatches(options: RepoOptionLike[], registered: string[], query: string): RepoOptionLike[] {
  const known = new Set(registered.map(r => r.toLowerCase()))
  const q = query.trim().toLowerCase()
  return options
    .filter(o => !known.has(o.name.toLowerCase()))
    .filter(o => !q || o.name.toLowerCase().includes(q))
}

/** resumo textual das refs do repo (prod / integração) para a linha da tabela */
export function refsSummary(refs: { production?: string, integration?: string[] }): string {
  const prod = refs.production || '—'
  const int = refs.integration?.length ? refs.integration.join(',') : '—'
  return `prod ${prod} · int ${int}`
}
