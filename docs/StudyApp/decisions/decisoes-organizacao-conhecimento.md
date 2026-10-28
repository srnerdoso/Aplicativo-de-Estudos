# Registro de Decisões: Organização do Conhecimento e Questões

**Status:** Aceitas
**Data:** 2026-10-27
**Origem:** pendências da seção 9 de [[organizacao-conhecimento]] e inconsistências do [[modelo-conceitual]].

Fonte normativa: [[SRS]]. Estas são decisões de projeto derivadas do DRS (seção 27 do SRS: "entidades e agregados", "estrutura da lixeira", "representação de versões"). Elas **não** criam requisitos funcionais novos.

---

### D-01 — Cardinalidade da hierarquia

**Contexto:** a tabela de relacionamentos do modelo conceitual descrevia vínculos `1:1`, enquanto o diagrama mostrava `0..*` filhos por pai.

**Decisão:**
- Cada Assunto pertence a **exatamente uma** Disciplina.
- Cada Subassunto pertence a **exatamente um** Assunto.
- Uma Disciplina possui `0..*` Assuntos; um Assunto possui `0..*` Subassuntos.

**Justificativa:** [[SRS#RF-02 — Gerenciamento de assuntos|RF-02]] exige o vínculo do Assunto com a Disciplina; nenhum requisito limita a quantidade de filhos.

**Consequências:** a tabela de relacionamentos do modelo conceitual passa a usar `N:1`. O vínculo Subassunto → Assunto é obrigatório.

**Alternativa descartada:** Subassunto pertencente a vários Assuntos (`N:M`) — tornaria ambígua a derivação de ancestrais (D-04) e as estatísticas por dimensão ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]).

---

### D-02 — Fronteira dos agregados da hierarquia

**Contexto:** o modelo conceitual propunha o agregado `KnowledgeTree` (raiz Disciplina) e o marcava como "candidato a revisão".

**Decisão:** `Discipline`, `Subject` (Assunto) e `Subtopic` (Subassunto) são **agregados independentes**. O filho referencia o pai por ID. O agregado `KnowledgeTree` é descartado.

