# Modelo Conceitual: Organização de Conhecimento e Questões

## 1. DRS/SDS localizado e documento considerado vigente
O documento utilizado como fonte de verdade para esta análise foi localizado em:
`docs/StudyApp/requirements/SRS.md`

Ele foi identificado como o Documento de Requisitos de Software (DRS), **Versão 1.0**, com status **Consolidado**, definindo o funcionamento de um aplicativo offline-first focado em estudos e simulados.

## 2. Requisitos relevantes para o escopo
* [[SRS#RF-01 — Gerenciamento de disciplinas|RF-01]]: O sistema permite criar, editar e excluir disciplinas. (Conceito: Disciplina)
* [[SRS#RF-02 — Gerenciamento de assuntos|RF-02]]: O sistema permite criar, editar e excluir assuntos vinculados às disciplinas. (Conceitos: Assunto, Disciplina; Regra: Assunto exige vínculo com Disciplina).
* [[SRS#RF-03 — Gerenciamento de subassuntos|RF-03]]: O sistema permite criar, editar e excluir subassuntos. (Conceito: Subassunto).
* [[SRS#RF-04 — Associação de questões|RF-04]]: Associação de questões a zero ou várias disciplinas, assuntos e subassuntos conforme o modelo. (Relação e Cardinalidade).
* [[SRS#RF-05 — Questões sem classificação|RF-05]]: Permite questões sem classificação (sem associação temática).
* [[SRS#RF-06 — Criação manual de questões|RF-06]] a [[SRS#RF-08 — Importação de questões|RF-08]]: Criação de questões por via manual, IA ou importação.
* [[SRS#RF-09 — Tipos de questão|RF-09]] e [[SRS#RF-10 — Correção de resposta aberta|RF-10]]: Tipos de questão suportados (múltipla escolha única/múltipla, V/F, resposta aberta avaliada por IA). (Conceito: Tipo e Estrutura da Questão).
* [[SRS#RF-11 — Dificuldade|RF-11]] e [[SRS#RF-12 — Edição de dificuldade|RF-12]]: Dificuldade pode ser definida pelo usuário ou IA, e alterada posteriormente.
* [[SRS#RF-13 — Metadados de questão|RF-13]]: Questão deve armazenar metadados: tags, referência bibliográfica, página, explicação, data de criação, origem.
* [[SRS#RF-14 — Origem da questão|RF-14]]: Origem da questão deve distinguir: manual, IA, importação.
* [[SRS#RN-06 — Questões geradas|RN-06]]: Questões geradas por IA permanecem como rascunho até aprovação. (Conceito: Estado/Status da Questão).

## 3. Conceitos identificados
1. **Disciplina**: Grande área do conhecimento (ex: Matemática, Direito Penal). Responsável pela organização de mais alto nível do estudo.
2. **Assunto**: Subdivisão temática de uma disciplina. Detalha o escopo do conhecimento.
3. **Subassunto**: Nível de organização mais granular vinculado a um assunto.
4. **Questão**: Unidade central de avaliação de conhecimento. Contém o enunciado, a estrutura de resolução (opções/gabarito) e metadados auxiliares de estudo (explicação, referência).
5. **Classificação Temática**: O vínculo que liga a Questão à hierarquia de conhecimento.
6. **Conteúdo da Questão (Implícito no RF-09)**: A estrutura que varia conforme o tipo da questão (múltipla escolha, V/F, aberta). Determina como a questão é apresentada e validada.
7. **Status de Aprovação**: Estado da questão que a diferencia entre um rascunho (gerado por IA pendente de revisão, [[SRS#RN-06 — Questões geradas|RN-06]]) e uma questão válida e definitiva.
8. **Explicação**: Texto opcional que detalha o porquê do gabarito estar correto, auxiliando na aprendizagem.
9. **Referência Bibliográfica e Página**: Origem documental de onde o conteúdo da questão foi extraído para embasamento do usuário.

## 4. Entidades candidatas
* **Disciplina**: Precisa de identidade. Seu nome pode ser alterado e ela pode mudar ao longo do tempo, mas ela permanece sendo a mesma no histórico do usuário e nas estatísticas ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]).
* **Assunto**: Precisa de identidade própria. Seus atributos (como nome) podem mudar de forma independente da Disciplina.
* **Subassunto**: Precisa de identidade própria pelo mesmo motivo.
* **Questão**: É a entidade mais forte do domínio. Precisa de identidade imutável. Uma questão é referenciada em históricos, simulados e estatísticas de tentativas. Seus atributos (dificuldade, explicação, tags) podem ser corrigidos/editados, mas sua identidade persiste para que o histórico não seja invalidado.

## 5. Value Objects candidatos
| Conceito | Justificativa |
| -------- | ------------- |
| **QuestionContent** | Representa o conteúdo (enunciado, opções, gabarito ou resposta esperada) dependendo do Tipo da Questão. A integridade da questão depende do estado coerente destes dados em bloco. |
| **OriginInfo** | Agrupa os dados de Origem (Manual, IA, Importação) com a data de criação. |
| **Bibliography** | Agrupa a string de referência bibliográfica e a página ([[SRS#RF-13 — Metadados de questão\|RF-13]]), conceitos que só fazem sentido juntos. |
| **Difficulty** | Atributo classificador e comparável, sem necessidade de identidade. |
| **ApprovalStatus** | Representa o estado (Rascunho, Aprovado) decorrente da [[SRS#RN-06 — Questões geradas\|RN-06]]. A rejeição não é um estado: move a questão para a lixeira ([[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA\|D-03]]). |

## 6. Relacionamentos
| Origem | Relação | Destino | Cardinalidade | Significado |
| ------ | ------- | ------- | ------------- | ----------- |
| Assunto | Pertence a | Disciplina | N:1 | Cada Assunto pertence a exatamente uma Disciplina; uma Disciplina tem 0..* Assuntos ([[decisoes-organizacao-conhecimento#D-01 — Cardinalidade da hierarquia\|D-01]]). |
| Subassunto | Pertence a | Assunto | N:1 | Cada Subassunto pertence a exatamente um Assunto; um Assunto tem 0..* Subassuntos ([[decisoes-organizacao-conhecimento#D-01 — Cardinalidade da hierarquia\|D-01]]). |
| Questão | Classificada em | Conhecimento (Nó) | N:M | A questão vinculada a um nó inferior (ex: Subassunto) infere automaticamente a associação aos nós ascendentes. |
| Questão | Possui | QuestionContent | 1:1 | Composição forte da estrutura de avaliação. |

## 7. Regras e invariantes
| ID | Regra | Conceitos envolvidos | Requisito de origem |
| -- | ----- | -------------------- | ------------------- |
| R-01 | Obrigação do Rascunho | Questão, ApprovalStatus, OriginInfo | [[SRS#RN-06 — Questões geradas\|RN-06]], [[SRS#RF-73 — Questões geradas como rascunho\|RF-73]] |
| R-02 | Hierarquia de Assuntos | Disciplina, Assunto | [[SRS#RF-02 — Gerenciamento de assuntos\|RF-02]] |
| R-03 | Independência Temática | Questão, Conhecimento | [[SRS#RF-05 — Questões sem classificação\|RF-05]] |
| R-04 | Rejeição de Rascunho vai para a Lixeira | Questão, ApprovalStatus | [[SRS#RF-138 — Lixeira\|RF-138]], [[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA\|D-03]] |
| R-05 | Edição Estrutural | Questão, QuestionContent | Decisão de Modelagem |

* **R-04**: Rejeitar um rascunho o move para a lixeira, como qualquer exclusão; restaurado, ele volta como Rascunho ([[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA|D-03]], revoga a versão anterior desta regra).
* **R-05**: A edição do gabarito ou opções de uma questão altera a entidade original, e não cria uma nova versão.

## 8. Decisões de modelagem consolidadas
1. **Associação Temática Herdada:** A associação da questão ocorre em um nível específico (ex: Subassunto), inferindo automaticamente o pertencimento à Disciplina pai e Assunto pai para fins de estatística.
2. **Ciclo de vida de Tags:** Tags não são entidades com identidade própria; são strings livres inseridas e gerenciadas pelo usuário na própria questão.
3. **Aprovação de Questões Rascunho ([[SRS#RN-06 — Questões geradas|RN-06]]):** Ao rejeitar uma questão gerada por IA, ela é enviada para a lixeira ([[decisoes-organizacao-conhecimento#D-03 — Rejeição de rascunho gerado por IA|D-03]]).
4. **Edição Pós-Uso:** Alterar o conteúdo (`QuestionContent`) de uma questão já resolvida altera o registro original na base; a Tentativa preserva o que foi apresentado por meio de um snapshot ([[decisoes-organizacao-conhecimento#D-05 — Edição de questões já utilizadas|D-05]]).

## 9. Possíveis Aggregates
* **Aggregate: Question**
  * **Root**: Questão.
  * **Objetos pertencentes**: QuestionContent, Bibliography, OriginInfo, Tags, Difficulty, ApprovalStatus.
  * **Motivo da fronteira**: A Questão é uma fronteira transacional óbvia. Você não edita as opções de resposta isoladamente num vácuo, você edita a *Questão*. Alterar o gabarito ou as opções tem impactos semânticos na validade do bloco inteiro.
  * **Invariantes protegidas**: A questão não pode ter gabarito nulo; Se for tipo V/F as opções só podem ser booleanas; Questões vindas da IA entram obrigatoriamente com o `ApprovalStatus` de "Rascunho".
* **Aggregate: KnowledgeTree (Árvore de Conhecimento)** — **descartado.**
  * Disciplina, Assunto e Subassunto passaram a ser agregados independentes, com referência ao pai por ID ([[decisoes-organizacao-conhecimento#D-02 — Fronteira dos agregados da hierarquia|D-02]]). Ver [[modelo-dominio-questoes]].

## 10. Possíveis fronteiras de Bounded Context
1. **Contexto de Organização do Conhecimento (Core Domain):**
   * **Responsabilidade:** Estruturar as Disciplinas, a criação do banco de Questões, validação de regras de gabarito e ciclo de vida de aprovação.
   * **Linguagem ubíqua:** Questão, Enunciado, Rascunho, Assunto, Dificuldade.

## 11. Diagrama Mermaid
```mermaid
classDiagram
    class Disciplina {
        +String name
    }
    
    class Assunto {
        +String name
    }
    
    class Subassunto {
        +String name
    }

    class Questao {
        +Difficulty difficulty
        +ApprovalStatus status
        +String explanation
        +List~String~ tags
    }

    class QuestionContent {
        <<Value Object>>
        +QuestionType type
        +String prompt
        +Object optionsAndAnswers
    }

    class Bibliography {
        <<Value Object>>
        +String reference
        +String page
    }

    class OriginInfo {
        <<Value Object>>
        +OriginSource source
        +DateTime createdAt
    }

    Assunto "0..*" --> "1" Disciplina : pertence a
    Subassunto "0..*" --> "1" Assunto : pertence a

    Questao *-- "1" QuestionContent : has content
    Questao *-- "0..1" Bibliography : has
    Questao *-- "1" OriginInfo : originates from
    
    Questao "0..*" --> "0..*" Disciplina : relates to
    Questao "0..*" --> "0..*" Assunto : relates to
    Questao "0..*" --> "0..*" Subassunto : relates to
```

## 12. Refinamento posterior
Este modelo conceitual foi refinado em [[modelo-dominio-questoes]], aplicando as decisões de [[decisoes-organizacao-conhecimento]].

