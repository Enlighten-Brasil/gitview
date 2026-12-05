/**
 * Motor puro do comparativo entre duas janelas (issue #300, épica #299) —
 * recebe as linhas do daily.json (dia-preciso, histórico completo, issue
 * #175) e devolve as métricas de cada janela + deltas A×B. PURO: sem Vue, sem
 * estado reativo, importável por node (padrão overview.ts/weeklyWinners.ts);
 * a UI injeta os predicados de seleção (repo/autor/bots/workScope) do
 * dashboard — nada de filtro duplicado aqui.
 *
 * Semântica: A = janela base (em geral a atual), B = janela comparada (em
 * geral a anterior). `delta` = A − B e `pct` = delta ÷ B, com `pct: null`
 * quando B = 0 (a UI troca o % por rótulo absoluto — nada de divisão por
 * zero nem "∞%"; B = 0 com A > 0 é variação nova, não infinita).
 *
 * Dias no formato "YYYY-MM-DD" (fuso canônico do daily.json) — comparação
 * lexicográfica é segura para ISO. Janelas inclusivas nas duas pontas; linhas
 * em janelas sobrepostas contam nas DUAS janelas (decisão: sobreposição é
 * legítima — "jan × jan do ano passado" nunca sobrepõe, mas janelas ad hoc
 * podem).
 */
import type { DailyRow } from './types'
import { FALLBACK_TZ, ymd, ymdIn } from './date'

/** janela de dias inclusiva [from, to], YYYY-MM-DD */
export interface CompareWindow {
  from: string
  to: string
}

/** métricas cruas de uma janela + a taxa derivada commits/dia ativo */
export interface WindowMetrics {
  commits: number
  additions: number
  deletions: number
  /** dias distintos com ≥1 commit (0 quando não há commits) */
  activeDays: number
  /** autores distintos com ≥1 commit */
  authors: number
  /** repos distintos com ≥1 commit */
  repos: number
  /** commits de sábado/domingo (soma dos `weekend` do daily.json) */
  weekend: number
  /** commits de madrugada (soma dos `night` do daily.json) */
  night: number
  /** commits ÷ dias ativos (0 sem dias ativos) */
  commitsPerActiveDay: number
  /** weekend ÷ commits (0 sem commits) — a #301 compara TAXAS, não contagens */
  weekendShare: number
  /** night ÷ commits (0 sem commits) */
  nightShare: number
}

export type MetricKey = keyof WindowMetrics

/** delta de uma métrica entre as janelas; pct null quando B = 0 */
export interface MetricDelta {
  a: number
  b: number
  delta: number
  pct: number | null
}

/** comparação por entidade (autor ou repo) — os 4 acumuladores por linha */
export interface EntityCompare {
  /** nome do autor ou do repo */
  key: string
  commits: MetricDelta
  additions: MetricDelta
  deletions: MetricDelta
  activeDays: MetricDelta
}

export interface CompareResult {
  a: WindowMetrics
  b: WindowMetrics
  /** delta de todas as métricas de WindowMetrics */
  deltas: Record<MetricKey, MetricDelta>
  /** por autor — ordenado por delta de commits desc, key asc (determinístico) */
  byAuthor: EntityCompare[]
  /** por repo — mesma ordenação */
  byRepo: EntityCompare[]
}

/** predicado de seleção de linha (repo/autor/bots/workScope — injetado pela UI) */
export type RowPredicate = (row: DailyRow) => boolean

const DAY_MS = 864e5

