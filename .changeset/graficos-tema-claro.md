---
"gitview": patch
---

Gráficos corretos no tema claro e na troca de tema ao vivo: o texto do tooltip era um cinza claro fixo (ilegível sobre o fundo claro), as cores do tema eram resolvidas uma única vez e ficavam congeladas no primeiro tema visto, a paleta categórica (tons 400) não tinha contraste sobre branco e a rampa dos heatmaps terminava no tom mais claro. Agora os tokens são relidos a cada troca de classe do `<html>` (ou da preferência do sistema), os gráficos repintam sem recarregar, o tema claro usa os tons 600 das mesmas famílias e a rampa do heatmap inverte para o pico ter contraste com o fundo.
