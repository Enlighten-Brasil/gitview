/**
 * Métricas de fluxo por janela do comparativo (issue #302, épica #299) — PRs,
 * releases e mix de tipos. PURO (padrão compare.ts): recebe as linhas do
 * github.json/releases.json e devolve as métricas de cada janela, com a
 * MESMA semântica da casa (github.ts): cycle time em horas (criação → merge,
 * mediana) e "merge sem review" = sem review de outra pessoa não-bot.
 *
 * Caveat do dado: o github.json cobre ~400d de PRs mergeados (janela do
 * coletor) — janelas mais antigas que isso comparam zeros. Tipos de commit
 * vêm agregados por MÊS (monthlyTypes) — meses que tocam a janela entram
 * inteiros; a UI rotula a limitação.
 */
import type { CompareWindow, MetricDelta } from './compare'
import type { MonthlyTypeRow, PullRequest, ReleaseTag } from './types'
import { inWindow, metricDelta } from './compare'

/** predicado de seleção de PR (repo/autor/bots — injetado pela UI) */
export type PrPredicate = (pr: PullRequest) => boolean

/** detector de bot dos reviews (ghIsBot na UI) — review de bot não conta como review */
export type BotPredicate = (login: string) => boolean

/** métricas de PR de uma janela */
export interface PrMetrics {
  /** PRs mergeados com mergedAt dentro da janela */
  merged: number
  /** PRs criados (createdAt) dentro da janela */
  opened: number
  /** mediana do cycle time em horas das merges da janela (null sem merges) */
  cycleMedianHours: number | null
  /** reviews submetidas (submittedAt) dentro da janela */
  reviews: number
  /** merges sem review de outra pessoa não-bot (regra do github.ts) */
  mergedWithoutReview: number
}

/** métricas de release de uma janela */
export interface ReleaseMetrics {
  /** tags de release (fora prerelease) com date dentro da janela */
  releases: number
  /** dias médios entre releases consecutivas da janela (null com <2) */
  cadenceDays: number | null
}

export interface FlowCompare {
  a: PrMetrics
  b: PrMetrics
  /** delta de cada métrica de PR (cycle usa 0 quando null — a UI mostra "—") */
  deltas: Record<keyof PrMetrics, MetricDelta>
  releases: { a: ReleaseMetrics, b: ReleaseMetrics }
  /** mix de commits por tipo das janelas (chaves = tipos) */
  types: { key: string, a: number, b: number }[]
}

/** mediana de uma lista (null vazia) — mesmo cálculo do github.ts */
function median(xs: number[]): number | null {
  if (xs.length === 0)
    return null
  const s = [...xs].sort((x, y) => x - y)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** dia (YYYY-MM-DD) de um instante ISO — sem round-trip de fuso */
function dayOf(iso: string): string {
  return iso.slice(0, 10)
}

/** cycle time em horas (criação → merge) — regra do github.ts */
function cycleHours(pr: PullRequest): number {
  return (new Date(pr.mergedAt ?? '').getTime() - new Date(pr.createdAt).getTime()) / 3_600_000
}

/** métricas de PR de uma janela (linhas cruas; predicado opcional) */
export function prsForWindow(
  prs: readonly PullRequest[],
  w: CompareWindow,
  pred?: PrPredicate,
  isBot: BotPredicate = () => false,
): PrMetrics {
  let merged = 0
  let opened = 0
  let reviews = 0
  let mergedWithoutReview = 0
  const cycles: number[] = []
  for (const pr of prs) {
    if (pred && !pred(pr))
      continue
    if (pr.state === 'MERGED' && pr.mergedAt && inWindow(dayOf(pr.mergedAt), w)) {
      merged++
      cycles.push(cycleHours(pr))
      // sem review de OUTRA pessoa não-bot — mesma regra do github.ts
      if (!pr.reviews.some(r => r.author !== pr.author && !isBot(r.author)))
        mergedWithoutReview++
    }
    if (inWindow(dayOf(pr.createdAt), w))
      opened++
    for (const r of pr.reviews) {
      if (inWindow(dayOf(r.submittedAt), w))
        reviews++
    }
  }
  return { merged, opened, cycleMedianHours: median(cycles), reviews, mergedWithoutReview }
}

/** métricas de release de uma janela — prerelease fica de fora (cadência de produção) */
export function releasesForWindow(tags: readonly ReleaseTag[], w: CompareWindow): ReleaseMetrics {
  const days = tags
    .filter(tag => !tag.prerelease && inWindow(dayOf(tag.date), w))
    .map(tag => dayOf(tag.date))
    .sort()
  let cadenceDays: number | null = null
  if (days.length >= 2) {
    let sum = 0
    for (let i = 1; i < days.length; i++)
      sum += (new Date(`${days[i]}T00:00:00Z`).getTime() - new Date(`${days[i - 1]}T00:00:00Z`).getTime()) / 864e5
    cadenceDays = sum / (days.length - 1)
  }
  return { releases: days.length, cadenceDays }
}

/**
 * mix de commits por tipo das janelas — monthlyTypes é agregado por MÊS:
 * meses que tocam a janela (chave entre from..to em YYYY-MM) entram inteiros.
 * Chaves = união dos tipos das duas janelas, ordem por volume A desc.
 */
export function typeMix(
  rows: readonly MonthlyTypeRow[],
  a: CompareWindow,
  b: CompareWindow,
): { key: string, a: number, b: number }[] {
  const sum = new Map<string, { a: number, b: number }>()
  for (const r of rows) {
    const inA = r.month >= a.from.slice(0, 7) && r.month <= a.to.slice(0, 7)
    const inB = r.month >= b.from.slice(0, 7) && r.month <= b.to.slice(0, 7)
    if (!inA && !inB)
      continue
    const acc = sum.get(r.type) ?? { a: 0, b: 0 }
    if (inA)
      acc.a += r.commits
    if (inB)
      acc.b += r.commits
    sum.set(r.type, acc)
  }
  return [...sum.entries()]
    .map(([key, v]) => ({ key, ...v }))
    .sort((x, y) => y.a - x.a || x.key.localeCompare(y.key))
}

/** compara o fluxo entre duas janelas: PRs, releases e mix de tipos */
export function compareFlow(
  prs: readonly PullRequest[],
  tags: readonly ReleaseTag[],
  types: readonly MonthlyTypeRow[],
  a: CompareWindow,
  b: CompareWindow,
  pred?: PrPredicate,
  isBot?: BotPredicate,
): FlowCompare {
  const ma = prsForWindow(prs, a, pred, isBot)
  const mb = prsForWindow(prs, b, pred, isBot)
  const deltas = {} as Record<keyof PrMetrics, MetricDelta>
  for (const key of Object.keys(ma) as (keyof PrMetrics)[])
    deltas[key] = metricDelta(ma[key] ?? 0, mb[key] ?? 0)
  return {
    a: ma,
    b: mb,
    deltas,
    releases: { a: releasesForWindow(tags, a), b: releasesForWindow(tags, b) },
    types: typeMix(types, a, b),
  }
}
