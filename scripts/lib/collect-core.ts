/**
 * Núcleo de agregação do coletor de commits (issue #324) — o que antes vivia
 * dentro do `collect.ts` (script que auto-executa main() no import e por isso
 * não era testável em node) separado em funções puras.
 *
 * `aggregateCommits(rows, opts)` recebe as linhas do banco (a MESMA consulta
 * `SELECT … FROM commits ORDER BY date ASC` do collect.ts) e devolve os quatro
 * artefatos derivados do banco, com a codificação omit-prod (issue #119) e os
 * buckets no fuso canônico (issue #8):
 *   - stats.json (agregados + eixos byScope do perAuthor, issue #152)
 *   - daily.json (dia-preciso, issue #175)
 *   - report-commits.json (histórico classificado completo, issue #287)
 *   - commits.json (últimos 100 por autor — a amostra legada)
 *
 * O corte de 24 meses do heatmap é PARÂMETRO (`heatmapCutoff`): antes era
 * `new Date()` dentro do passe de agregação — cada repo composto em um dia
 * diferente via um corte diferente (medido: 25 meses no arquivo real, 5571 de
 * 10827 linhas). O compose fixa o mês de corte no início da rodada.
 */
import type { CommitRow, DailyRow, PerAuthorScopeAxis, ReportCommitRow, Stats } from '../../src/types'
import { getOrCreate } from '../../src/collections'
import { compareReportCommitRows } from '../../src/report-commits'

export interface Canon { y: number, m: number, d: number, h: number, weekday: number }

const pad2 = (n: number) => String(n).padStart(2, '0')

/**
 * Fuso canônico (issue #8): TODOS os buckets (dia/mês/ISO-semana/fim de
 * semana/madrugada/heatmap) são calculados em GITVIEW_TIMEZONE, nunca no
 * relógio da máquina que coleta — o mesmo banco produz os mesmos buckets em
 * qualquer máquina. Default: o fuso do time (São Paulo); UTC não modela a
 * "madrugada/fd" de ninguém na prática.
 */
export function validateTimezone(tz: string | undefined, warn: (msg: string) => void = console.warn): string {
  const candidate = tz ?? 'America/Sao_Paulo'
  try {
    // construído e lido (não só new) — valida o nome IANA sem efeito colateral
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate }).resolvedOptions()
    return candidate
  }
  catch {
    warn(`! GITVIEW_TIMEZONE inválido ("${candidate}") — caindo para America/Sao_Paulo`)
    return 'America/Sao_Paulo'
  }
}

export function createPartsFormat(tz: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  })
}

/** partes do calendário (ano/mês/dia/hora/dia-da-semana) da data no fuso canônico */
export function canonParts(fmt: Intl.DateTimeFormat, date: Date): Canon {
  const fp = fmt.formatToParts(date)
  const num = (type: Intl.DateTimeFormatPartTypes) => Number(fp.find(p => p.type === type)?.value ?? '0')
  const y = num('year')
  const m = num('month')
  const d = num('day')
  const h = num('hour') % 24 // alguns engines devolvem 24 para meia-noite
  // dia da semana vem do CALENDÁRIO canônico (nunca do Date do fuso local)
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return { y, m, d, h, weekday }
}

export function isoWeekKeyOf(p: Canon): string {
  const date = new Date(Date.UTC(p.y, p.m - 1, p.d))
  const dayNum = (date.getUTCDay() + 6) % 7 // seg=0
  date.setUTCDate(date.getUTCDate() - dayNum + 3)
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4))
  const fday = (firstThursday.getUTCDay() + 6) % 7
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fday + 3)
  const week = 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 864e5))
  return `${date.getUTCFullYear()}-W${pad2(week)}`
}

export function monthKeyOf(p: Canon): string {
  return `${p.y}-${pad2(p.m)}`
}

export function monthKey(fmt: Intl.DateTimeFormat, d: Date): string {
  return monthKeyOf(canonParts(fmt, d))
}

export function dayKeyOf(p: Canon): string {
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)}`
}

export function nextDayKey(dayKeyStr: string): string {
  // aritmética calendária pura em UTC (nunca Date local — atravessa DST/TZ da
  // máquina e quebraria streaks na mesma data vista de fusos diferentes)
  const [y, m, d] = dayKeyStr.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d) + 86_400_000)
  return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`
}

