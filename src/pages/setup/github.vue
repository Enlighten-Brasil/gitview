<script setup lang="ts">
import type { SetupStatus } from '@/setup'
/**
 * Setup v2 (issue #327): conectar o GitHub — o único passo do onboarding.
 * Autenticado, "continuar" leva a /repos (CRUD), onde adicionar o primeiro
 * repositório dispara a coleta. O status já conectado é detectado pela sonda
 * a cada 5s do GithubConnect.
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import GithubConnect from '@/components/setup/GithubConnect.vue'
import { getCachedStatus } from '@/router/guards'

definePage({
  meta: {
    onboarding: true,
  },
})

const router = useRouter()
const status = ref<SetupStatus | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)

async function refresh(mode: 'reload' | 'poll' = 'poll') {
  if (mode === 'reload')
    loading.value = true
  // sempre força a rede: o poll é justamente detectar mudança de auth
  const st = await getCachedStatus(true)
  if (st) {
    status.value = st
    error.value = null
  }
  else if (mode === 'reload') {
    error.value = 'não foi possível consultar a API local (/api/status)'
  }
  loading.value = false
}

onMounted(() => refresh())
</script>

<template>
  <GithubConnect
    :status="status"
    :loading="loading"
    :error="error"
    mode="wizard"
    @refresh="refresh"
    @continue="router.push('/repos')"
  />
</template>