**Justificativa:**
- A sincronização trata disciplinas e assuntos como itens ([[SRS#RF-93 — Dados sincronizados|RF-93]]); conflitos ([[SRS#RF-98 — Conflitos|RF-98]]) e lixeira ([[SRS#RF-138 — Lixeira|RF-138]]) operam por item. Um agregado único transformaria qualquer edição de um Subassunto num conflito da Disciplina inteira.
- Os casos de uso UC-01 a UC-03 manipulam cada nó individualmente.

**Consequências:** as invariantes que cruzam nós (pai existente e ativo, cascata para a lixeira) passam a ser garantidas pelo serviço de domínio `KnowledgeHierarchyPolicy`. A camada de aplicação executa a operação inteira numa única transação; o domínio não conhece SQLite.

**Alternativa descartada:** `KnowledgeTree` único.

---

### D-03 — Rejeição de rascunho gerado por IA

**Contexto:** o modelo conceitual listava `Rejeitado` como estado de `ApprovalStatus` e, ao mesmo tempo, a R-04 mandava destruir o rascunho rejeitado sem passar pela lixeira.

**Decisão:**
- `ApprovalStatus` tem apenas dois valores: `Draft` (Rascunho) e `Approved` (Aprovado).
- Rejeitar um rascunho **move a questão para a lixeira**, como qualquer exclusão ([[SRS#RF-138 — Lixeira|RF-138]]).
- Um rascunho restaurado da lixeira volta como `Draft`.
- A exclusão permanente segue a política de retenção ([[SRS#RF-139 — Exclusão permanente|RF-139]]) e a propagação de exclusões entre dispositivos ([[SRS#RF-105 — Exclusões|RF-105]], [[SRS#RN-15 — Exclusões sincronizadas|RN-15]]).

**Revoga:**
- a R-04 anterior ("rascunhos rejeitados são destruídos permanentemente, sem passar pela lixeira");
- a decisão 3 da seção 8 do [[modelo-conceitual]];
- a invariante 5 da seção 8 de [[organizacao-conhecimento]].

**Justificativa:** alinhamento com [[SRS#RF-138 — Lixeira|RF-138]] e [[SRS#RN-17 — Lixeira|RN-17]]; evita perda acidental de um rascunho rejeitado por engano. [[SRS#RN-06 — Questões geradas|RN-06]] continua atendida: o rascunho nunca vira questão definitiva sem aprovação.

**Alternativas descartadas:** persistir `Rejeitado` como estado; destruição imediata (R-04 original).

---

### D-04 — Classificação temática múltipla

**Contexto:** [[SRS#RF-04 — Associação de questões|RF-04]] permite associar uma questão a "zero ou várias disciplinas, assuntos e subassuntos conforme o modelo definido"; o modelo conceitual já decidia que a associação a um nó inferior implica os ancestrais.

**Decisão:**
- A questão armazena apenas os nós **explicitamente escolhidos** (0..*), de qualquer nível.
- Os ancestrais são **derivados**, não armazenados.
- É **proibido** associar, na mesma questão, um nó e um ancestral dele (redundância).
- Nós de ramos diferentes, inclusive de Disciplinas diferentes, são permitidos.
- Questão sem classificação é válida ([[SRS#RF-05 — Questões sem classificação|RF-05]]).

**Exemplo:** `{Subassunto "Crase", Assunto "Licitações"}` é válido (ramos diferentes). `{Subassunto "Crase", Assunto "Gramática"}` é inválido se "Crase" pertence a "Gramática".

**Justificativa:** evita contagem dupla nas estatísticas por dimensão ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]) e mantém uma única fonte para a hierarquia.

**Consequências:** validar redundância exige conhecer a hierarquia, então essa regra fica no serviço de domínio `ClassificationPolicy`, não dentro do agregado `Question`.

---

### D-05 — Edição de questões já utilizadas

**Contexto:** a R-05 determina que a edição altera a questão original; questões são referenciadas por tentativas e estatísticas.

**Decisão:**
- A R-05 é mantida: editar altera a própria `Question`, preservando a identidade.
- Ao apresentar uma questão numa tentativa, o contexto de Tentativa registra um **snapshot** (`QuestionSnapshot`) com o conteúdo apresentado, o gabarito e a explicação — o que [[SRS#RF-29 — Registro completo da tentativa|RF-29]] já exige ("questão apresentada", "resposta correta", "explicação apresentada").
- Correções e resultados históricos usam o snapshot, nunca a versão atual da questão.

**Consequências:** o contrato `QuestionSnapshot` é definido no modelo tático deste recorte e consumido pela futura modelagem de Tentativa. Se o snapshot também deve guardar a classificação temática da época fica em aberto (PA-02 do modelo tático).

**Alternativas descartadas:** versionar a questão a cada edição estrutural; bloquear a edição de questões já usadas.

---

### D-06 — Exclusão de nós com descendentes ou questões

**Decisão:**
- Mover um nó (Disciplina, Assunto ou Subassunto) para a lixeira move **em cascata** todos os descendentes ativos, numa única operação identificada por um lote (`TrashBatchId`).
- Questões **não** são excluídas.
- Enquanto um nó estiver na lixeira, as associações de questões a ele são **preservadas, mas ignoradas**: a classificação efetiva considera apenas nós ativos. Uma questão cujas associações apontam todas para nós na lixeira é tratada como sem classificação ([[SRS#RF-05 — Questões sem classificação|RF-05]]).
- Restaurar o nó restaura os descendentes do **mesmo lote**; as associações voltam a valer. Descendentes que já estavam na lixeira antes (outro lote) continuam lá.
- Restaurar um nó cujo pai está na lixeira **não é permitido**: o pai deve ser restaurado primeiro.
- A exclusão permanente de um nó remove as associações das questões a ele.

**Justificativa:** [[SRS#RF-138 — Lixeira|RF-138]], [[SRS#RN-17 — Lixeira|RN-17]] e [[SRS#RF-05 — Questões sem classificação|RF-05]]. O lote evita que a restauração ressuscite filhos que o usuário excluiu individualmente antes.

**Alternativa descartada:** bloquear a exclusão enquanto houver filhos ou questões associadas.
