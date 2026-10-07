# Atualização de Links de RN e RNF para o SRS - Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Atualizar todas as referências a Regras de Negócio (RN) e Requisitos Não Funcionais (RNF) nos documentos de modelagem (`modelo-conceitual.md` e `organizacao-conhecimento.md`) para apontarem diretamente aos respectivos headings no documento de requisitos `SRS.md` no padrão wikilink `[[SRS#Heading|Label]]`.

**Architecture:** Os links devem seguir estritamente o padrão adotado pelo usuário em `RF-01` e `RF-02` (`[[SRS#RF-XX — Descrição|RF-XX]]`), mapeando os identificadores `RN-XX` para os títulos exatos da seção 16 de `docs/StudyApp/requirements/SRS.md`.

**Tech Stack:** Markdown / Obsidian Wikilinks.

## Global Constraints

- Padrão de link relativo: `[[SRS#<Heading exato no SRS>|<Texto visível>]]`.
- Título normativo do heading de RN-06 no SRS: `### RN-06 — Questões geradas`.
- Preservar a pontuação, formatação circundante e demais regras/decisões de domínio (ex.: regras internas do modelo `R-01` a `R-05`).
- Nenhuma alteração destrutiva ou remoção de texto não relacionado.

---

### Task 1: Atualizar referências a RN no arquivo de modelo conceitual

**Files:**
- Modify: `docs/StudyApp/modeling/domain/modelo-conceitual.md:20-71`

**Interfaces:**
- Consumes: Heading `### RN-06 — Questões geradas` de `docs/StudyApp/requirements/SRS.md`.
- Produces: Wikilinks consistentes `[[SRS#RN-06 — Questões geradas|RN-06]]` no documento `modelo-conceitual.md`.

- [ ] **Step 1: Inspecionar linhas alvo em `modelo-conceitual.md`**

Localizar as ocorrências exatas:
1. Linha 20: `* **RN-06**: Questões geradas por IA permanecem como rascunho até aprovação. (Conceito: Estado/Status da Questão).`
2. Linha 29: `7. **Status de Aprovação**: Estado da questão que a diferencia entre um rascunho (gerado por IA pendente de revisão, RN-06) e uma questão válida e definitiva.`
3. Linha 46: `| **ApprovalStatus** | Representa o estado (Rascunho, Aprovado, Rejeitado) decorrente da RN-06. |`
4. Linha 59: `| R-01 | Obrigação do Rascunho | Questão, ApprovalStatus, OriginInfo | RN-06, RF-73 |`
5. Linha 71: `3. **Aprovação de Questões Rascunho (RN-06):** Ao rejeitar uma questão gerada por IA, ela é destruída permanentemente, não sendo enviada para a lixeira.`

- [ ] **Step 2: Aplicar as substituições em `modelo-conceitual.md`**

Substituir cada menção a `RN-06` pelo wikilink correspondente:
- Linha 20:
  De: `* **RN-06**: Questões geradas por IA permanecem como rascunho até aprovação. (Conceito: Estado/Status da Questão).`
  Para: `* [[SRS#RN-06 — Questões geradas|RN-06]]: Questões geradas por IA permanecem como rascunho até aprovação. (Conceito: Estado/Status da Questão).`
- Linha 29:
  De: `(gerado por IA pendente de revisão, RN-06)`
  Para: `(gerado por IA pendente de revisão, [[SRS#RN-06 — Questões geradas|RN-06]])`
- Linha 46:
  De: `decorrente da RN-06.`
  Para: `decorrente da [[SRS#RN-06 — Questões geradas|RN-06]].`
- Linha 59:
  De: `| RN-06, RF-73 |`
  Para: `| [[SRS#RN-06 — Questões geradas|RN-06]], RF-73 |`
- Linha 71:
  De: `3. **Aprovação de Questões Rascunho (RN-06):**`
  Para: `3. **Aprovação de Questões Rascunho ([[SRS#RN-06 — Questões geradas|RN-06]]):**`

- [ ] **Step 3: Verificar consistência do arquivo modificado**

Verificar se todas as 5 ocorrências foram atualizadas e se a renderização markdown permanece íntegra sem tags quebradas.

---

### Task 2: Atualizar referências a RN no documento de casos de uso

**Files:**
- Modify: `docs/StudyApp/modeling/usecases/organizacao-conhecimento.md:24-306`

**Interfaces:**
- Consumes: Heading `### RN-06 — Questões geradas` de `docs/StudyApp/requirements/SRS.md`.
- Produces: Wikilinks consistentes `[[SRS#RN-06 — Questões geradas|RN-06]]` no documento `organizacao-conhecimento.md`.

- [ ] **Step 1: Inspecionar linhas alvo em `organizacao-conhecimento.md`**

Localizar as ocorrências exatas:
1. Linha 24: `- RN-06.`
2. Linha 243: `**Regra relacionada:** RN-06.`
3. Linha 306: `**Regras relacionadas:** RN-06 e R-04.`

- [ ] **Step 2: Aplicar as substituições em `organizacao-conhecimento.md`**

Substituir cada menção a `RN-06` pelo wikilink correspondente:
- Linha 24:
  De: `- RN-06.`
  Para: `- [[SRS#RN-06 — Questões geradas|RN-06]].`
- Linha 243:
  De: `**Regra relacionada:** RN-06.`
  Para: `**Regra relacionada:** [[SRS#RN-06 — Questões geradas|RN-06]].`
- Linha 306:
  De: `**Regras relacionadas:** RN-06 e R-04.`
  Para: `**Regras relacionadas:** [[SRS#RN-06 — Questões geradas|RN-06]] e R-04.`

- [ ] **Step 3: Verificar consistência do arquivo modificado**

Verificar se todas as 3 ocorrências foram devidamente linkadas e se não restou nenhuma menção sem link a RN ou RNF.

---

### Task 3: Validação final cruzada

**Files:**
- Read: `docs/StudyApp/modeling/domain/modelo-conceitual.md`
- Read: `docs/StudyApp/modeling/usecases/organizacao-conhecimento.md`
- Read: `docs/StudyApp/requirements/SRS.md`

- [ ] **Step 1: Validar links contra os headings exatos no SRS**

Confirmar que o heading `RN-06 — Questões geradas` existe exatamente como `### RN-06 — Questões geradas` na linha 711 do `SRS.md`.

- [ ] **Step 2: Varrer arquivos para garantir ausência de RN/RNF soltos não linkados**

Checar se restou qualquer menção textual não linkada de RN ou RNF nos dois arquivos de modelagem.
