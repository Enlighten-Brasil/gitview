/**
 * Séries dos gráficos do comparativo (issue #302, épica #299) — fatia pura do
 * daily.json para o ECharts: totais por dia da janela e o par A×B alinhado
 * pelo dia RELATIVO (1..N), que é o que permite comparar o "formato" de
 * janelas de tamanhos/datas diferentes. PURO (padrão compare.ts): sem Vue.
 */
import type { CompareWindow, RowPredicate } from './compare'
import type { DailyRow } from './types'
import { inWindow, windowLengthDays } from './compare'
import { ymd } from './date'

/** ponto da série diária de uma janela */
export interface DayPoint {
  /** dia (YYYY-MM-DD) */
  day: string
  commits: number
}

/** par A×B alinhado pelo dia relativo da janela (1 = primeiro dia de cada) */
export interface RelativePoint {
  /** dia relativo (1..max(len(A), len(B))) */
  index: number
  /** commits do dia relativo em A; null depois do fim de A (lacuna, não zero) */
  a: number | null
  /** commits do dia relativo em B; null depois do fim de B (lacuna, não zero) */
  b: number | null
}

/**
 * commits por dia de uma janela — dias do CALENDÁRIO da janela, inclusive os
 * sem commit (0). Sem isso o gráfico "encolheria" meses vazios e a linha
 * fingiria uma continuidade que não existe.
 */
export function dailyCommits(
  rows: readonly DailyRow[],
  w: CompareWindow,
  pred?: RowPredicate,
): DayPoint[] {
  const byDay = new Map<string, number>()
  for (const r of rows) {
    if (!inWindow(r.day, w) || (pred && !pred(r)))
      continue
    byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.commits)
  }
  const out: DayPoint[] = []
  const len = windowLengthDays(w)
  let cursor = new Date(`${w.from}T00:00:00Z`)
  for (let i = 0; i < len; i++) {
    const day = ymd(cursor)
    out.push({ day, commits: byDay.get(day) ?? 0 })
    cursor = new Date(cursor.getTime() + 864e5)
  }
  return out
}

/**
 * par A×B alinhado pelo dia relativo: o ponto `index` é o i-ésimo dia de cada
 * janela. Janelas de tamanhos diferentes geram a série com o tamanho da maior
 * (o lado menor usa null no fim para o ECharts abrir uma lacuna, não marcar 0).
 * Vira as duas linhas do gráfico de timeline.
 */
export function relativeCommits(
  rows: readonly DailyRow[],
  a: CompareWindow,
  b: CompareWindow,
  pred?: RowPredicate,
): RelativePoint[] {
  const sa = dailyCommits(rows, a, pred)
  const sb = dailyCommits(rows, b, pred)
  const n = Math.max(sa.length, sb.length)
  const out: RelativePoint[] = []
  for (let i = 0; i < n; i++)
    out.push({ index: i + 1, a: sa[i]?.commits ?? null, b: sb[i]?.commits ?? null })
  return out
}

/**
 * par A×B por SEMANA RELATIVA (dias 0–6 = semana 1, 7–13 = semana 2, …) de
 * cada janela. É a forma do painel original (barras por semana) com as duas
 * janelas lado a lado — comparação direta, sem trocar a identidade do gráfico
 * por linhas diárias sobrepostas (que liam mal como comparação).
 */
export function relativeWeeklyCommits(
  rows: readonly DailyRow[],
  a: CompareWindow,
  b: CompareWindow,
  pred?: RowPredicate,
): RelativePoint[] {
  const sa = dailyCommits(rows, a, pred)
  const sb = dailyCommits(rows, b, pred)
  const n = Math.ceil(Math.max(sa.length, sb.length) / 7)
  const out: RelativePoint[] = []
  for (let w = 0; w < n; w++) {
    const sum = (s: DayPoint[]): number =>
      s.slice(w * 7, w * 7 + 7).reduce((acc, d) => acc + d.commits, 0)
    out.push({ index: w + 1, a: sum(sa), b: sum(sb) })
  }
  return out
}
