# Casos de Uso: Simulados e Tentativas (BC-02)

## 1. Objetivo e escopo

Este documento modela os casos de uso do Bounded Context **Avaliação: Simulados e Tentativas (`BC-02`)**, cobrindo [[SRS#RF-15 — Criação de simulados|RF-15]] a [[SRS#RF-33 — Comparação de tentativas|RF-33]] e [[SRS#RN-01 — Independência das tentativas|RN-01]] a [[SRS#RN-05 — Resposta aberta|RN-05]].

Fontes:
- [[SRS]] — DRS v1.0 consolidado;
- [[context-map]] — fronteiras e contratos com `BC-01`, `BC-03` e `BC-05`;
- [[decisoes-simulados-tentativas]] — decisões `DS-01` a `DS-06`.

## 2. Atores

- **Usuário (Ator primário):** cria simulados, executa tentativas, pausa/retoma, navega entre questões, revisa correções de resposta aberta, altera respostas antes ou após finalizar e consulta/compara resultados.
- **Provedor de IA (Ator secundário, via `BC-05`):** realiza a avaliação assistida de respostas abertas quando solicitado e disponível ([[SRS#RF-10 — Correção de resposta aberta|RF-10]], [[SRS#RN-05 — Resposta aberta|RN-05]]).

## 3. Catálogo de Casos de Uso

| ID | Caso de uso | Requisitos | Objetivo |
|---|---|---|---|
| `UC-11` | Criar simulado manualmente | [[SRS#RF-15 — Criação de simulados\|RF-15]], [[SRS#RF-16 — Seleção manual\|RF-16]], [[SRS#RF-24 — Correção configurável\|RF-24]] | Montar um simulado escolhendo questões individualmente e configurando o momento da correção. |
| `UC-12` | Criar simulado automaticamente por critérios | [[SRS#RF-15 — Criação de simulados\|RF-15]], [[SRS#RF-17 — Seleção automática\|RF-17]] a [[SRS#RF-20 — Mistura de assuntos\|RF-20]], [[SRS#RF-24 — Correção configurável\|RF-24]], [[SRS#RF-44 — Simulado de recuperação\|RF-44]] | Gerar um simulado combinando critérios temáticos, mistura, dificuldade, ineditismo, erros anteriores e pontos fracos. |
| `UC-13` | Iniciar ou refazer tentativa de simulado | [[SRS#RF-29 — Registro completo da tentativa\|RF-29]], [[SRS#RF-30 — Nova tentativa\|RF-30]], [[SRS#RN-01 — Independência das tentativas\|RN-01]], [[SRS#RN-02 — Histórico\|RN-02]] | Iniciar uma nova tentativa independente capturando os `QuestionSnapshot`s vigentes. |
| `UC-14` | Responder questões e navegar durante o simulado | [[SRS#RF-23 — Navegação\|RF-23]], [[SRS#RF-24 — Correção configurável\|RF-24]], [[SRS#RF-25 — Alteração durante o simulado\|RF-25]], [[SRS#RF-52 — Tempo por questão\|RF-52]] | Navegar livremente, registrar ou alterar respostas antes da finalização e contabilizar tempo por questão. |
| `UC-15` | Pausar e retomar tentativa | [[SRS#RF-21 — Pausar simulado\|RF-21]], [[SRS#RF-22 — Retomar simulado\|RF-22]] | Interromper uma tentativa em andamento preservando respostas e tempos acumulados e retomá-la depois. |
| `UC-16` | Finalizar tentativa e avaliar respostas | [[SRS#RF-10 — Correção de resposta aberta\|RF-10]], [[SRS#RF-29 — Registro completo da tentativa\|RF-29]], [[SRS#RF-31 — Histórico de tentativas\|RF-31]], [[SRS#RF-32 — Resultado do simulado\|RF-32]], [[SRS#RN-05 — Resposta aberta\|RN-05]] | Encerrar a tentativa, corrigir questões objetivas e abertas, registrar o modelo de IA (quando aplicável) e consolidar o resultado completo. |
| `UC-17` | Revisar avaliação de resposta aberta | [[SRS#RF-10 — Correção de resposta aberta\|RF-10]], [[SRS#RF-75 — Revisão de correção\|RF-75]], [[SRS#RN-05 — Resposta aberta\|RN-05]] | Aceitar, rejeitar ou editar manualmente a correção de uma resposta aberta realizada por IA. |
| `UC-18` | Alterar resposta após finalização e recalcular tentativa | [[SRS#RF-26 — Alteração após finalização\|RF-26]], [[SRS#RF-27 — Histórico de alteração\|RF-27]], [[SRS#RF-28 — Recalcular tentativa\|RF-28]], [[SRS#RN-03 — Alteração posterior\|RN-03]], [[SRS#RN-04 — Histórico de alteração\|RN-04]] | Modificar uma resposta em tentativa já finalizada, preservando o histórico de alteração e atualizando o resultado original. |
| `UC-19` | Consultar resultado e comparar tentativas | [[SRS#RF-31 — Histórico de tentativas\|RF-31]], [[SRS#RF-32 — Resultado do simulado\|RF-32]], [[SRS#RF-33 — Comparação de tentativas\|RF-33]] | Visualizar todas as métricas da tentativa e compará-la com tentativas anteriores do mesmo simulado. |
| `UC-20` | Excluir simulado ou tentativa | [[SRS#RF-49 — Exclusão de tentativa\|RF-49]], [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]], [[SRS#RF-138 — Lixeira\|RF-138]] | Mover uma tentativa individual ou um simulado (com suas tentativas) para a lixeira. |

## 4. Diagrama de Fluxo dos Casos de Uso

```mermaid
flowchart TD
    UC11["UC-11 Criar simulado manualmente"] --> UC13["UC-13 Iniciar/refazer tentativa"]
    UC12["UC-12 Criar simulado por critérios"] --> UC13
    UC13 --> UC14["UC-14 Responder e navegar"]
    UC14 <--> UC15["UC-15 Pausar e retomar"]
    UC14 --> UC16["UC-16 Finalizar tentativa e avaliar"]
    UC16 --> UC17["UC-17 Revisar correção aberta"]
    UC16 --> UC18["UC-18 Alterar resposta pós-finalização"]
    UC16 --> UC19["UC-19 Consultar e comparar tentativas"]
    UC17 --> UC19
    UC18 --> UC19
```

## 5. Detalhamento dos Casos de Uso

### UC-11 — Criar simulado manualmente
1. O usuário informa o título do simulado e o modo de correção (`AfterEachQuestion` ou `OnFinish` — [[SRS#RF-24 — Correção configurável|RF-24]]).
2. O usuário pesquisa e seleciona individualmente uma ou mais questões elegíveis (`Approved` e `Active` — invariante `Q-11`).
3. O sistema valida que a seleção contém ao menos 1 questão elegível e não possui IDs duplicados.
4. O sistema persiste o agregado `Simulation` com modo `Manual`.

### UC-12 — Criar simulado automaticamente por critérios
1. O usuário define o título, a quantidade desejada de questões (`desiredCount`), o modo de correção e os critérios ([[SRS#RF-18 — Critérios de seleção|RF-18]] a [[SRS#RF-20 — Mistura de assuntos|RF-20]]):
   - se permite mistura de disciplinas e/ou assuntos;
   - nós temáticos alvo;
   - dificuldades desejadas;
   - filtros de histórico: não respondidas, erradas anteriormente, pontos fracos;
   - aleatoriedade.
2. O serviço `QuestionSelectionService` seleciona as questões elegíveis conforme [[decisoes-simulados-tentativas#DS-05 — Semântica dos critérios de seleção automática|DS-05]].
3. Se o número de questões encontradas for zero, o sistema informa o usuário e impede a criação; se for menor que `desiredCount`, apresenta a quantidade disponível para confirmação.
4. O sistema persiste o `Simulation` com os `QuestionId`s selecionados e o `SelectionCriteria` utilizado.

### UC-13 — Iniciar ou refazer tentativa de simulado
1. O usuário seleciona um `Simulation` ativo e solicita iniciar (primeira execução ou nova tentativa — [[SRS#RF-30 — Nova tentativa|RF-30]]).
2. O sistema recupera as questões ativas do simulado e constrói um `QuestionSnapshot` imutável para cada uma ([[decisoes-simulados-tentativas#DS-02 — Momento da captura do QuestionSnapshot|DS-02]]).
3. O sistema cria uma nova instância de `Attempt` com estado `InProgress`, preservando intactas todas as tentativas anteriores ([[SRS#RN-01 — Independência das tentativas|RN-01]], [[SRS#RN-02 — Histórico|RN-02]]).

### UC-14 — Responder questões e navegar durante o simulado
1. Durante `InProgress`, o usuário navega livremente para qualquer questão anterior ou posterior ([[SRS#RF-23 — Navegação|RF-23]]) e pode acessar outras áreas do aplicativo mantendo a tentativa ativa ([[SRS#RF-127 — Navegação durante simulado|RF-127]]).
2. Ao interagir com uma questão, o sistema contabiliza o tempo dedicado àquela questão ([[SRS#RF-52 — Tempo por questão|RF-52]]) e registra a resposta.
3. O usuário pode alterar a resposta quantas vezes desejar antes da finalização ([[SRS#RF-25 — Alteração durante o simulado|RF-25]]).
4. Se o simulado estiver configurado com `AfterEachQuestion`, o usuário pode visualizar o feedback imediato da questão respondida.

### UC-15 — Pausar e retomar tentativa
1. O usuário solicita pausar a tentativa em andamento ([[SRS#RF-21 — Pausar simulado|RF-21]]).
2. O sistema interrompe o cronômetro da questão atual, persiste o índice da questão corrente, as respostas parciais e os tempos acumulados, e muda o estado para `Paused`.
3. Posteriormente, o usuário solicita retomar a tentativa ([[SRS#RF-22 — Retomar simulado|RF-22]]); o sistema restaura o estado exato e retorna para `InProgress`.

### UC-16 — Finalizar tentativa e avaliar respostas
1. O usuário solicita finalizar a tentativa.
2. O sistema avalia todas as questões objetivas comparando a resposta com o gabarito do `QuestionSnapshot`.
3. Para questões de resposta aberta (`OpenEnded`):
   - Se o provedor de IA estiver disponível, solicita avaliação ao agente corretor (`BC-05`), registrando o parecer, o status de acerto/erro e o `aiModel` utilizado ([[SRS#RF-10 — Correção de resposta aberta|RF-10]], [[SRS#RF-29 — Registro completo da tentativa|RF-29]], [[SRS#RN-05 — Resposta aberta|RN-05]]).
   - Se estiver offline ou sem provedor, permite autoavaliação pelo usuário comparando com `expectedAnswer` do snapshot.
4. O sistema transiciona a tentativa para `Completed`, calcula o `AttemptResult` completo ([[SRS#RF-32 — Resultado do simulado|RF-32]]) e emite o evento `AttemptCompleted`.

### UC-17 — Revisar avaliação de resposta aberta
1. Em uma tentativa que contenha questão aberta avaliada pela IA, o usuário inspeciona a correção ([[SRS#RF-75 — Revisão de correção|RF-75]]).
2. O usuário escolhe aceitar a correção, rejeitá-la (invertendo acerto/erro) ou editar manualmente o feedback/nota.
3. Se a revisão ocorrer após a finalização e alterar o acerto/erro da questão, o sistema registra a revisão e recalcula o resultado da tentativa.

### UC-18 — Alterar resposta após finalização e recalcular tentativa
1. Em uma tentativa `Completed`, o usuário seleciona uma questão e informa uma nova resposta ([[SRS#RF-26 — Alteração após finalização|RF-26]]).
2. O sistema registra um item de `AnswerRevision` contendo a resposta anterior, a nova resposta e a data/hora da alteração ([[SRS#RF-27 — Histórico de alteração|RF-27]], [[SRS#RN-04 — Histórico de alteração|RN-04]]).
3. O sistema reavalia a questão, atualiza o `AttemptResult` da própria tentativa original ([[SRS#RF-28 — Recalcular tentativa|RF-28]], [[SRS#RN-03 — Alteração posterior|RN-03]]) e emite `AttemptAnswerAmended`.

### UC-19 — Consultar resultado e comparar tentativas
1. O usuário abre o resultado de uma tentativa `Completed` e visualiza todos os indicadores exigidos por [[SRS#RF-32 — Resultado do simulado|RF-32]]: acertos, erros, precisão, tempo total e médio derivados, desempenho por disciplina/assunto/subassunto/dificuldade, questões erradas e explicações.
2. Quando houver múltiplas tentativas para o mesmo simulado, o sistema apresenta a comparação entre elas (evolução de acertos, precisão, tempo total/médio e mudanças de acerto/erro por questão — [[SRS#RF-33 — Comparação de tentativas|RF-33]]).

### UC-20 — Excluir simulado ou tentativa
1. O usuário solicita excluir uma tentativa individual ([[SRS#RF-49 — Exclusão de tentativa|RF-49]]) ou um simulado inteiro.
2. O sistema move o item (e, no caso de simulado, suas tentativas ativas com o mesmo `TrashBatchId` — [[decisoes-simulados-tentativas#DS-06 — Exclusão de Simulado vs Tentativas|DS-06]]) para a lixeira ([[SRS#RF-138 — Lixeira|RF-138]]).
3. O sistema emite `AttemptTrashed` para que as estatísticas e pontos fracos desconsiderem imediatamente os dados na lixeira ([[SRS#RF-51 — Exclusão das estatísticas|RF-51]]).
