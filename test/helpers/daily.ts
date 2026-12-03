import type { DailyRow } from '../../src/types'

/** linha rápida: dia + autor + repo + contagens (scope omitido = prod) */
export function dailyRow(partial: Partial<DailyRow> & Pick<DailyRow, 'day'>): DailyRow {
  return {
    repo: 'api',
    author: 'Ana',
    commits: 1,
    additions: 0,
    deletions: 0,
    weekend: 0,
    night: 0,
    ...partial,
  }
}
