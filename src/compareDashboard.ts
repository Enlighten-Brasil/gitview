/**
 * Projeção reativa ÚNICA do modo Comparar (cleanup da revisão sistêmica):
 * antes, SummaryCards/DevTable/RepoTable/CommitsTimeline repetiam watch de
 * loadDaily, derivação A/B, predicado e compareWindows. Aqui ficam a carga
 * sob demanda, as janelas, o predicado diário e o resultado compartilhado.
 */
import type { CompareWindow } from './compare'
import type { DailyRow } from './types'
import { computed, watch } from 'vue'
import { compareWindows, todayYmd } from './compare'
import { compareMode, currentWindowNow, windowB } from './compare-mode'
import { authorSelected, daily, isBot, loadDaily, repoSelected, scopeMatches } from './data'

// uma única ativação/carga por sessão — os painéis não têm mais watchers próprios
watch(() => compareMode.active, (v) => {
  if (v)
    void loadDaily()
}, { immediate: true })

/** janelas A/B atuais (A = período da sidebar; B = preset/custom do modo) */
export const compareAB = computed<{ a: CompareWindow, b: CompareWindow }>(() => {
  const a = currentWindowNow(todayYmd())
  return { a, b: windowB(a, compareMode.preset, compareMode.custom) }
})

/**
 * predicado diário do comparativo. Default = recorte global do dashboard; no
 * perfil (/devs/:name), o autor do perfil substitui a seleção global — a rota
 * intencionalmente não expõe os filtros globais de autor.
 */
export function dailyRowPredicate(author?: string): (r: DailyRow) => boolean {
  if (author)
    return r => r.author === author && scopeMatches(r)
  return r => repoSelected(r.repo) && authorSelected(r.author, isBot(r.author)) && scopeMatches(r)
}

/** resultado do motor sobre daily.json (null com modo desligado ou sem daily) */
export const compareResult = computed(() => {
  if (!compareMode.active || !daily.value)
    return null
  const { a, b } = compareAB.value
  return { a, b, cmp: compareWindows(daily.value, a, b, dailyRowPredicate()) }
})
