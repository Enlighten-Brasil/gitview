<script setup lang="ts">
/**
 * EmptyState (issue #326) — vazio com ícone, título, descrição e CTA opcional.
 * Usado direto ou como slot `#empty` do AsyncState.
 */
defineProps<{
  icon?: string
  title: string
  description?: string
  /** rótulo do CTA (botão primário) — omitido sem `action` */
  actionLabel?: string
  /** ícone do CTA */
  actionIcon?: string
}>()

defineEmits<{ action: [] }>()
</script>

<template>
  <div class="flex flex-col items-center gap-2 py-8 px-4 text-center">
    <UIcon v-if="icon" :name="icon" class="size-7 text-dimmed" />
    <p class="text-sm font-medium text-highlighted">{{ title }}</p>
    <p v-if="description" class="text-xs text-muted max-w-md">{{ description }}</p>
    <UButton
      v-if="actionLabel"
      class="mt-2"
      size="sm"
      :icon="actionIcon"
      :label="actionLabel"
      @click="$emit('action')"
    />
  </div>
</template>
