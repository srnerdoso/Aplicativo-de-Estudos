# Casos de Uso: Desempenho, Estatísticas e Pontos Fracos (BC-03)

## 1. Objetivo e escopo

Este documento modela os casos de uso do Bounded Context **Desempenho e Pontos Fracos (`BC-03`)**, cobrindo [[SRS#RF-34 — Consulta histórica|RF-34]] a [[SRS#RF-53 — Dashboard|RF-53]] e [[SRS#RN-18 — Recuperação|RN-18]] a [[SRS#RN-21 — Dados derivados|RN-21]].

## 2. Catálogo de Casos de Uso

| ID | Caso de uso | Requisitos | Objetivo |
|---|---|---|---|
| `UC-21` | Consultar dashboard e desempenho por período e dimensões | [[SRS#RF-34 — Consulta histórica\|RF-34]] a [[SRS#RF-36 — Dimensões estatísticas\|RF-36]], [[SRS#RF-52 — Tempo por questão\|RF-52]], [[SRS#RF-53 — Dashboard\|RF-53]] | Visualizar indicadores globais, atividade recente e desempenho detalhado por disciplina, assunto, subassunto, dificuldade e tipo de questão no período selecionado. |
| `UC-22` | Analisar evolução temporal de desempenho | [[SRS#RF-35 — Período selecionável\|RF-35]], [[SRS#RF-42 — Evolução\|RF-42]] | Acompanhar séries históricas de acurácia, volume de questões, tempo médio e evolução por disciplina/assunto. |
| `UC-23` | Configurar parâmetros de detecção de pontos fracos | [[SRS#RF-39 — Pesos configuráveis\|RF-39]], [[SRS#RF-40 — Dados mínimos\|RF-40]] | Ajustar os pesos dos 5 fatores de ponto fraco e a quantidade mínima de respostas ($N_{\min}$). |
| `UC-24` | Identificar e monitorar recuperação de pontos fracos | [[SRS#RF-37 — Identificação de pontos fracos\|RF-37]], [[SRS#RF-38 — Fatores de ponto fraco\|RF-38]], [[SRS#RF-41 — Intensidade\|RF-41]], [[SRS#RF-45 — Recuperação de ponto fraco\|RF-45]] a [[SRS#RF-47 — Histórico de recuperação\|RF-47]], [[SRS#RN-18 — Recuperação\|RN-18]] a [[SRS#RN-20 — Histórico de pontos fracos\|RN-20]] | Calcular automaticamente pontos fracos com intensidade, rastrear os acertos consecutivos ponderados por dificuldade e preservar o histórico de pontos fracos recuperados. |
| `UC-25` | Revisar questões erradas com filtros | [[SRS#RF-43 — Revisão de questões erradas\|RF-43]] | Listar e revisar questões erradas filtrando por período, disciplina, assunto, subassunto, dificuldade ou tipo. |
| `UC-26` | Gerar simulado de recuperação | [[SRS#RF-44 — Simulado de recuperação\|RF-44]], [[SRS#RF-45 — Recuperação de ponto fraco\|RF-45]] | Criar uma sessão de revisão/simulado priorizando questões anteriormente erradas e nós com pontos fracos ativos. |
| `UC-27` | Solicitar análise pedagógica de desempenho por IA | [[SRS#RF-48 — Análise por IA\|RF-48]], [[SRS#RN-11 — Contexto mínimo\|RN-11]] | Obter diagnóstico da IA sobre padrões de erro, assuntos prioritários e sugestões de novas questões. |
| `UC-28` | Excluir histórico de desempenho e reconstruir estatísticas | [[SRS#RF-49 — Exclusão de tentativa\|RF-49]] a [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]], [[SRS#RN-21 — Dados derivados\|RN-21]] | Mover todas as tentativas para a lixeira (ou expurgá-las) e recalcular imediatamente as estatísticas sem influência de dados excluídos. |

## 3. Detalhamento dos Casos de Uso

### UC-21 — Consultar dashboard e desempenho por período e dimensões
1. O usuário abre o Dashboard ([[SRS#RF-53 — Dashboard|RF-53]]) ou a tela de Estatísticas.
2. O usuário seleciona o período de análise (todo o histórico [[SRS#RF-34 — Consulta histórica|RF-34]] ou intervalo customizado [[SRS#RF-35 — Período selecionável|RF-35]]).
3. O sistema agrega apenas as tentativas `Completed` e `Active` ([[SRS#RF-51 — Exclusão das estatísticas|RF-51]]) e exibe acurácia, total de questões, tempo total e tempo médio por questão ([[SRS#RF-52 — Tempo por questão|RF-52]]) nas 5 dimensões: disciplina, assunto, subassunto, dificuldade e tipo de questão ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]).

### UC-22 — Analisar evolução temporal de desempenho
1. O usuário seleciona o período e a granularidade temporal (diária, semanal ou mensal).
2. O sistema projeta as séries temporais de acurácia, quantidade de questões respondidas, tempo médio por questão e desempenho por disciplina e por assunto ([[SRS#RF-42 — Evolução|RF-42]]).

### UC-23 — Configurar parâmetros de detecção de pontos fracos
1. O usuário altera os pesos dos 5 fatores ($w_{\text{acc}}, w_{\text{err}}, w_{\text{rec}}, w_{\text{diff}}, w_{\text{time}}$ — [[SRS#RF-39 — Pesos configuráveis|RF-39]]) e/ou a quantidade mínima de respostas $N_{\min}$ ([[SRS#RF-40 — Dados mínimos|RF-40]]).
2. O sistema valida que todos os pesos são $\ge 0$, que a soma dos pesos é $> 0$ e que $N_{\min} \ge 1$.
3. O sistema persiste a configuração e reexecuta a projeção de pontos fracos.

### UC-24 — Identificar e monitorar recuperação de pontos fracos
1. A cada tentativa finalizada, alterada ou excluída, o sistema calcula o índice $S_k$ para cada nó temático com $N_k \ge N_{\min}$ conforme [[decisoes-desempenho-pontos-fracos#DD-03 — Algoritmo matemático dos pontos fracos e pesos configuráveis|DD-03]].
2. Nós com $S_k \ge 0{,}40$ recebem um registro `WeakPoint` ativo com sua `WeakPointIntensity` (`Low`, `Moderate`, `High`, `Critical` — [[decisoes-desempenho-pontos-fracos#DD-04 — Níveis de intensidade do ponto fraco|DD-04]]).
3. A cada nova resposta correta em questão associada ao nó em estado de ponto fraco ativo, o sistema incrementa `consecutiveCorrectCount` e soma o peso da dificuldade em `weightedRecoveryScore` ([[decisoes-desempenho-pontos-fracos#DD-05 — Regra de recuperação ponderada pela dificuldade (RN-18 e RN-19)|DD-05]]).
4. Quando `consecutiveCorrectCount >= 3` e `weightedRecoveryScore >= 3.0`, o ponto fraco é marcado como `Recovered` e mantido no histórico de recuperação ([[SRS#RF-47 — Histórico de recuperação|RF-47]], [[SRS#RN-20 — Histórico de pontos fracos|RN-20]]).

### UC-25 — Revisar questões erradas com filtros
1. O usuário acessa a revisão de questões erradas ([[SRS#RF-43 — Revisão de questões erradas|RF-43]]) e aplica filtros opcionais (disciplina, assunto, subassunto, dificuldade, tipo de questão, período, apenas último erro vs qualquer erro histórico).
2. O sistema lista as questões correspondentes com a resposta dada pelo usuário, o gabarito e a explicação.

### UC-26 — Gerar simulado de recuperação
1. A partir da lista de pontos fracos ativos ou da revisão de erradas, o usuário solicita criar um simulado de recuperação ([[SRS#RF-44 — Simulado de recuperação|RF-44]]).
2. O sistema invoca `BC-02` (`UC-12`) pré-configurando `SelectionCriteria` com os nós de pontos fracos ativos e priorizando questões anteriormente erradas.

### UC-27 — Solicitar análise pedagógica de desempenho por IA
1. O usuário solicita uma análise por IA do seu desempenho ([[SRS#RF-48 — Análise por IA|RF-48]]).
2. O sistema compõe o contexto mínimo ([[SRS#RN-11 — Contexto mínimo|RN-11]]) contendo o resumo estatístico por dimensão, pontos fracos ativos e amostra de erros recentes, e aciona o agente especialista de análise de desempenho em `BC-05`.
3. A IA retorna diagnóstico de padrões de erro, assuntos recomendados para estudo e sugestão de geração de novas questões (que, se aceitas, seguem `UC-05` entrando como `Draft`).

### UC-28 — Excluir histórico de desempenho e reconstruir estatísticas
1. O usuário solicita excluir uma tentativa individual ([[SRS#RF-49 — Exclusão de tentativa|RF-49]]) ou todo o histórico de tentativas ([[SRS#RF-50 — Exclusão do histórico|RF-50]]).
2. As tentativas afetadas são movidas para a lixeira em `BC-02` com um `TrashBatchId`.
3. O serviço `PerformanceProjectionService` reconstrói imediatamente as métricas e os pontos fracos ignorando todas as tentativas na lixeira ([[SRS#RF-51 — Exclusão das estatísticas|RF-51]], [[SRS#RN-21 — Dados derivados|RN-21]]).
