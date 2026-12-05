/**
 * Evolução temporal por dev ou time (commits por semana/mês) — fatia pura e
 * testável do gráfico de linhas. Responde diretamente "quem subiu/caiu ao
 * longo do período" sem cruzar tabelas e heatmaps soltos.
 */
export interface EvolutionRow {
  /** semana ISO (2026-W48) ou mês (2026-11) */
  period: string
  author: string
  commits: number
}

export interface EvolutionSeries {
  name: string
  /** commits por período, alinhado a `periods` (0 quando não há commit) */
  values: number[]
  total: number
}

export interface EvolutionData {
  periods: string[]
  series: EvolutionSeries[]
  /** entidades com commit no período (antes do corte topN) */
  totalEntities: number
}

export interface EvolutionOptions {
  entity?: 'dev' | 'team'
  /** quantas linhas mostrar (ranking por total de commits no período) */
  topN?: number
  /** dev → times; necessário no modo 'team'. Dev sem time não entra. */
  teamByAuthor?: ReadonlyMap<string, readonly string[]>
}

/**
 * Agrega commits por período × entidade, ordena o ranking pelo total e devolve
 * as top N séries alinhadas ao calendário do período. No modo time, o commit
 * de um dev conta para CADA time do qual ele é membro (visão por equipe).
 */
export function buildEvolution(rows: readonly EvolutionRow[], opts: EvolutionOptions = {}): EvolutionData {
  const entity = opts.entity ?? 'dev'
  const topN = Math.max(1, opts.topN ?? 5)
  const periods = [...new Set(rows.map(r => r.period))].sort()
  const index = new Map(periods.map((p, i) => [p, i]))
  const byEntity = new Map<string, number[]>()

  for (const r of rows) {
    const i = index.get(r.period)
    if (i == null)
      continue
    const names = entity === 'dev'
      ? [r.author]
      : (opts.teamByAuthor?.get(r.author) ?? [])
    for (const name of names) {
      const values = byEntity.get(name) ?? Array.from({ length: periods.length }).fill(0) as number[]
      values[i] += r.commits
      byEntity.set(name, values)
    }
  }

  const ranked = [...byEntity.entries()]
    .map(([name, values]) => ({ name, values, total: values.reduce((s, v) => s + v, 0) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))

  return {
    periods,
    series: ranked.slice(0, topN),
    totalEntities: ranked.length,
  }
}
