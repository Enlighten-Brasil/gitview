<script setup lang="ts">
/**
 * StatusPill (issue #326) — pílula de status (cor + ícone opcional + texto)
 * para linhas de lista e cabeçalhos: job (na fila/rodando/ok/erro), repo
 * (ativo/arquivado), etc. `tone` é o vocabulário fechado de cor.
 */
defineProps<{
  /** tom da pílula */
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'error'
  icon?: string
  label: string
  /** anima o ícone (spinner em "rodando") */
  spin?: boolean
}>()
</script>

<template>
  <span class="status-pill" :class="`status-pill--${tone ?? 'neutral'}`">
    <UIcon v-if="icon" :name="icon" class="size-3 shrink-0" :class="spin && 'animate-spin'" />
    <span class="truncate">{{ label }}</span>
  </span>
</template>
