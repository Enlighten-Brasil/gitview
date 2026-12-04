<script setup lang="ts">
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { compareWindows, todayYmd } from '../compare'
import { compareMode, currentWindowNow, windowB } from '../compare-mode'
import { authorSelected, daily, filteredMonthly, filteredTypes, fixByRepo, isBot, loadDaily, nestBySum, repoSelected, scopeMatches, stats } from '../data'
import { fmtDate, fmtInt } from '../format'
import { daysSinceLastRelease, lastTagLabel, releaseByRepo } from '../releases'
import { displayPct } from '../risk'
import { FIX_HOTSPOT_AMBER, FIX_HOTSPOT_RED, UNRELEASED_AMBER, UNRELEASED_RED } from '../thresholds'
import TablePanel from './TablePanel.vue'

const { t } = useI18n({ useScope: 'global' })

const router = useRouter()

// modo Comparar: Δ de commits por repo vs janela B — mesmo critério do
// DevTable e dos cards, agora também na tabela de repositórios
watch(() => compareMode.active, (v) => {
  if (v)
    void loadDaily()
}, { immediate: true })

const deltaByRepo = computed(() => {
  if (!compareMode.active || !daily.value)
    return null
  const a = currentWindowNow(todayYmd())
  const b = windowB(a, compareMode.preset, compareMode.custom)
  const cmp = compareWindows(daily.value, a, b, row =>
    repoSelected(row.repo) && authorSelected(row.author, isBot(row.author)) && scopeMatches(row))
  return new Map(cmp.byRepo.map(e => [e.key, e.commits]))
})

function deltaCell(repo: string): { text: string, cls: string } {
  const d = deltaByRepo.value?.get(repo)
  if (!d)
    return { text: '—', cls: 'text-dimmed' }
  const cls = d.delta > 0 ? 'text-success' : d.delta < 0 ? 'text-error' : 'text-dimmed'
  const sign = d.delta > 0 ? '+' : ''
  const pct = d.pct != null ? ` (${d.pct > 0 ? '+' : ''}${Math.round(d.pct * 100)}%)` : ''
  return { text: `${sign}${d.delta}${pct}`, cls }
}

interface RepoRow {
  repo: string
  commits: number
  devs: number
  lastCommit: string | null
  lastTag: string | null
  daysSinceRelease: number | null
  unreleased: number | null // null = releases não coletadas
  fixPct: number
}

const rows = computed<RepoRow[]>(() => {
  // commits e devs ativos no período filtrado (repo → autor → commits — issue #41)
  const byRepo = nestBySum(filteredMonthly.value, r => r.repo, r => r.author)

  // fix% no período filtrado (agregação compartilhada com o FixHotspots)
  const fixByRepoMap = fixByRepo(filteredTypes.value)

  const lastCommitByRepo = new Map((stats.value?.perRepo ?? []).map(r => [r.repo, r.lastCommit]))

  return [...byRepo.entries()]
    .map(([repo, m]) => {
      const rel = releaseByRepo.value.get(repo)
      const fix = fixByRepoMap.get(repo)
      return {
        repo,
        commits: [...m.values()].reduce((s, v) => s + v, 0),
        devs: m.size,
        lastCommit: lastCommitByRepo.get(repo) ?? null,
        lastTag: lastTagLabel(repo),
        daysSinceRelease: daysSinceLastRelease(repo),
        unreleased: rel ? rel.unreleased : null,
        fixPct: fix && fix.total > 0 ? fix.fix / fix.total : 0,
      }
    })
    .sort((a, b) => b.commits - a.commits)
})

/** destaque para trabalho parado sem release */
function unreleasedColor(n: number | null): string {
  if (n == null || n === 0)
    return 'text-dimmed'
  if (n >= UNRELEASED_RED)
    return 'text-error font-medium'
  if (n >= UNRELEASED_AMBER)
    return 'text-warning font-medium'
  return ''
}

function open(repo: string) {
  router.push({ name: '/repos/[name]', params: { name: repo } })
}

/** o clique no link da 1ª célula já navega — não deixa o atalho da linha duplicar o push */
function onRowClick(e: MouseEvent, repo: string) {
  if ((e.target as HTMLElement).closest('a'))
    return
  open(repo)
}
</script>

<template>
  <TablePanel :title="t('ui.repoTable.title')" icon="i-lucide-folder-git-2" :count="rows.length">
    <div class="overflow-x-auto">
      <table class="data-table">
        <thead>
          <tr>
            <th>{{ t('ui.th.repo') }}</th>
            <th class="num">
              {{ t('ui.th.commits') }}
            </th>
            <th v-if="compareMode.active" class="num">
              Δ
            </th>
            <th class="num">
              {{ t('ui.th.devs') }}
            </th>
            <th class="num">
              {{ t('ui.th.fixPct') }}
            </th>
            <th class="num">
              {{ t('ui.th.lastCommit') }}
            </th>
            <th class="num">
              {{ t('ui.th.lastRelease') }}
            </th>
            <th class="num">
              {{ t('ui.th.unreleased') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.repo" class="cursor-pointer hover:bg-accented/50" @click="onRowClick($event, r.repo)">
            <td class="font-medium">
              <RouterLink :to="{ name: '/repos/[name]', params: { name: r.repo } }" class="text-primary hover:underline">
                {{ r.repo }}
              </RouterLink>
            </td>
            <td class="num">
              {{ fmtInt(r.commits) }}
            </td>
            <td v-if="compareMode.active" class="num" :class="deltaCell(r.repo).cls">
              {{ deltaCell(r.repo).text }}
            </td>
            <td class="num">
              {{ r.devs }}
            </td>
            <td class="num">
              <span :class="displayPct(r.fixPct) >= FIX_HOTSPOT_RED ? 'text-error' : displayPct(r.fixPct) >= FIX_HOTSPOT_AMBER ? 'text-warning' : ''">
                {{ t('ui.pct', { n: Math.round(r.fixPct * 100) }) }}
              </span>
            </td>
            <td class="num whitespace-nowrap text-muted">
              {{ fmtDate(r.lastCommit) }}
            </td>
            <td class="num whitespace-nowrap">
              <template v-if="r.lastTag">
                <code class="text-xs bg-accented px-1 py-0.5 rounded">{{ r.lastTag }}</code>
                <span class="text-dimmed text-xs ml-1">{{ t('ui.agoDays', { n: r.daysSinceRelease }) }}</span>
              </template>
              <span v-else class="text-dimmed">—</span>
            </td>
            <td class="num" :class="unreleasedColor(r.unreleased)">
              {{ r.unreleased == null ? '—' : r.unreleased }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="text-dimmed text-xs px-4 pb-3 pt-2">
      {{ t('ui.repoTable.note', { amber: UNRELEASED_AMBER, red: UNRELEASED_RED }) }}
    </p>
  </TablePanel>
</template>
