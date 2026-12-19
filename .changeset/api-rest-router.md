---
"gitview": minor
---

feat(api): roteador REST local em `/api/*` + auth e status migrados (`/api/status`, `/api/auth/*`)

Introduz o roteador puro `scripts/lib/api/router.ts` (casamento por segmento exato — nunca prefixo, 404/405 com `Allow`, erro de handler → `{ error }`, guarda de loopback) e o plugin `scripts/api-plugin.ts`, que expõe a API local em `/api/*` (só dev, só loopback). Auth e status migram de `/__setup/status` e `/__auth/*` para `/api/status`, `/api/auth/device`, `/api/auth/device/poll`, `/api/auth/token` e `/api/auth/logout`, com o mesmo contrato para a UI e os guards; `src/setup.ts` e as telas de auth/refs apontam para os novos caminhos. Primeiro passo do épico v2 (#321).
