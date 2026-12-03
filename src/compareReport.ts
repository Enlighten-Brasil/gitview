/**
 * Relatório markdown do comparativo (issue #303) — o mesmo texto sai no
 * clipboard/.md (useMarkdownExport) e no PDF nativo (usePdfExport →
 * buildReportPdf). PURO: recebe os resultados já calculados + rótulos
 * resolvidos (t() no caller — idioma do relatório é o da UI, como o resto).
 */
import type { CompareResult, MetricDelta } from './compare'
import type { FlowCompare } from './compareFlow'

export interface CompareReportLabels {
  title: string
  windows: string
  windowA: string
  windowB: string
  metrics: string
  flow: string
  authors: string
  repos: string
  /** rótulos das métricas de commits (mesma ordem de CompareCards) */
  metric: Record<string, string>
  /** rótulos das métricas de fluxo */
  prMerged: string
  prOpened: string
  prCycle: string
  prReviews: string
  prNoReview: string
  releaseCount: string
  releaseCadence: string
  entityDev: string
  entityRepo: string
  colMetric: string
  colA: string
  colB: string
  colDelta: string
  colPct: string
  /** "novo" quando B não tem contagem */
  newLabel: string
  /** notas de limitação do dado */
  caveatPr: string
  caveatTypes: string
}

export interface CompareReportInput {
  a: { from: string, to: string }
  b: { from: string, to: string }
  result: CompareResult
  flow: FlowCompare | null
  labels: CompareReportLabels
}

/** célula de delta/pct — pct null vira o rótulo de "novo" quando A > 0 */
function pctCell(d: MetricDelta, newLabel: string): string {
  if (d.pct != null) {
    const pct = Math.round(d.pct * 100)
    return `${pct > 0 ? '+' : ''}${pct}%`
  }
  return d.a > 0 ? newLabel : '—'
}

function deltaCell(d: MetricDelta): string {
  return `${d.delta > 0 ? '+' : ''}${d.delta}`
}

function table(header: string[], rows: string[][]): string {
  const head = `| ${header.join(' | ')} |`
  const sep = `|${header.map(h => (h.length > 2 && Number.isNaN(Number(h)) ? '---' : '--:')).join('|')}|`
  const body = rows.map(r => `| ${r.join(' | ')} |`).join('\n')
  return `${head}\n${sep}\n${body}`
}

export function buildCompareReport(input: CompareReportInput): { title: string, markdown: string } {
  const { a, b, result, flow, labels } = input
  const title = `${labels.title} · ${a.from} × ${b.from}`
  const md: string[] = [`# ${title}`, '']
  md.push(`**${labels.windowA}:** ${a.from} – ${a.to} · **${labels.windowB}:** ${b.from} – ${b.to}`, '')

  // resumo — métricas de commits na ordem dos cards
  md.push(`## ${labels.metrics}`, '')
  const order = ['commits', 'additions', 'deletions', 'activeDays', 'commitsPerActiveDay', 'authors', 'repos', 'weekendShare', 'nightShare']
  md.push(table(
    [labels.colMetric, labels.colA, labels.colB, labels.colDelta, labels.colPct],
    order.map((k) => {
      const d = result.deltas[k as keyof typeof result.deltas]
      return [labels.metric[k] ?? k, String(d.a), String(d.b), deltaCell(d), pctCell(d, labels.newLabel)]
    }),
  ), '')

  // fluxo — PRs e releases (só quando o github.json carregou)
  if (flow) {
    md.push(`## ${labels.flow}`, '')
    const relDelta = (k: 'releases' | 'cadenceDays'): MetricDelta => {
      const va = k === 'releases' ? flow.releases.a.releases : flow.releases.a.cadenceDays
      const vb = k === 'releases' ? flow.releases.b.releases : flow.releases.b.cadenceDays
      return { a: va ?? 0, b: vb ?? 0, delta: (va ?? 0) - (vb ?? 0), pct: vb ? ((va ?? 0) - vb) / vb : null }
    }
    const rows: string[][] = [
      [labels.prMerged, String(flow.a.merged), String(flow.b.merged), deltaCell(flow.deltas.merged), pctCell(flow.deltas.merged, labels.newLabel)],
      [labels.prOpened, String(flow.a.opened), String(flow.b.opened), deltaCell(flow.deltas.opened), pctCell(flow.deltas.opened, labels.newLabel)],
      [labels.prCycle, String(flow.a.cycleMedianHours ?? '—'), String(flow.b.cycleMedianHours ?? '—'), deltaCell(flow.deltas.cycleMedianHours), pctCell(flow.deltas.cycleMedianHours, labels.newLabel)],
      [labels.prReviews, String(flow.a.reviews), String(flow.b.reviews), deltaCell(flow.deltas.reviews), pctCell(flow.deltas.reviews, labels.newLabel)],
      [labels.prNoReview, String(flow.a.mergedWithoutReview), String(flow.b.mergedWithoutReview), deltaCell(flow.deltas.mergedWithoutReview), pctCell(flow.deltas.mergedWithoutReview, labels.newLabel)],
    ]
    const rc = relDelta('releases')
    const rcd = relDelta('cadenceDays')
    rows.push([labels.releaseCount, String(flow.releases.a.releases), String(flow.releases.b.releases), deltaCell(rc), pctCell(rc, labels.newLabel)])
    rows.push([labels.releaseCadence, String(flow.releases.a.cadenceDays ?? '—'), String(flow.releases.b.cadenceDays ?? '—'), deltaCell(rcd), pctCell(rcd, labels.newLabel)])
    md.push(table([labels.colMetric, labels.colA, labels.colB, labels.colDelta, labels.colPct], rows), '')
    md.push(`> ${labels.caveatPr}`, '')
    md.push(`> ${labels.caveatTypes}`, '')
  }

  // evolução por dev e por repo
  const entityTable = (titleKey: string, entityLabel: string, rows: CompareResult['byAuthor']) => {
    md.push(`## ${titleKey}`, '')
    md.push(table(
      [entityLabel, labels.colA, labels.colB, labels.colDelta, labels.colPct],
      rows.map(r => [r.key, String(r.commits.a), String(r.commits.b), deltaCell(r.commits), pctCell(r.commits, labels.newLabel)]),
    ), '')
  }
  entityTable(labels.authors, labels.entityDev, result.byAuthor)
  entityTable(labels.repos, labels.entityRepo, result.byRepo)

  return { title, markdown: md.join('\n').trim() }
}
