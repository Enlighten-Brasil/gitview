/**
 * Regras canônicas de métricas de PR, compartilhadas pelo painel (github.ts)
 * e pelo comparativo (compareFlow.ts) — UMA fonte para cycle time e para
 * "tem review de outra pessoa não-bot".
 */
import type { PullRequest } from './types'

/** cycle time em horas (criação → merge) */
export function cycleHours(pr: { createdAt: string, mergedAt?: string | null }): number {
  return (new Date(pr.mergedAt ?? '').getTime() - new Date(pr.createdAt).getTime()) / 3_600_000
}

/** existe review de OUTRA pessoa não-bot? Self-review e review de bot não contam */
export function hasExternalReview(pr: PullRequest, isBot: (login: string) => boolean): boolean {
  return pr.reviews.some(r => r.author !== pr.author && !isBot(r.author))
}