/** streak atual (dias consecutivos terminando no último dia ativo) e recorde */
export function calcStreaks(days: Set<string>): { streak: number, longestStreak: number } {
  const sorted = [...days].sort()
  let longest = 0
  let run = 0
  let prev = ''
  for (const d of sorted) {
    run = prev && nextDayKey(prev) === d ? run + 1 : 1
    if (run > longest)
      longest = run
    prev = d
  }
  return { streak: run, longestStreak: longest }
}

/**
 * Mês de corte do heatmap (últimos 24 meses, cobrindo o maior range do
 * filtro): `now` menos 24 meses no calendário UTC do INSTANTE (o monthKey do
 * resultado continua canônico). Fixado uma vez por rodada de compose.
 */
export function heatmapCutoffKey(now: Date = new Date()): string {
  const cutoff = new Date(now)
  // setUTCMonth em vez de local: o corte é de instantes; local adicionaria
  // ruído de fuso no limiar
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 24)
  return monthKey(createPartsFormat('UTC'), cutoff)
}

// ---------------------------------------------------------------------------
// eixos de escopo do autor (issue #152): prod = scope 'prod'; progress =
// 'integration' + 'branch'. Acumulados na MESMA passada do banco que a linha
// integral de perAuthor — os streaks rodam no Set de dias de cada eixo.
// ---------------------------------------------------------------------------
interface AxisAcc { commits: number, additions: number, deletions: number, repos: Set<string>, days: Set<string>, last: string }
function newAxisAcc(): AxisAcc {
  return { commits: 0, additions: 0, deletions: 0, repos: new Set<string>(), days: new Set<string>(), last: '' }
}
/** eixo pronto pro JSON: os mesmos campos medidos da linha perAuthor integral */
function axisOut(ax: AxisAcc): PerAuthorScopeAxis {
  return { commits: ax.commits, additions: ax.additions, deletions: ax.deletions, repos: ax.repos.size, activeDays: ax.days.size, lastCommit: ax.last, ...calcStreaks(ax.days) }
}

// ---------------------------------------------------------------------------
// tipo do commit pelo prefixo conventional commits (feat/fix/chore/...)
// ---------------------------------------------------------------------------
const KNOWN_TYPES = new Set(['feat', 'fix', 'chore', 'refactor', 'docs', 'test', 'perf', 'style', 'build', 'ci'])
export function commitType(subject: string): string {
  const m = subject.match(/^([a-z]+)(\([^)]*\))?!?:/i)
  if (!m)
    return 'outros'
  const t = m[1].toLowerCase()
  return KNOWN_TYPES.has(t) ? t : 'outros'
}

/** linha do banco que alimenta a agregação (mesma consulta do collect.ts) */
export interface AggregateCommitRow {
  repo: string
  hash: string
  author: string
  email: string
  date: string
  subject: string
  additions: number
  deletions: number
  scope: string | null
}

export interface AggregateOptions {
  /** instante do snapshot (stats/daily/report-commits compartilham) */
  generatedAt: string
  /** fuso canônico já validado (validateTimezone) */
  timezone: string
  /** mês YYYY-MM do corte de 24 meses do heatmap (heatmapCutoffKey) */
  heatmapCutoff: string
  /** nomes dos repos na ordem do stats.repos (a lista de repos coletados) */
  repos: string[]
  /** repo -> URL web do remote (só repos com remote do GitHub) */
  repoUrls: Record<string, string>
  /** nome canônico de bot (config/regex) */
  isBot: (name: string) => boolean
}

export interface AggregateResult {
  stats: Stats
  daily: { generatedAt: string, daily: DailyRow[] }
  reportCommits: { generatedAt: string, commits: ReportCommitRow[] }
  /** contadores do log do coletor */
  counters: { aggregated: number, skippedBadDate: number, skippedNoScope: number }
}

/** separador das chaves de agregação: \u0001 — nome de autor/repo com '|' colidia e deslocava campos no split (follow-up #11) */
const KEY_SEP = '\u0001'

/**
 * Agrega as linhas do banco nos artefatos derivados do collect.ts. Cada linha
 * com data quebrada ou scope NULL fica fora de TODO bucket (padrão #119/#175:
 * rotular como prod rotularia errado o trabalho em progresso).
 */
