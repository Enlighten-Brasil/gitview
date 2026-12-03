/**
 * Vocabulário de query do /compare (issue #303) — janelas A/B na URL com
 * parâmetros próprios (aFrom/aTo/bFrom/bTo), o mesmo espírito do
 * report-query.ts: leitura sanitizada (só datas válidas, from ≤ to) e
 * escrita minimal (só o que difere do default). PURO e testado.
 */
import type { CompareWindow } from './compare'
import { windowLengthDays } from './compare'

export interface CompareQueryState {
  a: CompareWindow
  b: CompareWindow
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** janela válida da query: datas no formato e from ≤ to */
function windowOf(q: Record<string, unknown>, fromKey: string, toKey: string): CompareWindow | null {
  const from = q[fromKey]
  const to = q[toKey]
  if (typeof from !== 'string' || typeof to !== 'string')
    return null
  if (!DATE_RE.test(from) || !DATE_RE.test(to))
    return null
  return windowLengthDays({ from, to }) > 0 ? { from, to } : null
}

/**
 * estado das janelas vindas da URL — null quando a query está ausente ou
 * inválida (a página cai no default). Estado completo ou nada: meia janela
 * não vale (evita misturar default com resto de link antigo).
 */
export function compareQueryOf(q: Record<string, unknown>): CompareQueryState | null {
  const a = windowOf(q, 'aFrom', 'aTo')
  const b = windowOf(q, 'bFrom', 'bTo')
  return a && b ? { a, b } : null
}

/** params da URL das janelas (completos — o par sempre viaja junto) */
export function compareQueryForStorage(state: CompareQueryState): Record<string, string> {
  return {
    aFrom: state.a.from,
    aTo: state.a.to,
    bFrom: state.b.from,
    bTo: state.b.to,
  }
}
