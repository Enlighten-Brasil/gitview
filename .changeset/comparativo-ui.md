---
"gitview": minor
---

feat(comparativo): página /compare — janelas A/B, cards KPI com Δ e evolução por dev/repo

Nova rota /compare (seção própria na rail) com as janelas A (base) e B (comparado) editáveis — presets de calendário (30 dias × 30 dias anteriores, mês × mês anterior, trimestre × trimestre anterior, ano × mesmo período do ano passado — com virada de mês/ano e bissexto) e range custom; B default = janela anterior de N dias (previousWindow — não é deslocamento de mês). Cards KPI (commits, +/− linhas, dias ativos, commits/dia ativo, devs, repos, e % weekend/night como taxa sobre commits) com delta % A×B no padrão do SummaryCards ("novo" quando B não tem contagem) e tabelas de evolução por dev e por repo (A · B · Δ · %). Gráficos ECharts integrados à infra da casa (ChartPanel/chartTheme): timeline diária A×B alinhada pelo dia relativo (A sólida, B tracejada) e barras comparativas A×B por dev. Herda repos/autor/bots/escopo da sidebar (período oculto — as janelas vivem na página), degrada com aviso sem daily.json e nasce com i18n nos 3 locales + testes dos helpers de janela e das séries.