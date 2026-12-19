<script setup lang="ts">
/**
 * AsyncState (issue #326) — estados de uma seção de dados num lugar só:
 * carregando · erro de rede (com retry) · erro de servidor (com retry) ·
 * vazio (slot `empty` ou EmptyState padrão) · conteúdo (slot default).
 *
 * Consome as flags que os loaders já expõem (`src/loader.ts`): `loading`,
 * `error`, `networkError`, `serverError`. Uso:
 *
 *   <AsyncState :loading="!stats" :error="statsError" :network="netErr"
 *               :server="srvErr" :empty="!rows.length" @retry="loadStats(true)">
 *     <conteúdo />
 *     <template #empty><EmptyState ... /></template>
 *   </AsyncState>
 */
defineProps<{
  loading?: boolean
  /** mensagem de erro (qualquer natureza) */
  error?: string | null
  /** falha de rede do último load */
  network?: boolean
  /** HTTP >= 500 do servidor de dados */
  server?: boolean
  /** sem dados para mostrar (e sem loading/erro) */
  empty?: boolean
  /** texto do vazio padrão (quando não há slot #empty) */
  emptyText?: string
}>()

defineEmits<{ retry: [] }>()
</script>

<template>
  <div v-if="loading" class="async-state" role="status" aria-busy="true">
    <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-dimmed" />
    <span class="text-sm text-muted">carregando…</span>
  </div>
  <div v-else-if="error" class="async-state" role="alert">
    <UIcon :name="network ? 'i-lucide-wifi-off' : server ? 'i-lucide-server-crash' : 'i-lucide-triangle-alert'" class="size-5 text-error" />
    <span class="text-sm text-error">{{ error }}</span>
    <UButton size="xs" color="neutral" variant="outline" label="tentar novamente" @click="$emit('retry')" />
  </div>
  <div v-else-if="empty" class="async-state">
    <slot name="empty">
      <UIcon name="i-lucide-inbox" class="size-5 text-dimmed" />
      <span class="text-sm text-muted">{{ emptyText ?? 'sem dados para mostrar' }}</span>
    </slot>
  </div>
  <slot v-else />
</template>
