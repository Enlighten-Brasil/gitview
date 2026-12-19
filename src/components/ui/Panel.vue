<script setup lang="ts">
/**
 * Panel (issue #326) — substitui o `UCard` ad hoc. Mesmo contrato do
 * ChartPanel/TablePanel (title/icon + slot `actions` + contagem opcional),
 * mas genérico: o conteúdo vem no slot default. `flush` tira o padding do
 * corpo (tabelas/listas coladas nas bordas).
 */
defineProps<{
  title?: string
  icon?: string
  /** cor do ícone (padrão: primary) */
  iconClass?: string
  /** badge de contagem no header */
  count?: number
  /** sem padding no corpo (o conteúdo sangra até a borda) */
  flush?: boolean
}>()
</script>

<template>
  <UCard :ui="{ body: flush ? 'p-0 sm:p-0' : 'p-4 sm:p-4', header: 'py-3 px-4 sm:px-4' }">
    <template v-if="title || $slots.actions || count != null" #header>
      <div class="flex items-center gap-2 min-w-0">
        <UIcon v-if="icon" :name="icon" class="size-4 shrink-0" :class="iconClass ?? 'text-primary'" />
        <span class="text-sm font-semibold text-highlighted truncate">{{ title }}</span>
        <span class="ml-auto flex items-center gap-1.5 shrink-0">
          <slot name="actions" />
          <UBadge v-if="count != null" color="neutral" variant="subtle" size="sm">
            {{ count }}
          </UBadge>
        </span>
      </div>
    </template>
    <slot />
  </UCard>
</template>