/** parse "YYYY-MM-DD" → Date UTC (null fora do formato) */
function parseDay(day: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
    return null
  const d = new Date(`${day}T00:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day ? null : d
}

/**
 * "hoje" canônico em YYYY-MM-DD — o INSTANTE `now` visto no fuso canônico dos
 * dados (issue #308, mesma convenção do quickRange): entre 21h e 23h59 em
 * São Paulo o dia UTC já virou, mas os buckets do daily.json ainda estão no
 * dia anterior. `tz` vem de date.ts#dataTimezone (metadado do coletor).
 */
export function todayYmd(now: Date = new Date(), tz: string = FALLBACK_TZ): string {
  return ymdIn(tz, now)
}

/** recorte herdado da sidebar: agregados mensais incluem o mês inteiro do cutoff */
export function dashboardPresetWindow(cutoffDay: string, today: string): CompareWindow {
  return { from: `${cutoffDay.slice(0, 7)}-01`, to: today }
}

/**
 * tamanho da janela em dias calendário, inclusivo nas duas pontas
 * (2026-01-01..2026-01-01 = 1 dia). 0 quando `to < from` ou formato inválido.
 */
export function windowLengthDays(w: CompareWindow): number {
  const from = parseDay(w.from)
  const to = parseDay(w.to)
  if (!from || !to)
    return 0
  const n = Math.floor((to.getTime() - from.getTime()) / DAY_MS) + 1
  return n > 0 ? n : 0
}

/**
 * janela anterior equivalente — mesma extensão em dias, terminando no dia
 * anterior ao início de `w`. Generaliza uma janela anterior de N dias; NÃO é
 * o deslocamento por meses de calendário do previousTotals (para pares de
 * calendário — mês/trimestre/ano — use os helpers de preset abaixo). Janela
 * vazia/inválida devolve ela mesma.
 */
export function previousWindow(w: CompareWindow): CompareWindow {
  const len = windowLengthDays(w)
  const from = parseDay(w.from)
  if (!len || !from)
    return { ...w }
  const prevTo = new Date(from.getTime() - DAY_MS)
  const prevFrom = new Date(prevTo.getTime() - (len - 1) * DAY_MS)
  return { from: ymd(prevFrom), to: ymd(prevTo) }
}

/** `day` dentro da janela (inclusivo; false para dia fora do formato) */
export function inWindow(day: string, w: CompareWindow): boolean {
  return day >= w.from && day <= w.to && /^\d{4}-\d{2}-\d{2}$/.test(day)
}

/** delta A×B com pct null quando B = 0 (sem divisão por zero) */
export function metricDelta(a: number, b: number): MetricDelta {
  return { a, b, delta: a - b, pct: b !== 0 ? (a - b) / b : null }
}

/** métricas cruas de uma janela (linhas já selecionáveis; predicado opcional) */
export function metricsForWindow(
  rows: readonly DailyRow[],
  w: CompareWindow,
  pred?: RowPredicate,
): WindowMetrics {
  let commits = 0
  let additions = 0
  let deletions = 0
  let weekend = 0
  let night = 0
  const days = new Set<string>()
  const authors = new Set<string>()
  const repos = new Set<string>()
  for (const r of rows) {
    if (!inWindow(r.day, w) || (pred && !pred(r)))
      continue
    commits += r.commits
    additions += r.additions
    deletions += r.deletions
    weekend += r.weekend
    night += r.night
    days.add(r.day)
    authors.add(r.author)
    repos.add(r.repo)
  }
  return {
    commits,
    additions,
    deletions,
    activeDays: days.size,
    authors: authors.size,
    repos: repos.size,
    weekend,
    night,
    commitsPerActiveDay: days.size > 0 ? commits / days.size : 0,
    weekendShare: commits > 0 ? weekend / commits : 0,
    nightShare: commits > 0 ? night / commits : 0,
  }
}

interface EntityAccumulator {
  commits: number
  additions: number
  deletions: number
  days: Set<string>
}

/** acumuladores por entidade (autor ou repo) numa janela */
function accumulateBy(
  rows: readonly DailyRow[],
  w: CompareWindow,
  pred: RowPredicate | undefined,
  keyFn: (r: DailyRow) => string,
): Map<string, EntityAccumulator> {
  const map = new Map<string, EntityAccumulator>()
  for (const r of rows) {
    if (!inWindow(r.day, w) || (pred && !pred(r)))
      continue
    const k = keyFn(r)
    let acc = map.get(k)
    if (!acc) {
      acc = { commits: 0, additions: 0, deletions: 0, days: new Set<string>() }
      map.set(k, acc)
    }
    acc.commits += r.commits
    acc.additions += r.additions
    acc.deletions += r.deletions
    acc.days.add(r.day)
  }
  return map
}

/** funde os acumuladores A/B por entidade em EntityCompare[] ordenado */
function mergeBy(
  aMap: Map<string, EntityAccumulator>,
  bMap: Map<string, EntityAccumulator>,
): EntityCompare[] {
  const keys = new Set([...aMap.keys(), ...bMap.keys()])
  const out: EntityCompare[] = []
  for (const key of keys) {
    const a = aMap.get(key)
    const b = bMap.get(key)
    out.push({
      key,
      commits: metricDelta(a?.commits ?? 0, b?.commits ?? 0),
      additions: metricDelta(a?.additions ?? 0, b?.additions ?? 0),
      deletions: metricDelta(a?.deletions ?? 0, b?.deletions ?? 0),
      activeDays: metricDelta(a?.days.size ?? 0, b?.days.size ?? 0),
    })
  }
  // ordenação determinística: maior evolução de commits primeiro, nome no desempate
  return out.sort((x, y) => y.commits.delta - x.commits.delta || x.key.localeCompare(y.key))
}

/** janela dos últimos `n` dias terminando em `today` (YYYY-MM-DD), inclusiva */
export function lastNDaysWindow(n: number, today: string): CompareWindow {
  const end = parseDay(today)
  if (!end || n < 1)
    return { from: today, to: today }
  const start = new Date(end.getTime() - (n - 1) * DAY_MS)
  return { from: ymd(start), to: today }
}

/** par A/B com B = janela anterior equivalente de A (default do comparativo) */
export function pairFromWindow(a: CompareWindow): { a: CompareWindow, b: CompareWindow } {
  return { a: { ...a }, b: previousWindow(a) }
}

// Pares de preset do comparativo (issue #301): recortes de calendário, com o
// mês anterior inteiro em vez de uma janela genérica de N dias. Aritmética UTC
// sobre `today` (YYYY-MM-DD) evita conversões de fuso.

/** "YYYY-MM-DD" dos componentes UTC (sem round-trip por fuso) */
function ymdOf(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** último dia do mês `m` (1-12) do ano `y` — bissexto incluso (Date.UTC day 0) */
function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** mês corrente até hoje (01/mês .. hoje) */
export function monthToDateWindow(today: string): CompareWindow {
  return { from: `${today.slice(0, 7)}-01`, to: today }
}

/** mês calendário anterior COMPLETO — janeiro recua pra dezembro do ano anterior */
export function previousCalendarMonthWindow(today: string): CompareWindow {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const py = m === 1 ? y - 1 : y
  const pm = m === 1 ? 12 : m - 1
  return { from: ymdOf(py, pm, 1), to: ymdOf(py, pm, lastDayOfMonth(py, pm)) }
}

const MONTHS_PER_QUARTER = 3

/** trimestre calendário corrente até hoje (01 do trimestre .. hoje) */
export function quarterToDateWindow(today: string): CompareWindow {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  const startMonth = Math.floor((m - 1) / MONTHS_PER_QUARTER) * MONTHS_PER_QUARTER + 1
  return { from: ymdOf(y, startMonth, 1), to: today }
}

/** trimestre calendário anterior COMPLETO — Q1 recua pro Q4 do ano anterior */
export function previousCalendarQuarterWindow(today: string): CompareWindow {
  const year = Number(today.slice(0, 4))
  const month = Number(today.slice(5, 7))
  const currentQuarterIndex = Math.floor((month - 1) / MONTHS_PER_QUARTER) // 0-3
  const previousYear = currentQuarterIndex === 0 ? year - 1 : year
  const previousQuarterIndex = currentQuarterIndex === 0 ? 3 : currentQuarterIndex - 1
  const startMonth = previousQuarterIndex * MONTHS_PER_QUARTER + 1
  const endMonth = startMonth + MONTHS_PER_QUARTER - 1
  return { from: ymdOf(previousYear, startMonth, 1), to: ymdOf(previousYear, endMonth, lastDayOfMonth(previousYear, endMonth)) }
}

/** ano corrente até hoje (01/01 .. hoje) */
export function ytdWindow(today: string): CompareWindow {
  return { from: `${today.slice(0, 4)}-01-01`, to: today }
}

/**
 * mesmo período do ano passado — 01/01 do ano anterior .. hoje menos 1 ano.
 * 29/fev só existe em bissexto: o fim CLAMPA pro último dia válido do mês no
 * ano-alvo (2028-02-29 → 2027-02-28), o começo é sempre 01/01.
 */
export function samePeriodLastYearWindow(today: string): CompareWindow {
  const y = Number(today.slice(0, 4)) - 1
  const m = Number(today.slice(5, 7))
  const d = Math.min(Number(today.slice(8, 10)), lastDayOfMonth(y, m))
  return { from: ymdOf(y, 1, 1), to: ymdOf(y, m, d) }
}

export type ComparePresetId = 'd30' | 'month' | 'quarter' | 'ytd'

/** par A/B de um preset de calendário (ou do par de dias 'd30') */
export function presetPair(id: ComparePresetId, today: string): { a: CompareWindow, b: CompareWindow } {
  if (id === 'month')
    return { a: monthToDateWindow(today), b: previousCalendarMonthWindow(today) }
  if (id === 'quarter')
    return { a: quarterToDateWindow(today), b: previousCalendarQuarterWindow(today) }
  if (id === 'ytd')
    return { a: ytdWindow(today), b: samePeriodLastYearWindow(today) }
  return pairFromWindow(lastNDaysWindow(30, today))
}

/**
 * compara duas janelas: métricas A/B, deltas de todas as métricas e a
 * decomposição por autor e por repo. Janelas sobrepostas contam nas duas.
 */
export function compareWindows(
  rows: readonly DailyRow[],
  a: CompareWindow,
  b: CompareWindow,
  pred?: RowPredicate,
): CompareResult {
  const metricsA = metricsForWindow(rows, a, pred)
  const metricsB = metricsForWindow(rows, b, pred)
  const deltas = {} as Record<MetricKey, MetricDelta>
  for (const key of Object.keys(metricsA) as MetricKey[])
    deltas[key] = metricDelta(metricsA[key], metricsB[key])
  return {
    a: metricsA,
    b: metricsB,
    deltas,
    byAuthor: mergeBy(accumulateBy(rows, a, pred, r => r.author), accumulateBy(rows, b, pred, r => r.author)),
    byRepo: mergeBy(accumulateBy(rows, a, pred, r => r.repo), accumulateBy(rows, b, pred, r => r.repo)),
  }
}
