import type { CompareWindow } from './compare'
/**
 * Modo Comparar do dashboard (issue #314) — o comparativo é um MODO, não uma
 * página: **A = o período atual da sidebar** (nenhum filtro novo para o usuário)
 * e **B = período anterior por default** (ou mesmo período do ano passado, ou
 * custom). O estado reativo fica aqui (padrão filters-core); as janelas
 * derivadas são funções puras, cobertas por teste. Reaproveita o motor
 * compare.ts (janelas A×B sobre daily.json).
 */
import { reactive } from 'vue'
import { dashboardPresetWindow, lastNDaysWindow, previousWindow } from './compare'
import { filters } from './filters-core'

export type ComparePreset = 'previous' | 'lastYear' | 'custom'

/** estado global do modo — painéis leem `active`/`preset`/`custom` */
export const compareMode = reactive({
  active: false,
  preset: 'previous' as ComparePreset,
  /** janela B custom (só quando preset = 'custom') */
  custom: null as CompareWindow | null,
})

/** subconjunto do estado de filtros que define a janela A (facilita o teste) */
export interface PeriodState {
  dateFrom: string | null
  dateTo: string | null
  rangeMonths: number | null
}

/** soma/subtrai meses UTC de um dia canônico (YYYY-MM-DD) */
function shiftMonths(day: string, months: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + months)
  return d.toISOString().slice(0, 10)
}

/**
 * janela A derivada do período atual da sidebar: range custom → from/to;
 * preset mensal → mês do cutoff..hoje (recorte mensal da casa, via
 * dashboardPresetWindow); "Tudo" → últimos 30 dias (comparar tudo × nada
 * não tem utilidade — decisão do /compare).
 */
export function currentWindow(f: PeriodState, today: string): CompareWindow {
  if (f.dateFrom || f.dateTo)
    return { from: f.dateFrom ?? '1970-01-01', to: f.dateTo ?? today }
  if (f.rangeMonths == null)
    return lastNDaysWindow(30, today)
  return dashboardPresetWindow(shiftMonths(today, -f.rangeMonths), today)
}

/** janela A deslocada −1 ano (bissexto clampa: 2024-02-29 → 2023-02-28) */
export function sameWindowLastYear(a: CompareWindow): CompareWindow {
  const shift = (day: string): string => {
    const y = Number(day.slice(0, 4)) - 1
    const m = Number(day.slice(5, 7))
    const d = Math.min(Number(day.slice(8, 10)), new Date(Date.UTC(y, m, 0)).getUTCDate())
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  return { from: shift(a.from), to: shift(a.to) }
}

/**
 * janela B do modo: preset 'previous' → janela anterior de mesmo tamanho;
 * 'lastYear' → mesma janela −1 ano; 'custom' → a janela escolhida no picker
 * (fallback para 'previous' enquanto não houver escolha).
 */
export function windowB(a: CompareWindow, preset: ComparePreset, custom?: CompareWindow | null): CompareWindow {
  if (preset === 'lastYear')
    return sameWindowLastYear(a)
  if (preset === 'custom' && custom)
    return custom
  return previousWindow(a)
}

/** janela A atual (cola store: lê filters + today já resolvido pelo chamador) */
export function currentWindowNow(today: string): CompareWindow {
  return currentWindow(filters, today)
}
