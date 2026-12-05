/**
 * Aritmética de semana ISO (issue #41) — funções puras, sem dependência do
 * store. Antes viviam no meio do data.ts junto do store de filtros e das
 * agregações de negócio. Chaves no formato "YYYY-Www" (segunda a domingo).
 */

/** chave ISO "YYYY-Www" (segunda a domingo) — usada também pelo resumo semanal */
export function isoWeekKey(d: Date): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const dayNum = (date.getUTCDay() + 6) % 7
  date.setUTCDate(date.getUTCDate() - dayNum + 3)
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4))
  const fday = (firstThursday.getUTCDay() + 6) % 7
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fday + 3)
  const week = 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 864e5))
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

/** segunda UTC da semana ISO "YYYY-Www" (inverso de isoWeekKey; null se o formato não bate) */
export function isoWeekMonday(key: string): Date | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(key)
  if (!m)
    return null
  const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4))
  const dayNum = (jan4.getUTCDay() + 6) % 7 // 0 = segunda
  const monday = new Date(jan4)
  monday.setUTCDate(jan4.getUTCDate() - dayNum + (Number(m[2]) - 1) * 7)
  return monday
}

/**
 * chave da semana ISO `n` semanas calendário antes de `key` — aritmética pura
 * (não depende de a semana ter dados). Usada por janelas de baseline: semanas
 * vazias contam como 0 em vez de esticar a janela além das N calendárias.
 */
export function isoWeekKeyBefore(key: string, n: number): string | null {
  const monday = isoWeekMonday(key)
  if (!monday)
    return null
  monday.setUTCDate(monday.getUTCDate() - n * 7)
  return isoWeekKey(monday)
}

/** chaves das últimas `n` semanas ISO (a partir de hoje) — janelas fixas de ritmo/burnout */
export function lastNWeekKeys(n: number): string[] {
  const keys: string[] = []
  const d = new Date()
  for (let i = n - 1; i >= 0; i--) {
    const back = new Date(d)
    back.setDate(back.getDate() - i * 7)
    keys.push(isoWeekKey(back))
  }
  return [...new Set(keys)]
}

/**
 * Atalhos de período curto da sidebar (7 dias · semana atual · semana
 * passada) — materializados como range custom (from/to) para reaproveitar a
 * URL, o cutoff e os predicados. Janela em aritmética UTC (componentes de
 * data), coerente com isoWeekKey/lastNWeekKeys — as janelas fixas já operam
 * assim.
 */
export type QuickRange = 'd7' | 'thisWeek' | 'lastWeek'

export const QUICK_RANGES: readonly QuickRange[] = ['d7', 'thisWeek', 'lastWeek']

/** YYYY-MM-DD a partir dos componentes UTC de uma data (aritmética de janelas) */
export function ymd(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/**
 * Fuso canônico dos dados (issue #308): os buckets de daily.json/stats.json
 * são calculados em GITVIEW_TIMEZONE (coletor), mas a UI derivava "hoje" pelos
 * componentes UTC — entre 21h e 23h59 em São Paulo o dia já era o UTC
 * seguinte e as janelas deslocavam 1 dia. Agora "hoje" vem do INSTANTE no
 * fuso canônico publicado em stats.json (`timezone`), com fallback explícito
 * para payloads antigos sem o metadado: o default do coletor (São Paulo).
 */
export const FALLBACK_TZ = 'America/Sao_Paulo'

/** fuso canônico dos dados: metadado do coletor válido, senão o fallback explícito */
export function dataTimezone(meta?: string | null): string {
  if (meta) {
    try {
      // valida o nome IANA sem efeito colateral (payload pode ser editado à mão)
      new Intl.DateTimeFormat('en-CA', { timeZone: meta }).resolvedOptions()
      return meta
    }
    catch {
      // nome inválido cai no fallback, nunca estoura na UI
    }
  }
  return FALLBACK_TZ
}

/** YYYY-MM-DD do instante `now` no fuso `tz` (Intl — sem aritmética de fuso) */
export function ymdIn(tz: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now)
}

/** YYYY-MM-DD ± n dias (aritmética UTC da string canônica — sem fuso) */
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** janela {from, to} (YYYY-MM-DD) de um atalho — 'd7' = hoje-6..hoje; semanas = seg..dom */
export function quickRange(kind: QuickRange, now: Date = new Date(), tz: string = FALLBACK_TZ): { from: string, to: string } {
  // "hoje" no fuso canônico dos dados (issue #308) — a aritmética seguinte é
  // de dia-calendário sobre a string canônica, sem mais conversões de fuso
  const today = ymdIn(tz, now)
  if (kind === 'd7')
    return { from: addDays(today, -6), to: today }
  // meio-dia UTC ancora a semana ISO sem cair no dia vizinho em nenhum fuso
  const key = isoWeekKey(new Date(`${today}T12:00:00Z`))
  const base = kind === 'lastWeek' ? isoWeekKeyBefore(key, 1) : key
  const monday = base ? isoWeekMonday(base) : null
  if (!monday) // não deve acontecer — isoWeekKey sempre gera chave válida
    return { from: today, to: today }
  const sunday = new Date(monday)
  sunday.setUTCDate(monday.getUTCDate() + 6)
  return { from: monday.toISOString().slice(0, 10), to: sunday.toISOString().slice(0, 10) }
}
