/**
 * Séries dos gráficos do comparativo (issue #302, épica #299) — fatia pura do
 * daily.json para o ECharts: totais por dia da janela e o par A×B alinhado
 * pelo dia RELATIVO (1..N), que é o que permite comparar o "formato" de
 * janelas de tamanhos/datas diferentes. PURO (padrão compare.ts): sem Vue.
 */
import type { CompareWindow, RowPredicate } from './compare'
import type { DailyRow } from './types'
import { inWindow, windowLengthDays } from './compare'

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
  /** commits do dia relativo em A (0 quando A já acabou) */
  a: number
  /** commits do dia relativo em B (0 quando B já acabou) */
  b: number
}

/** YYYY-MM-DD de uma Date UTC */
function formatDay(d: Date): string {
  return d.toISOString().slice(0, 10)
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
    const day = formatDay(cursor)
    out.push({ day, commits: byDay.get(day) ?? 0 })
    cursor = new Date(cursor.getTime() + 864e5)
  }
  return out
}

/**
 * par A×B alinhado pelo dia relativo: o ponto `index` é o i-ésimo dia de cada
 * janela. Janelas de tamanhos diferentes geram a série com o tamanho da maior
 * (o lado menor zera no fim). Vira as duas linhas do gráfico de timeline.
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
    out.push({ index: i + 1, a: sa[i]?.commits ?? 0, b: sb[i]?.commits ?? 0 })
  return out
}
