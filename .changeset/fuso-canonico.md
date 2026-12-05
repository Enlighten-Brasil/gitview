---
"gitview": patch
---

fix(períodos): "hoje" da UI acompanha o fuso canônico dos dados

Os buckets de daily.json/stats.json são calculados em GITVIEW_TIMEZONE, mas
os atalhos da sidebar e o comparativo derivavam "hoje" pelos componentes
UTC — entre 21h e 23h59 em São Paulo as janelas deslocavam 1 dia. O coletor
passa a publicar o fuso resolvido em stats.json (`timezone`), a UI deriva
"hoje" pelo instante nesse fuso (date.ts#ymdIn/dataTimezone, Intl) e usa o
resultado nos atalhos da sidebar (quickRange) e no comparativo (presets e
janela default), com fallback explícito para payloads antigos sem o
metadado (America/Sao_Paulo, o default do coletor). A aritmética das
janelas continua em dia-calendário sobre as strings canônicas; snapshot
byte-idêntico.
