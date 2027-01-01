# JORNAL: open-timesheet

Diário das alterações deste projeto, escrito pelo agente no fim de cada tarefa. Regras completas no `CLAUDE.md` global, secção «Diário do projeto (`JORNAL.md`)».

- Cada entrada começa por `### AAAA-MM-DD · 🟢 Ajuste|🟡 Normal|🔴 Risco · <título curto>`, seguida de: o que mudou e porquê; o PR (link) e o estado; o que ficou pendente; e, se o projeto tiver `PONTE.md`, as conversas com o Chat que a tarefa fechou, uma linha cada (só a decisão e o PR), acrescentadas quando o PR é juntado.
- Estados do PR: «à espera do "podes juntar"» ou «juntado em AAAA-MM-DD».
- As entradas novas vão para o fim do ficheiro. Só se muda numa entrada antiga o estado do PR.
- Nada de dados de pessoas, segredos nem conversas privadas: o repositório pode ser público.

### 2027-01-01 · 🟡 Normal · Etiqueta, nome da empresa e avisos nas larguras intermédias

- O que mudou e porquê: três falhas de aspeto em janelas entre o telemóvel e o monitor grande. A etiqueta «Project manager» fica numa só linha, dentro da caixa. O nome ou logótipo da empresa volta a aparecer na barra de cima onde cabe (escondido abaixo de 640 px e, para quem tem menu na barra, entre 768 e 1023 px; mais curto entre 1024 e 1279 px). Os avisos ficam acima do menu de baixo. Há testes novos para estas larguras.
- PR: https://github.com/jpp-works/open-timesheet/pull/6 · à espera do "podes juntar".
- Pendente: em inglês, com menu, a barra de cima ainda parte em duas linhas perto de 768 px (já era assim antes).
