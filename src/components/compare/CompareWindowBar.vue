<script setup lang="ts">
/**
 * Barra de janelas do comparativo (issue #301) — dois recortes A (base) e B
 * (comparado), cada um com presets rápidos e range custom via UPopover +
 * UCalendar (mesmo padrão do FilterBar: draft local, só range completo aplica).
 * Estado fora: a página /compare é dona das janelas; aqui só emite updates.
 */
import type { CompareWindow } from '@/compare'
import { parseDate } from '@internationalized/date'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { lastNDaysWindow, pairFromWindow, todayYmd, windowLengthDays } from '@/compare'

const a = defineModel<CompareWindow>('a', { required: true })
const b = defineModel<CompareWindow>('b', { required: true })

const { t, locale } = useI18n({ useScope: 'global' })

type Side = 'a' | 'b'
type PresetId = 'd30' | 'month' | 'd90' | 'ytd'
const PRESETS: readonly PresetId[] = ['d30', 'month', 'd90', 'ytd']
const presetKeys: Record<PresetId, string> = {
  d30: 'compare.preset.d30',
  month: 'compare.preset.month',
  d90: 'compare.preset.d90',
  ytd: 'compare.preset.ytd',
}

/** janela do preset (A) — B sempre recua pra janela anterior equivalente */
function presetWindow(id: PresetId): CompareWindow {
  const today = todayYmd()
  if (id === 'month') {
    const from = `${today.slice(0, 7)}-01`
    return { from, to: today }
  }
  if (id === 'ytd')
    return { from: `${today.slice(0, 4)}-01-01`, to: today }
  return lastNDaysWindow(id === 'd30' ? 30 : 90, today)
}

function applyPreset(id: PresetId) {
  const pair = pairFromWindow(presetWindow(id))
  a.value = pair.a
  b.value = pair.b
}

function usePrevious() {
  b.value = pairFromWindow(a.value).b
}

/**
 * rótulo da janela ("dd/mm/aaaa – dd/mm/aaaa") — formata a STRING canônica
 * com Date em UTC puro (timeZone UTC): round-trip por fuso local deslocava o
 * dia em −1 fora de UTC (medido no QA). Locale define a ordem dia/mês.
 */
function windowLabel(w: CompareWindow): string {
  const f = (day: string): string =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString(locale.value, { timeZone: 'UTC' })
  return `${f(w.from)} – ${f(w.to)}`
}

// calendário range (draft local — só range completo aplica; reabrir ressincroniza)
interface CalRange { start?: { toString: () => string }, end?: { toString: () => string } }
const openSide = ref<Side | null>(null)
const calDraft = ref<CalRange | null>(null)

watch(openSide, (side) => {
  if (side) {
    const w = side === 'a' ? a.value : b.value
    calDraft.value = { start: parseDate(w.from), end: parseDate(w.to) }
  }
})

function onCalRange(side: Side, v: CalRange | null) {
  calDraft.value = v
  const from = v?.start?.toString()
  const to = v?.end?.toString()
  if (from && to) {
    const target = side === 'a' ? a : b
    target.value = { from, to }
    openSide.value = null
  }
}

/** tamanho em dias de cada janela (aviso de janelas desiguais) */
const sizes = computed(() => ({ a: windowLengthDays(a.value), b: windowLengthDays(b.value) }))
</script>

<template>
  <div class="flex flex-col gap-3">
    <!-- dois blocos em colunas iguais: A e B alinhados no topo (mesma altura
         de label e de controles) — o flex-wrap antigo empilhava os blocos com
         larguras diferentes e a barra ficava desalinhada (review de layout) -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-3">
      <div v-for="side in (['a', 'b'] as const)" :key="side" class="flex flex-col gap-1.5">
        <span class="filter-label">{{ side === 'a' ? t('compare.windowA') : t('compare.windowB') }}</span>
        <div class="flex flex-wrap items-center gap-1.5">
          <UPopover
            :open="openSide === side"
            :ui="{ content: 'w-auto p-3' }"
            @update:open="openSide = $event ? side : null"
          >
            <UButton
              size="xs"
              icon="i-lucide-calendar-range"
              color="neutral"
              variant="outline"
              @click="openSide = side"
            >
              {{ windowLabel(side === 'a' ? a : b) }}
            </UButton>
            <template #content>
              <UCalendar
                :model-value="calDraft"
                range
                :week-starts-on="1"
                :locale="locale"
                @update:model-value="onCalRange(side, $event)"
              />
            </template>
          </UPopover>
          <template v-if="side === 'a'">
            <UButton
              v-for="p in PRESETS"
              :key="p"
              size="xs"
              color="neutral"
              variant="soft"
              @click="applyPreset(p)"
            >
              {{ t(presetKeys[p]) }}
            </UButton>
          </template>
          <UButton
            v-else
            size="xs"
            icon="i-lucide-history"
            color="neutral"
            variant="soft"
            @click="usePrevious"
          >
            {{ t('compare.usePrevious') }}
          </UButton>
        </div>
      </div>
    </div>
    <p v-if="sizes.a === 0" class="text-xs text-error">
      {{ t('compare.invalidWindow', { side: 'A' }) }}
    </p>
    <p v-else-if="sizes.b === 0" class="text-xs text-error">
      {{ t('compare.invalidWindow', { side: 'B' }) }}
    </p>
    <p v-else-if="sizes.a !== sizes.b" class="text-xs text-dimmed">
      {{ t('compare.uneven', { a: sizes.a, b: sizes.b }) }}
    </p>
  </div>
</template>
