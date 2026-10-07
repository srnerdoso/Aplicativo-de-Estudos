# Casos de Uso: Organização do Conhecimento e Questões

## 1. Objetivo

Este documento modela os casos de uso do recorte de **Organização do Conhecimento e Questões**, a partir do DRS/SDS vigente e do modelo conceitual já produzido.

O objetivo é descrever os objetivos do usuário, as interações relevantes com o sistema e as regras que precisam ser preservadas antes do refinamento de agregados, invariantes, Bounded Contexts e arquitetura.

Este documento **não define implementação** e não substitui o DRS como fonte normativa dos requisitos.

## 2. Fontes utilizadas

### Fonte normativa

- [[SRS]] — DRS/SDS, versão 1.0, consolidado.

### Modelo existente

- [[modelo-conceitual]] — modelo conceitual de Organização do Conhecimento e Questões.

### Requisitos abrangidos neste recorte

- [[SRS#RF-01 — Gerenciamento de disciplinas|RF-01]] a [[SRS#RF-14 — Origem da questão|RF-14]].
- [[SRS#RN-06 — Questões geradas|RN-06]].
- Regras e decisões de modelagem já registradas no modelo conceitual.

Requisitos de simulados, tentativas, estatísticas, materiais, RAG, sincronização e configurações ficam fora do escopo detalhado deste documento, embora alguns casos possam posteriormente depender deles.

## 3. Atores

### 3.1 Usuário

Ator primário. É quem organiza disciplinas, assuntos e subassuntos, cria e edita questões, importa questões, solicita geração por IA, revisa rascunhos e gerencia a classificação e dificuldade das questões.

### 3.2 Provedor de IA

Ator secundário responsável pelos serviços de inteligência artificial utilizados na geração de questões e, futuramente, em outras operações do domínio. No estado atual do projeto, o provedor inicial é o Google Gemini.

O provedor é uma dependência externa e não faz parte do domínio.

## 4. Catálogo de casos de uso

| ID | Caso de uso | Ator primário | Objetivo |
|---|---|---|---|
| UC-01 | Gerenciar disciplina | Usuário | Criar, editar e excluir uma disciplina. |
| UC-02 | Gerenciar assunto | Usuário | Criar, editar e excluir um assunto vinculado a uma disciplina. |
| UC-03 | Gerenciar subassunto | Usuário | Criar, editar e excluir um subassunto vinculado à hierarquia de conhecimento. |
| UC-04 | Criar questão manualmente | Usuário | Criar uma questão diretamente no sistema. |
| UC-05 | Gerar questão por IA | Usuário / Provedor de IA | Solicitar uma nova questão e recebê-la como rascunho. |
| UC-06 | Importar questões | Usuário | Inserir questões originadas de arquivos ou formatos suportados. |
| UC-07 | Revisar questão gerada por IA | Usuário | Avaliar um rascunho e aprová-lo, editá-lo ou rejeitá-lo. |
| UC-08 | Editar questão | Usuário | Alterar o conteúdo ou os metadados de uma questão existente. |
| UC-09 | Classificar questão | Usuário | Associar uma questão a zero ou vários nós da organização do conhecimento. |
| UC-10 | Gerenciar dificuldade da questão | Usuário | Definir ou alterar a dificuldade de uma questão. |

## 5. Diagrama de casos de uso

> Mermaid não possui, atualmente, um diagrama UML de casos de uso nativo equivalente ao `usecaseDiagram` do PlantUML. Por isso, o diagrama abaixo usa `flowchart` para representar os mesmos relacionamentos de forma editável no Markdown.

```mermaid
flowchart LR
    U[Usuário]
    AI[Provedor de IA]

    UC1([UC-01<br/>Gerenciar disciplina])
    UC2([UC-02<br/>Gerenciar assunto])
    UC3([UC-03<br/>Gerenciar subassunto])
    UC4([UC-04<br/>Criar questão manualmente])
    UC5([UC-05<br/>Gerar questão por IA])
    UC6([UC-06<br/>Importar questões])
    UC7([UC-07<br/>Revisar questão gerada por IA])
    UC8([UC-08<br/>Editar questão])
    UC9([UC-09<br/>Classificar questão])
    UC10([UC-10<br/>Gerenciar dificuldade])

    U --> UC1
    U --> UC2
    U --> UC3
    U --> UC4
    U --> UC5
    U --> UC6
    U --> UC7
    U --> UC8
    U --> UC9
    U --> UC10

    UC5 --> AI
```

## 6. Casos de uso detalhados

### UC-01 — Gerenciar disciplina

**Objetivo:** permitir ao usuário manter as disciplinas que formam o nível superior da organização do conhecimento.

**Ator primário:** Usuário.

**Pré-condições:** nenhuma pré-condição funcional identificada no DRS.

**Gatilho:** o usuário solicita uma operação sobre uma disciplina.

**Fluxo principal:**

1. O usuário inicia o gerenciamento de disciplinas.
2. O usuário escolhe criar, editar ou excluir uma disciplina.
3. O sistema solicita os dados necessários à operação.
4. O sistema valida a operação segundo as regras do domínio.
5. O sistema persiste a alteração.
6. O sistema apresenta o estado atualizado.

**Alternativas e exceções:**

- Dados inválidos devem impedir a operação.
- Dependências de exclusão que não estejam definidas pelo DRS não devem ser inventadas nesta etapa; devem ser resolvidas durante a modelagem dos agregados e das regras de ciclo de vida.

**Requisitos relacionados:** [[SRS#RF-01 — Gerenciamento de disciplinas|RF-01]].

**Observação de modelagem:** o modelo conceitual considera Disciplina como candidata a raiz do agregado `KnowledgeTree`, mas essa fronteira ainda deve ser validada pelos casos de uso e pelas regras de exclusão.

---

### UC-02 — Gerenciar assunto

**Objetivo:** permitir ao usuário manter assuntos subordinados a uma disciplina.

**Ator primário:** Usuário.

**Pré-condições:** uma disciplina deve existir para criação de um assunto.

**Gatilho:** o usuário inicia uma operação sobre um assunto.

**Fluxo principal:**

1. O usuário escolhe criar, editar ou excluir um assunto.
2. Para criação, o usuário informa o assunto e a disciplina à qual ele pertence.
3. O sistema valida o vínculo obrigatório com uma disciplina.
4. O sistema persiste a operação.
5. O sistema apresenta o estado atualizado.

**Requisitos relacionados:** [[SRS#RF-02 — Gerenciamento de assuntos|RF-02]].

**Regra relacionada:** R-02 / hierarquia de assuntos.

---

### UC-03 — Gerenciar subassunto

**Objetivo:** permitir ao usuário manter o nível mais granular da hierarquia temática atualmente definido.

**Ator primário:** Usuário.

**Pré-condições:** deve existir um contexto temático superior válido para o subassunto.

**Gatilho:** o usuário inicia uma operação sobre um subassunto.

**Fluxo principal:**

1. O usuário escolhe criar, editar ou excluir um subassunto.
2. O usuário informa os dados necessários e o assunto ao qual ele pertence.
3. O sistema valida a hierarquia.
4. O sistema persiste a alteração.
5. O sistema apresenta o estado atualizado.

**Requisitos relacionados:** [[SRS#RF-03 — Gerenciamento de subassuntos|RF-03]].

**Observação:** o DRS exige a existência de subassuntos, mas não detalha regras adicionais de exclusão, portanto essas regras permanecem pendentes de modelagem.

---

### UC-04 — Criar questão manualmente

**Objetivo:** criar uma questão diretamente pelo usuário.

**Ator primário:** Usuário.

**Pré-condições:** nenhuma dependência externa obrigatória.

**Gatilho:** o usuário solicita a criação de uma nova questão.

**Fluxo principal:**

1. O usuário inicia a criação da questão.
2. O usuário escolhe o tipo da questão.
3. O usuário informa o conteúdo compatível com o tipo escolhido.
4. O usuário informa, quando aplicável, gabarito ou resposta esperada.
5. O usuário pode definir dificuldade.
6. O usuário pode informar explicação, tags, referência bibliográfica, página e demais metadados previstos.
7. O usuário pode classificar a questão em disciplinas, assuntos e/ou subassuntos.
8. O sistema valida a estrutura da questão.
9. O sistema registra a questão com origem `manual`.
10. A questão é disponibilizada conforme seu estado de aprovação.

**Tipos suportados:**

- múltipla escolha com uma resposta;
- múltipla escolha com múltiplas respostas;
- verdadeiro/falso;
- resposta aberta.

**Alternativas e exceções:**

- A questão pode permanecer sem classificação temática.
- Conteúdo incompatível com o tipo de questão deve ser rejeitado.
- O DRS não exige um fluxo de aprovação para questões criadas manualmente.

**Requisitos relacionados:** [[SRS#RF-04 — Associação de questões|RF-04]], [[SRS#RF-05 — Questões sem classificação|RF-05]], [[SRS#RF-06 — Criação manual de questões|RF-06]], [[SRS#RF-09 — Tipos de questão|RF-09]], [[SRS#RF-11 — Dificuldade|RF-11]], [[SRS#RF-13 — Metadados de questão|RF-13]], [[SRS#RF-14 — Origem da questão|RF-14]].

**Regras relacionadas:** R-03 / independência temática; R-05 / edição estrutural.

---

### UC-05 — Gerar questão por IA

**Objetivo:** solicitar ao sistema uma questão produzida por IA.

**Ator primário:** Usuário.

**Ator secundário:** Provedor de IA.

**Pré-condições:** um provedor de IA configurado e disponível é necessário para executar a geração.

**Gatilho:** o usuário solicita a geração de uma questão por IA.

**Fluxo principal:**

1. O usuário solicita a geração.
2. O sistema reúne o contexto necessário para a geração.
3. O sistema envia a solicitação ao provedor de IA.
4. O provedor retorna uma questão gerada.
5. O sistema valida a estrutura retornada.
6. O sistema registra a questão com origem `IA`.
7. O sistema atribui o estado `Rascunho`.
8. O rascunho fica disponível para revisão do usuário.

**Alternativas e exceções:**

- Falha do provedor deve impedir a conclusão da geração.
- Uma questão gerada não pode entrar automaticamente como questão definitiva.
- A dificuldade pode ser sugerida ou definida pela IA, mas continua editável pelo usuário.

**Requisitos relacionados:** [[SRS#RF-07 — Geração de questões por IA|RF-07]], [[SRS#RF-09 — Tipos de questão|RF-09]], [[SRS#RF-11 — Dificuldade|RF-11]], [[SRS#RF-13 — Metadados de questão|RF-13]], [[SRS#RF-14 — Origem da questão|RF-14]], [[SRS#RF-73 — Questões geradas como rascunho|RF-73]] e [[SRS#RF-78 — Falha do provedor|RF-78]].

**Regra relacionada:** [[SRS#RN-06 — Questões geradas|RN-06]].

---

### UC-06 — Importar questões

**Objetivo:** adicionar questões ao sistema a partir de dados externos.

**Ator primário:** Usuário.

**Gatilho:** o usuário inicia uma importação.

**Fluxo principal:**

1. O usuário escolhe a origem dos dados.
2. O usuário fornece um arquivo no formato suportado.
3. O sistema interpreta os dados.
4. O sistema valida a estrutura das questões.
5. O sistema verifica possíveis duplicidades.
6. O sistema apresenta conflitos de importação quando existirem.
7. O usuário decide como proceder diante dos conflitos.
8. O sistema registra as questões importadas.
9. As questões recebem origem `importação`.

**Formatos previstos:**

- JSON;
- CSV;
- TXT;
- formatos Anki.

**Requisitos relacionados:** [[SRS#RF-08 — Importação de questões|RF-08]], [[SRS#RF-14 — Origem da questão|RF-14]], [[SRS#RF-133 — Importação|RF-133]], [[SRS#RF-134 — Detecção de duplicidade|RF-134]] e [[SRS#RF-135 — Conflitos de importação|RF-135]].

**Observação:** o detalhamento de importação foi mantido neste documento apenas no nível necessário para o domínio de questões; regras de formatos e mapeamento de campos devem ser detalhadas posteriormente na modelagem de importação.

---

### UC-07 — Revisar questão gerada por IA

**Objetivo:** permitir ao usuário decidir o destino de uma questão gerada por IA que está em estado de rascunho.

**Ator primário:** Usuário.

**Pré-condição:** deve existir uma questão gerada por IA em estado `Rascunho`.

**Gatilho:** o usuário abre um rascunho para revisão.

**Fluxo principal:**

1. O sistema apresenta o rascunho.
2. O usuário revisa conteúdo, tipo, gabarito, dificuldade e metadados.
3. O usuário pode editar o rascunho.
4. O usuário escolhe aprovar ou rejeitar.
5. Em caso de aprovação, o sistema altera o estado para a situação definitiva prevista pelo domínio.
6. Em caso de rejeição, o sistema destrói permanentemente o rascunho.

**Alternativas:**

- O usuário pode editar antes de aprovar.
- A edição pode incluir alteração estrutural da questão.

**Requisitos relacionados:** [[SRS#RF-07 — Geração de questões por IA|RF-07]], [[SRS#RF-73 — Questões geradas como rascunho|RF-73]], [[SRS#RF-74 — Aprovação de questão|RF-74]] e [[SRS#RF-75 — Revisão de correção|RF-75]].

**Regras relacionadas:** [[SRS#RN-06 — Questões geradas|RN-06]] e R-04.

**Decisão de modelagem existente:** rejeitar um rascunho de IA não o envia para a lixeira.

---

### UC-08 — Editar questão

**Objetivo:** alterar uma questão existente sem trocar sua identidade.

**Ator primário:** Usuário.

**Pré-condição:** deve existir uma questão que possa ser editada.

**Gatilho:** o usuário solicita edição da questão.

**Fluxo principal:**

1. O usuário abre a questão.
2. O usuário altera um ou mais dados permitidos.
3. O sistema valida a consistência entre tipo e conteúdo.
4. O sistema persiste a alteração na própria questão.
5. O sistema mantém a identidade da questão.

**Possíveis dados alterados:**

- enunciado;
- opções;
- gabarito/resposta esperada;
- explicação;
- tags;
- referência bibliográfica e página;
- demais metadados previstos;
- dificuldade, quando tratada pelo UC-10;
- classificação temática, quando tratada pelo UC-09.

**Requisitos relacionados:** [[SRS#RF-06 — Criação manual de questões|RF-06]], [[SRS#RF-09 — Tipos de questão|RF-09]], [[SRS#RF-12 — Edição de dificuldade|RF-12]] e [[SRS#RF-13 — Metadados de questão|RF-13]].

**Regra relacionada:** R-05 / edição estrutural.

**Decisão de modelagem existente:** alterações estruturais não criam automaticamente uma nova versão da questão; a entidade original é modificada.

---

### UC-09 — Classificar questão

**Objetivo:** associar uma questão à organização temática do conhecimento.

**Ator primário:** Usuário.

**Pré-condição:** os nós temáticos selecionados devem existir.

**Gatilho:** o usuário solicita a classificação ou alteração da classificação de uma questão.

**Fluxo principal:**

1. O usuário seleciona uma questão.
2. O usuário associa zero ou mais disciplinas, assuntos e/ou subassuntos conforme o modelo permitido.
3. O sistema valida os vínculos.
4. O sistema registra a classificação.
5. O sistema preserva a possibilidade de a questão permanecer sem classificação.
6. Quando uma associação ocorre em nível inferior, o sistema deriva a associação aos níveis superiores conforme a decisão de modelagem vigente.

**Requisitos relacionados:** [[SRS#RF-04 — Associação de questões|RF-04]] e [[SRS#RF-05 — Questões sem classificação|RF-05]].

**Regras relacionadas:** R-03 / independência temática e decisão de associação temática herdada.

**Observação importante:** o DRS permite múltiplas associações, enquanto o modelo conceitual descreve uma hierarquia específica. A forma exata de representar e validar múltiplos vínculos será refinada no modelo de domínio.

---

### UC-10 — Gerenciar dificuldade da questão

**Objetivo:** definir ou alterar a dificuldade atribuída a uma questão.

**Ator primário:** Usuário.

**Ator secundário possível:** Provedor de IA, quando a dificuldade for sugerida/definida pela IA.

**Gatilho:** a dificuldade é definida durante criação ou alterada posteriormente.

**Fluxo principal:**

1. O sistema obtém uma dificuldade proposta pelo usuário ou pela IA.
2. O sistema valida o valor segundo o modelo de dificuldade definido.
3. A dificuldade é associada à questão.
4. O usuário pode alterar o valor posteriormente.

**Requisitos relacionados:** [[SRS#RF-11 — Dificuldade|RF-11]] e [[SRS#RF-12 — Edição de dificuldade|RF-12]].

**Observação:** os valores concretos e a semântica dos níveis de dificuldade ainda precisam ser definidos no refinamento do domínio.

## 7. Relações entre casos de uso

As relações abaixo são funcionais e não pretendem antecipar uma implementação específica.

```mermaid
flowchart TD
    UC4[UC-04 Criar questão manualmente]
    UC5[UC-05 Gerar questão por IA]
    UC6[UC-06 Importar questões]
    UC7[UC-07 Revisar questão gerada por IA]
    UC8[UC-08 Editar questão]
    UC9[UC-09 Classificar questão]
    UC10[UC-10 Gerenciar dificuldade]

    UC5 -->|gera rascunho para| UC7
    UC7 -->|pode realizar| UC8
    UC4 -->|pode realizar| UC9
    UC4 -->|pode realizar| UC10
    UC5 -->|pode definir/sugerir| UC10
    UC6 -->|insere questões para| UC8
```

A leitura correta deste diagrama é de dependência funcional, não de uma tentativa de reproduzir literalmente `include`/`extend` da UML. Os relacionamentos UML formais deverão ser definidos somente quando o detalhamento dos fluxos justificar essa precisão.

## 8. Invariantes e decisões já preservadas

Os casos de uso deste recorte devem respeitar, no mínimo:

1. Questões podem existir sem classificação temática.
2. Questões podem ter múltiplas associações temáticas conforme o modelo permitido.
3. A hierarquia Disciplina → Assunto → Subassunto deve ser preservada.
4. Questões geradas por IA entram inicialmente como `Rascunho`.
5. Rascunhos rejeitados por IA são destruídos permanentemente.
6. A origem da questão distingue manual, IA e importação.
7. A dificuldade pode ser definida pela IA ou pelo usuário e alterada posteriormente.
8. A edição de `QuestionContent` altera a questão original, preservando sua identidade.
9. Tags permanecem como strings livres e não são entidades independentes.
10. A questão mantém uma estrutura de conteúdo coerente com seu tipo.

## 9. Pontos em aberto para o próximo refinamento

### 9.1 Cardinalidades da hierarquia

Existe uma inconsistência entre o texto do modelo conceitual e o seu diagrama Mermaid: a tabela descreve vínculos obrigatórios `1:1`, enquanto o diagrama representa uma Disciplina contendo `0..*` Assuntos e um Assunto contendo `0..*` Subassuntos.

O DRS confirma o vínculo hierárquico, mas não define explicitamente o limite quantitativo de filhos. Essa decisão deve ser resolvida antes de congelar as cardinalidades do modelo de domínio.

### 9.2 Agregado da árvore de conhecimento

`KnowledgeTree` foi identificado como agregado candidato com Disciplina como raiz, mas os casos de uso mostram que Subassunto e Assunto são manipulados individualmente pelo usuário. A fronteira do agregado deve ser validada pelas invariantes que realmente precisam ser garantidas transacionalmente.

### 9.3 Estado definitivo da questão aprovada

O modelo conceitual define explicitamente `Rascunho`, `Aprovado` e `Rejeitado` como possibilidades de `ApprovalStatus`, enquanto a regra de rejeição determina destruição permanente. É necessário decidir se `Rejeitado` precisa persistir como estado ou se representa somente um resultado transitório da revisão.

### 9.4 Classificação múltipla

O DRS permite associação de uma questão a zero ou várias disciplinas, assuntos e subassuntos. O próximo modelo deve definir se combinações arbitrárias são permitidas ou se há invariantes entre níveis da mesma classificação.

### 9.5 Edição de questões já utilizadas

A decisão atual estabelece que a edição altera a questão original. Como questões podem ser referenciadas por tentativas e estatísticas em outros contextos, o impacto dessa decisão deve ser tratado quando os agregados de Simulado e Tentativa forem modelados.

## 10. Próximo artefato de modelagem

O próximo passo não é criar mais diagramas de casos de uso. A partir deste documento, o refinamento deve seguir para:

1. **Agregados e invariantes**, validando principalmente `Question` e `KnowledgeTree`.
2. **Bounded Contexts**, verificando se Organização do Conhecimento deve permanecer como um único contexto ou ser separado de partes do domínio de questões.
3. **Casos de uso transversais**, conectando Questão aos contextos de Simulado, Tentativa e Desempenho.
4. **Diagramas de sequência**, somente para os fluxos que possuírem complexidade relevante.

## 11. Critério de encerramento deste modelo

Este modelo é considerado suficiente para esta etapa quando:

- os objetivos principais do usuário no recorte estiverem identificados;
- nenhum caso de uso depender de uma regra inventada fora do DRS;
- ambiguidades relevantes estiverem registradas como pendências;
- as relações entre criação, IA, importação, edição, classificação e dificuldade estiverem claras;
- o modelo puder ser usado como entrada para o refinamento dos agregados e invariantes.