export function aggregateCommits(rows: AggregateCommitRow[], opts: AggregateOptions): AggregateResult {
  const fmt = createPartsFormat(opts.timezone)
  const emailsByAuthor = new Map<string, Set<string>>()
  const weekly = new Map<string, { commits: number, weekend: number, night: number }>() // week/repo/author/scope
  const monthly = new Map<string, { commits: number, additions: number, deletions: number }>() // month/repo/author/scope
  // agregado dia-preciso (issue #175): os mesmos predicados de weekend/night do
  // weekly + as linhas do monthly numa chave só (day/repo/author/scope) — alimenta
  // relatórios de períodos rolantes (7d/30d) dia-precisos, sem aproximar por
  // semana/mês. Sai em public/data/daily.json (lazy, fora do boot como commits.json)
  const daily = new Map<string, { commits: number, additions: number, deletions: number, weekend: number, night: number }>() // day/repo/author/scope
  // histórico completo lazy (#287): as mesmas linhas filtradas e o mesmo dia
  // canônico do daily/stats, sem nova consulta ao banco ou chamada ao git.
  const reportCommits: ReportCommitRow[] = []
  const monthlyTypes = new Map<string, number>() // month/repo/author/scope/type
  const heatmap = new Map<string, number>() // author/repo/month/weekday/hour/scope
  const perAuthor = new Map<string, { commits: number, additions: number, deletions: number, repos: Set<string>, days: Set<string>, last: string, axes: { prod: AxisAcc, progress: AxisAcc } }>()
  const perRepo = new Map<string, { commits: number, prodCommits: number, progressCommits: number, additions: number, deletions: number, authors: Set<string>, last: string }>()
  let totalAdd = 0
  let totalDel = 0
  // escopo (issue #119): as chaves de agregação incluem o scope do banco
  // ('prod'|'integration'|'branch'); no JSON a codificação é omit-prod (campo
  // só quando ≠ prod). NULL jamais vira prod — a linha fica fora de tudo.
  let totalProd = 0
  let totalProgress = 0
  const allDays = new Set<string>()
  // linhas com data quebrada ficam fora de TODO bucket — os totals derivam das
  // linhas agregadas (senão o invariante Σmonthly == totals do check-data aponta
  // a diferença sem dizer a origem — follow-up #11)
  let aggregated = 0
  let skippedBadDate = 0
  let skippedNoScope = 0
  const cutoffKey = opts.heatmapCutoff

  for (const r of rows) {
    const d = new Date(r.date)
    if (Number.isNaN(d.getTime())) {
      skippedBadDate++
      continue
    }
    // scope não classificado (NULL — repo com falha na classificação ou banco
    // legado sem collect com git) fica fora de TODO bucket, no padrão da data
    // quebrada acima: rotular como prod rotularia errado o trabalho em progresso
    const scope = r.scope === 'prod' || r.scope === 'integration' || r.scope === 'branch' ? r.scope : null
    if (scope === null) {
      skippedNoScope++
      continue
    }
    aggregated++
    const cp = canonParts(fmt, d) // uma única vez por linha — todos os buckets vêm dela
    const month = monthKeyOf(cp)
    getOrCreate(emailsByAuthor, r.author, () => new Set<string>()).add(r.email)

    const wk = `${isoWeekKeyOf(cp)}${KEY_SEP}${r.repo}${KEY_SEP}${r.author}${KEY_SEP}${scope}`
    const wkCur = weekly.get(wk) ?? { commits: 0, weekend: 0, night: 0 }
    wkCur.commits++
    if (cp.weekday === 0 || cp.weekday === 6)
      wkCur.weekend++
    if (cp.h >= 22 || cp.h < 6)
      wkCur.night++
    weekly.set(wk, wkCur)

    const mk = `${month}${KEY_SEP}${r.repo}${KEY_SEP}${r.author}${KEY_SEP}${scope}`
    const mCur = monthly.get(mk) ?? { commits: 0, additions: 0, deletions: 0 }
    mCur.commits++
    mCur.additions += r.additions
    mCur.deletions += r.deletions
    monthly.set(mk, mCur)

    const tk = `${mk}${KEY_SEP}${commitType(r.subject)}`
    monthlyTypes.set(tk, (monthlyTypes.get(tk) ?? 0) + 1)

    if (month >= cutoffKey) {
      const hk = `${r.author}${KEY_SEP}${r.repo}${KEY_SEP}${month}${KEY_SEP}${cp.weekday}${KEY_SEP}${cp.h}${KEY_SEP}${scope}`
      heatmap.set(hk, (heatmap.get(hk) ?? 0) + 1)
    }

    const dk = dayKeyOf(cp)
    allDays.add(dk)

    // linha dia-preciso (issue #175): MESMAS regras de skip da data quebrada e do
    // scope NULL acima; dia é o canônico (dayKeyOf) — r.date.slice(0,10) é UTC e
    // deslocaria o corte de dias (divergiria de totals.activeDays). Predicados de
    // weekend/night idênticos aos do weekly (relatórios off-hours em qualquer janela)
    const dKey = `${dk}${KEY_SEP}${r.repo}${KEY_SEP}${r.author}${KEY_SEP}${scope}`
    const dCur = daily.get(dKey) ?? { commits: 0, additions: 0, deletions: 0, weekend: 0, night: 0 }
    dCur.commits++
    dCur.additions += r.additions
    dCur.deletions += r.deletions
    if (cp.weekday === 0 || cp.weekday === 6)
      dCur.weekend++
    if (cp.h >= 22 || cp.h < 6)
      dCur.night++
    daily.set(dKey, dCur)

    reportCommits.push({
      hash: r.hash,
      repo: r.repo,
      author: r.author,
      date: r.date,
      day: dk,
      message: r.subject,
      additions: r.additions,
      deletions: r.deletions,
      ...(scope === 'prod' ? {} : { scope }),
    })

    const pa = getOrCreate(perAuthor, r.author, () => ({ commits: 0, additions: 0, deletions: 0, repos: new Set<string>(), days: new Set<string>(), last: '', axes: { prod: newAxisAcc(), progress: newAxisAcc() } }))
    pa.commits++
    pa.additions += r.additions
    pa.deletions += r.deletions
    pa.repos.add(r.repo)
    pa.days.add(dk)
    if (r.date > pa.last)
      pa.last = r.date
    // eixos por escopo (issue #152): a mesma passada alimenta o eixo da linha —
    // o scope aqui nunca é NULL (linhas não classificadas ficaram fora de TODO
    // bucket acima, mesma convenção/aviso dos totals)
    const ax = scope === 'prod' ? pa.axes.prod : pa.axes.progress
    ax.commits++
    ax.additions += r.additions
    ax.deletions += r.deletions
    ax.repos.add(r.repo)
    ax.days.add(dk)
    if (r.date > ax.last)
      ax.last = r.date

    const pr = getOrCreate(perRepo, r.repo, () => ({ commits: 0, prodCommits: 0, progressCommits: 0, additions: 0, deletions: 0, authors: new Set<string>(), last: '' }))
    pr.commits++
    pr.additions += r.additions
    pr.deletions += r.deletions
    pr.authors.add(r.author)
    if (r.date > pr.last)
      pr.last = r.date

    if (scope === 'prod') {
      totalProd++
      pr.prodCommits++
    }
    else {
      totalProgress++
      pr.progressCommits++
    }

    totalAdd += r.additions
    totalDel += r.deletions
  }

  const stats: Stats = {
    generatedAt: opts.generatedAt,
    // fuso canônico dos buckets p/ a UI derivar "hoje" coerente (issue #308)
    timezone: opts.timezone,
    repos: opts.repos,
    repoUrls: opts.repoUrls,
    authors: [...emailsByAuthor.entries()]
      .map(([name, emails]) => ({ name, emails: [...emails].sort(), bot: opts.isBot(name) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    totals: {
      commits: aggregated,
      prodCommits: totalProd,
      progressCommits: totalProgress,
      additions: totalAdd,
      deletions: totalDel,
      activeDays: allDays.size,
      repos: opts.repos.length,
      authors: perAuthor.size,
    },
    perRepo: [...perRepo.entries()]
      .map(([repo, v]) => ({ repo, commits: v.commits, prodCommits: v.prodCommits, progressCommits: v.progressCommits, additions: v.additions, deletions: v.deletions, authors: v.authors.size, lastCommit: v.last }))
      .sort((a, b) => b.commits - a.commits),
    // byScope (issue #152): os dois eixos SEMPRE presentes quando o campo
    // existe (autor só-progress tem o eixo prod zerado) — a filosofia
    // omit-prod rege o campo `scope` das linhas, não as chaves do byScope.
    perAuthor: [...perAuthor.entries()]
      .map(([author, v]) => ({ author, commits: v.commits, additions: v.additions, deletions: v.deletions, repos: v.repos.size, activeDays: v.days.size, lastCommit: v.last, ...calcStreaks(v.days), byScope: { prod: axisOut(v.axes.prod), progress: axisOut(v.axes.progress) } }))
      .sort((a, b) => b.commits - a.commits),
    // encoding omit-prod (issue #119): o campo scope só viaja quando ≠ 'prod'
    // (ausente = prod) — os três valores explícitos vivem só no banco
    weekly: [...weekly.entries()].map(([k, v]) => {
      const [week, repo, author, scope] = k.split(KEY_SEP)
      return { week, repo, author, ...(scope === 'prod' ? {} : { scope: scope as 'integration' | 'branch' }), commits: v.commits, weekend: v.weekend, night: v.night }
    }),
    monthly: [...monthly.entries()].map(([k, v]) => {
      const [month, repo, author, scope] = k.split(KEY_SEP)
      return { month, repo, author, ...(scope === 'prod' ? {} : { scope: scope as 'integration' | 'branch' }), commits: v.commits, additions: v.additions, deletions: v.deletions }
    }),
    heatmap: [...heatmap.entries()].map(([k, commits]) => {
      const [author, repo, month, weekday, hour, scope] = k.split(KEY_SEP)
      return { author, repo, month, weekday: Number(weekday), hour: Number(hour), ...(scope === 'prod' ? {} : { scope: scope as 'integration' | 'branch' }), commits }
    }),
    monthlyTypes: [...monthlyTypes.entries()].map(([k, commits]) => {
      const [month, repo, author, scope, type] = k.split(KEY_SEP)
      return { month, repo, author, ...(scope === 'prod' ? {} : { scope: scope as 'integration' | 'branch' }), type, commits }
    }),
  }

  reportCommits.sort(compareReportCommitRows)

  return {
    stats,
    daily: {
      generatedAt: opts.generatedAt,
      daily: [...daily.entries()].map(([k, v]) => {
        const [day, repo, author, scope] = k.split(KEY_SEP)
        return { day, repo, author, ...(scope === 'prod' ? {} : { scope: scope as 'integration' | 'branch' }), commits: v.commits, additions: v.additions, deletions: v.deletions, weekend: v.weekend, night: v.night }
      }),
    },
    reportCommits: { generatedAt: opts.generatedAt, commits: reportCommits },
    counters: { aggregated, skippedBadDate, skippedNoScope },
  }
}

/**
 * Amostra legada do commits.json: últimos 100 commits de cada autor, mais
 * recentes primeiro (hash abreviado de 7 hex; scope omit-prod; linhas sem
 * scope classificado ficam fora — sem o campo seriam lidas como prod).
 * A consulta é a MESMA do collect.ts (`ORDER BY date DESC`, sem LIMIT) — o
 * corte de 100 por autor é global (união por repo inflaria 1.114 → 2.080).
 */
export function buildRecentCommits(rows: AggregateCommitRow[]): CommitRow[] {
  const perAuthorCount = new Map<string, number>()
  const recent: CommitRow[] = []
  for (const c of rows) {
    if (c.scope !== 'prod' && c.scope !== 'integration' && c.scope !== 'branch')
      continue
    const n = perAuthorCount.get(c.author) ?? 0
    if (n >= 100)
      continue
    perAuthorCount.set(c.author, n + 1)
    recent.push({
      hash: c.hash.slice(0, 7),
      repo: c.repo,
      author: c.author,
      date: c.date,
      message: c.subject,
      additions: c.additions,
      deletions: c.deletions,
      ...(c.scope === 'prod' ? {} : { scope: c.scope }),
    })
  }
  return recent
}
