# Modelagem de Desempenho, Estatísticas e Pontos Fracos (BC-03) - Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registrar as decisões matemáticas e de domínio (`DD-01` a `DD-06`), especificar os casos de uso (`UC-21` a `UC-28`) e construir o Modelo de Domínio Tático de Desempenho e Pontos Fracos (`BC-03`), cobrindo `RF-34` a `RF-53` e `RN-18` a `RN-21`, além de fechar as pendências `PA-01` e `PA-02` de `modelo-dominio-questoes.md`.

**Architecture:** Três artefatos novos no vault Obsidian `docs/StudyApp/` mais atualização de `modelo-dominio-questoes.md`: (1) `docs/StudyApp/decisions/decisoes-desempenho-pontos-fracos.md`; (2) `docs/StudyApp/modeling/usecases/desempenho-pontos-fracos.md`; (3) `docs/StudyApp/modeling/domain/modelo-dominio-desempenho.md`; (4) fechamento de `PA-01` e `PA-02` em `modelo-dominio-questoes.md` e validação de links.

**Tech Stack:** Markdown, wikilinks do Obsidian (`[[Arquivo#Heading|Rótulo]]`), Mermaid (`flowchart`, `classDiagram`, `stateDiagram-v2`), LaTeX/KaTeX para fórmulas matemáticas, PowerShell para verificações.

## Global Constraints

- Fonte normativa: `docs/StudyApp/requirements/SRS.md` — não modificar.
- Padrão de link: `[[SRS#<Heading exato>|<ID>]]` com travessão `—` (U+2014).
- **Dentro de tabelas Markdown**, escapar o pipe do alias: `[[SRS#RF-34 — Consulta histórica\|RF-34]]`.
- Diagramas em Mermaid (`DR-02` do SRS). Modelagem formal seletiva (`DR-03`).
- Não introduzir requisitos funcionais novos.
- O domínio não conhece SQLite ou Gemini (`SRS §25`).
- Arquivos novos em UTF-8 com fim de linha LF.

---

### Task 1: Registro de Decisões de Desempenho e Pontos Fracos (DD-01 a DD-06)

**Files:**
- Create: `docs/StudyApp/decisions/decisoes-desempenho-pontos-fracos.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-34` a `RF-53`, `RN-18` a `RN-21`, §27), `modelo-dominio-questoes.md` (`PA-01`, `PA-02`), `decisoes-simulados-tentativas.md` (`DS-02`).
- Produces:
  - Arquivo `decisoes-desempenho-pontos-fracos` com 6 headings exatos:
    - `DD-01 — Escala de DifficultyLevel e resolução de PA-01`
    - `DD-02 — Classificação temática nas estatísticas e resolução de PA-02`
    - `DD-03 — Algoritmo matemático dos pontos fracos e pesos configuráveis`
    - `DD-04 — Níveis de intensidade do ponto fraco`
    - `DD-05 — Regra de recuperação ponderada pela dificuldade (RN-18 e RN-19)`
    - `DD-06 — Reconstrução de dados derivados e exclusão de histórico (RN-21 e RF-51)`

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Registro de Decisões: Desempenho, Estatísticas e Pontos Fracos (BC-03)

**Status:** Aceitas
**Data:** 2026-10-28
**Origem:** seção 7 (`RF-34` a `RF-53`), seção 16 (`RN-18` a `RN-21`), seção 27 ("algoritmo matemático dos pontos fracos", "modelo de pesos configuráveis") do [[SRS]] e pendências `PA-01` e `PA-02` de [[modelo-dominio-questoes]].

---

### DD-01 — Escala de DifficultyLevel e resolução de PA-01

**Contexto:** [[SRS#RF-11 — Dificuldade|RF-11]], [[SRS#RF-36 — Dimensões estatísticas|RF-36]], [[SRS#RF-38 — Fatores de ponto fraco|RF-38]], [[SRS#RF-46 — Peso da dificuldade na recuperação|RF-46]] e [[SRS#RN-19 — Dificuldade|RN-19]] exigem uma escala discreta e comparável para a dificuldade.

**Decisão:**
- `DifficultyLevel` possui três valores canônicos:
  - `Easy` (Fácil) — peso numérico base $d = 1{,}0$;
  - `Medium` (Média) — peso numérico base $d = 1{,}5$;
  - `Hard` (Difícil) — peso numérico base $d = 2{,}0$.
- Quando uma questão não tiver dificuldade atribuída (`difficulty == null`), os cálculos estatísticos de ponto fraco e recuperação adotam o valor neutro equivalente a `Medium` ($d = 1{,}5$), enquanto a dimensão estatística por dificuldade ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]) agrupa tais questões sob a categoria `Unrated` (Sem dificuldade definida).

**Resolve:** pendência `PA-01` de [[modelo-dominio-questoes]].

---

### DD-02 — Classificação temática nas estatísticas e resolução de PA-02

**Contexto:** `PA-02` questionava como as estatísticas por dimensão ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]) reagem quando uma questão é reclassificada ou quando um nó vai para a lixeira.

**Decisão:**
- O `QuestionSnapshot` em cada `Attempt` armazena `effectiveNodes: KnowledgeNodeRef[]` no instante da tentativa (para preservar o resultado imutável exibido na tela de revisão da tentativa — [[SRS#RF-32 — Resultado do simulado|RF-32]]).
- Já para as **estatísticas globais e detecção de pontos fracos** (`BC-03`, [[SRS#RF-34 — Consulta histórica|RF-34]] a [[SRS#RF-42 — Evolução|RF-42]]), como elas são **dados derivados reconstruíveis** ([[SRS#RN-21 — Dados derivados|RN-21]]) e dados na lixeira não devem influenciar estatísticas ([[SRS#RF-51 — Exclusão das estatísticas|RF-51]]), o cálculo utiliza a classificação efetiva atual da questão (`ClassificationPolicy.effectiveNodes`), fazendo fallback para `snapshot.effectiveNodes` apenas se a questão original tiver sido excluída permanentemente, filtrando quaisquer nós atualmente na lixeira.

**Resolve:** pendência `PA-02` de [[modelo-dominio-questoes]].

---

### DD-03 — Algoritmo matemático dos pontos fracos e pesos configuráveis

**Contexto:** [[SRS#RF-37 — Identificação de pontos fracos|RF-37]] a [[SRS#RF-40 — Dados mínimos|RF-40]] exigem identificar pontos fracos por nó temático (`Discipline`, `Subject` ou `Subtopic`) considerando 5 fatores com pesos configuráveis e uma quantidade mínima configurável de respostas ($N_{\min}$).

**Decisão:**
- Para um nó temático $k$ com $N_k$ respostas válidas (em tentativas `Completed` e `Active`), ele só é elegível à análise se $N_k \ge N_{\min}$ (padrão configurável: $N_{\min} = 5$, [[SRS#RF-40 — Dados mínimos|RF-40]]).
- Os 5 fatores normalizados no intervalo $[0, 1]$ (onde valores maiores indicam maior fragilidade) são:
  1. **Taxa de erro ($F_{\text{acc}}$):** $1 - \frac{\text{acertos}_k}{N_k}$ (inverso da acurácia — [[SRS#RF-38 — Fatores de ponto fraco|RF-38]]).
  2. **Volume de erros ($F_{\text{err}}$):** $\min\left(1, \frac{\text{erros}_k}{E_{\text{sat}}}\right)$, onde $E_{\text{sat}}$ é o patamar de saturação de erros (padrão: $10$).
  3. **Recência dos erros ($F_{\text{rec}}$):** média exponencialmente decrescente $\frac{\sum_{i=1}^{N_k} e^{-\lambda \cdot \Delta t_i} \cdot \mathbb{I}(\text{erro}_i)}{\sum_{i=1}^{N_k} e^{-\lambda \cdot \Delta t_i}}$, onde $\Delta t_i$ é a idade da resposta em dias ($\lambda = \ln(2)/14$, meia-vida de 14 dias).
  4. **Penalidade por dificuldade ($F_{\text{diff}}$):** errar questões fáceis pesa mais como ponto fraco do que errar difíceis; para cada erro usa-se $p(\text{Easy}) = 1{,}0$, $p(\text{Medium}) = 0{,}7$, $p(\text{Hard}) = 0{,}4$, calculando a média nos erros do nó.
  5. **Pressão de tempo ($F_{\text{time}}$):** $\min\left(1, \max\left(0, \frac{\bar{t}_k - T_{\text{ref}}}{T_{\text{max}} - T_{\text{ref}}}\right)\right)$, onde $\bar{t}_k$ é o tempo médio por questão no nó ($T_{\text{ref}} = 60\text{s}$, $T_{\text{max}} = 240\text{s}$).
- O **Índice de Ponto Fraco ($S_k \in [0, 1]$)** é a média ponderada pelos pesos configuráveis $W = (w_{\text{acc}}, w_{\text{err}}, w_{\text{rec}}, w_{\text{diff}}, w_{\text{time}})$ com $w_j \ge 0$ e $\sum w_j > 0$ ([[SRS#RF-39 — Pesos configuráveis|RF-39]]):
  $$S_k = \frac{w_{\text{acc}} F_{\text{acc}} + w_{\text{err}} F_{\text{err}} + w_{\text{rec}} F_{\text{rec}} + w_{\text{diff}} F_{\text{diff}} + w_{\text{time}} F_{\text{time}}}{w_{\text{acc}} + w_{\text{err}} + w_{\text{rec}} + w_{\text{diff}} + w_{\text{time}}}$$
- Pesos padrão iniciais: $w_{\text{acc}} = 0{,}35$, $w_{\text{err}} = 0{,}20$, $w_{\text{rec}} = 0{,}20$, $w_{\text{diff}} = 0{,}15$, $w_{\text{time}} = 0{,}10$.

---

### DD-04 — Níveis de intensidade do ponto fraco

**Contexto:** [[SRS#RF-41 — Intensidade|RF-41]] exige que pontos fracos possuam níveis de intensidade.

**Decisão:**
- Um nó elegível ($N_k \ge N_{\min}$) com $S_k \ge 0{,}40$ é classificado como `WeakPoint` ativo, com `WeakPointIntensity`:
  - `Low` (Leve): $0{,}40 \le S_k < 0{,}60$;
  - `Moderate` (Moderada): $0{,}60 \le S_k < 0{,}75$;
  - `High` (Alta): $0{,}75 \le S_k < 0{,}90$;
  - `Critical` (Crítica): $S_k \ge 0{,}90$.

---

### DD-05 — Regra de recuperação ponderada pela dificuldade (RN-18 e RN-19)

**Contexto:** [[SRS#RF-45 — Recuperação de ponto fraco|RF-45]] e [[SRS#RN-18 — Recuperação|RN-18]] estabelecem que "após três respostas corretas consecutivas, um ponto fraco é considerado recuperado", enquanto [[SRS#RF-46 — Peso da dificuldade na recuperação|RF-46]] e [[SRS#RN-19 — Dificuldade|RN-19]] determinam que "a dificuldade deve influenciar o peso dos acertos durante a recuperação".

**Decisão:**
- A recuperação exige **simultaneamente**:
  1. `consecutiveCorrectCount >= 3` (três ou mais acertos consecutivos sem nenhum erro intermediário após o ponto fraco ter sido detectado — [[SRS#RN-18 — Recuperação|RN-18]]); **e**
  2. `weightedRecoveryScore >= 3.0`, onde cada acerto consecutivo soma um peso proporcional à dificuldade da questão respondida ([[SRS#RN-19 — Dificuldade|RN-19]], [[SRS#RF-46 — Peso da dificuldade na recuperação|RF-46]]):
     - Acerto em questão `Easy`: $+0{,}75$;
     - Acerto em questão `Medium` (ou `Unrated`): $+1{,}00$;
     - Acerto em questão `Hard`: $+1{,}50$.
- **Efeito prático:** 3 acertos consecutivos em questões `Medium` ($3 \times 1{,}00 = 3{,}00$) ou `Hard` ($3 \times 1{,}50 = 4{,}50 \ge 3{,}00$) recuperam imediatamente no 3º acerto consecutivo; já se o usuário responder apenas questões `Easy`, 3 acertos somam $2{,}25 < 3{,}00$, exigindo 4 acertos consecutivos fáceis ($4 \times 0{,}75 = 3{,}00$) ou a combinação com ao menos uma questão média/difícil. Qualquer erro zera `consecutiveCorrectCount` e `weightedRecoveryScore`.
- Ao atingir a recuperação, o ponto fraco transiciona para `Recovered`, permanecendo disponível no histórico de recuperação ([[SRS#RF-47 — Histórico de recuperação|RF-47]], [[SRS#RN-20 — Histórico de pontos fracos|RN-20]]). Se novos erros futuros voltarem a elevar $S_k \ge 0{,}40$, um novo ciclo de ponto fraco é aberto preservando o registro histórico anterior.

---

### DD-06 — Reconstrução de dados derivados e exclusão de histórico (RN-21 e RF-51)

**Contexto:** [[SRS#RN-21 — Dados derivados|RN-21]] define que estatísticas e pontos fracos são reconstruíveis e não precisam ser sincronizados; [[SRS#RF-49 — Exclusão de tentativa|RF-49]] a [[SRS#RF-51 — Exclusão das estatísticas|RF-51]] exigem que tentativas ou todo o histórico excluídos não influenciem estatísticas.

**Decisão:**
- `PerformanceProjectionService` reconstrói deterministicamente o estado de desempenho e a máquina de estados de `WeakPoint` a partir da sequência cronológica de tentativas `Completed` e `Active`.
- Sempre que uma tentativa é concluída (`AttemptCompleted`), alterada pós-finalização (`AttemptAnswerAmended`), enviada à lixeira (`AttemptTrashed`), restaurada (`AttemptRestored`) ou quando o histórico é limpo ([[SRS#RF-50 — Exclusão do histórico|RF-50]]), a projeção local dos nós afetados é recalculada.
~~~~

- [x] **Step 2: Verificar os 6 headings de decisão**

Run:
```powershell
Select-String -Path "docs\StudyApp\decisions\decisoes-desempenho-pontos-fracos.md" -Pattern "^### DD-0[1-6] — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `6`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/decisions/decisoes-desempenho-pontos-fracos.md
git commit -m "docs: record modeling decisions DD-01 to DD-06 for performance and weak points"
```

---

### Task 2: Especificar os Casos de Uso de Desempenho e Pontos Fracos (UC-21 a UC-28)

**Files:**
- Create: `docs/StudyApp/modeling/usecases/desempenho-pontos-fracos.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-34` a `RF-53`, `RN-18` a `RN-21`), `decisoes-desempenho-pontos-fracos.md`.
- Produces: casos de uso `UC-21` a `UC-28` no arquivo `desempenho-pontos-fracos`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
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
~~~~

- [x] **Step 2: Verificar os 8 casos de uso (`UC-21` a `UC-28`)**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\usecases\desempenho-pontos-fracos.md" -Pattern "^### UC-2[1-8] — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `8`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/usecases/desempenho-pontos-fracos.md
git commit -m "docs: add use cases UC-21 to UC-28 for performance and weak points"
```

---

### Task 3: Criar o Modelo de Domínio Tático de Desempenho e Pontos Fracos

**Files:**
- Create: `docs/StudyApp/modeling/domain/modelo-dominio-desempenho.md`

**Interfaces:**
- Consumes: `SRS.md`, `decisoes-desempenho-pontos-fracos.md`, `desempenho-pontos-fracos.md`, `modelo-dominio-questoes.md`, `modelo-dominio-simulados.md`.
- Produces:
  - Arquivo `modelo-dominio-desempenho`;
  - Entidades/Projeções `WeakPointRecord`, `RecoveryProgress`, `WeakPointDetectionConfig`, `PerformanceSummary`, `EvolutionPoint`;
  - Invariantes `P-01` a `P-10`;
  - Serviços `WeakPointScoringPolicy`, `RecoveryProgressionPolicy`, `PerformanceProjectionService`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Modelo de Domínio Tático: Desempenho, Estatísticas e Pontos Fracos (BC-03)

## 1. Objetivo e escopo

Este documento especifica o modelo de domínio tático do contexto **Desempenho e Pontos Fracos (`BC-03`)**, implementando os casos de uso de [[desempenho-pontos-fracos]] e as decisões de [[decisoes-desempenho-pontos-fracos]].

Conforme [[SRS#RN-21 — Dados derivados|RN-21]], estatísticas e pontos fracos são **dados derivados reconstruíveis** a partir das tentativas ativas (`BC-02`) e da árvore de conhecimento (`BC-01`). Apenas a configuração de pesos e dados mínimos (`WeakPointDetectionConfig`) é uma configuração funcional sincronizável ([[SRS#RF-118 — Configurações sincronizáveis|RF-118]]).

## 2. Diagrama de Classes e Projeções do Domínio

```mermaid
classDiagram
    class WeakPointDetectionConfig {
        <<Value Object / Config>>
        +Int minimumResponses
        +Float accuracyWeight
        +Float errorCountWeight
        +Float recencyWeight
        +Float difficultyWeight
        +Float timeWeight
    }

    class WeakPointRecord {
        <<Projected Entity>>
        +WeakPointId id
        +KnowledgeNodeRef nodeRef
        +WeakPointStatus status
        +WeakPointIntensity intensity
        +Float currentScore
        +FactorBreakdown factors
        +RecoveryProgress recovery
        +DateTime detectedAt
        +DateTime recoveredAt
    }

    class RecoveryProgress {
        <<Value Object>>
        +Int consecutiveCorrectCount
        +Float weightedRecoveryScore
        +DateTime lastAttemptedAt
    }

    class FactorBreakdown {
        <<Value Object>>
        +Float errorRateFactor
        +Float errorVolumeFactor
        +Float recencyFactor
        +Float difficultyFactor
        +Float timePressureFactor
        +Int sampleSize
    }

    class PerformanceSummary {
        <<Read Model / Value Object>>
        +DateRange period
        +DimensionScore overall
        +Map~DisciplineId,DimensionScore~ byDiscipline
        +Map~SubjectId,DimensionScore~ bySubject
        +Map~SubtopicId,DimensionScore~ bySubtopic
        +Map~DifficultyLevel,DimensionScore~ byDifficulty
        +Map~QuestionType,DimensionScore~ byQuestionType
    }

    WeakPointRecord *-- RecoveryProgress
    WeakPointRecord *-- FactorBreakdown
```

## 3. Ciclo de Vida do Ponto Fraco (`WeakPointStatus`)

```mermaid
stateDiagram-v2
    [*] --> Active : sampleSize >= minimumResponses AND score >= 0.40
    Active --> Active : nova resposta (atualiza intensidade e RecoveryProgress)
    Active --> Recovered : consecutiveCorrectCount >= 3 AND weightedRecoveryScore >= 3.0
    Recovered --> [*] : preservado no histórico de recuperação (RN-20)
```

## 4. Invariantes do Domínio de Desempenho (`P-01` a `P-10`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `P-01` | Tentativas ou questões em estado `Trashed` nunca entram no cálculo de `PerformanceSummary`, `EvolutionSeries` ou `WeakPointRecord`. | `PerformanceProjectionService` | [[SRS#RF-51 — Exclusão das estatísticas\|RF-51]], [[decisoes-desempenho-pontos-fracos#DD-06 — Reconstrução de dados derivados e exclusão de histórico (RN-21 e RF-51)\|DD-06]] |
| `P-02` | Em `WeakPointDetectionConfig`, `minimumResponses >= 1`, todos os 5 pesos são `>= 0` e a soma dos pesos é `> 0`. | VO `WeakPointDetectionConfig` | [[SRS#RF-39 — Pesos configuráveis\|RF-39]], [[SRS#RF-40 — Dados mínimos\|RF-40]] |
| `P-03` | Um nó temático só pode gerar um `WeakPointRecord` se `sampleSize >= minimumResponses`. | `WeakPointScoringPolicy` | [[SRS#RF-40 — Dados mínimos\|RF-40]], [[decisoes-desempenho-pontos-fracos#DD-03 — Algoritmo matemático dos pontos fracos e pesos configuráveis\|DD-03]] |
| `P-04` | O índice $S_k$ e cada um dos 5 fatores em `FactorBreakdown` pertencem sempre ao intervalo $[0, 1]$. | `WeakPointScoringPolicy` | [[SRS#RF-38 — Fatores de ponto fraco\|RF-38]], [[decisoes-desempenho-pontos-fracos#DD-03 — Algoritmo matemático dos pontos fracos e pesos configuráveis\|DD-03]] |
| `P-05` | `WeakPointIntensity` é derivada deterministicamente de $S_k$: `Low` ($[0{,}40, 0{,}60)$), `Moderate` ($[0{,}60, 0{,}75)$), `High` ($[0{,}75, 0{,}90)$), `Critical` ($[0{,}90, 1{,}00]$). | `WeakPointScoringPolicy` | [[SRS#RF-41 — Intensidade\|RF-41]], [[decisoes-desempenho-pontos-fracos#DD-04 — Níveis de intensidade do ponto fraco\|DD-04]] |
| `P-06` | Qualquer resposta incorreta em questão associada a um `WeakPointRecord` `Active` zera `consecutiveCorrectCount` e `weightedRecoveryScore`. | `RecoveryProgressionPolicy` | [[SRS#RN-18 — Recuperação\|RN-18]], [[decisoes-desempenho-pontos-fracos#DD-05 — Regra de recuperação ponderada pela dificuldade (RN-18 e RN-19)\|DD-05]] |
| `P-07` | Um `WeakPointRecord` só transiciona de `Active` para `Recovered` quando `consecutiveCorrectCount >= 3` **e** `weightedRecoveryScore >= 3.0` (com incrementos `Easy = 0.75`, `Medium = 1.0`, `Hard = 1.5`). | `RecoveryProgressionPolicy` | [[SRS#RF-45 — Recuperação de ponto fraco\|RF-45]], [[SRS#RF-46 — Peso da dificuldade na recuperação\|RF-46]], [[SRS#RN-18 — Recuperação\|RN-18]], [[SRS#RN-19 — Dificuldade\|RN-19]] |
| `P-08` | Um `WeakPointRecord` em estado `Recovered` jamais é sobrescrito; se o mesmo nó voltar a ficar fraco posteriormente, um novo registro `Active` é criado mantendo o anterior no histórico. | `PerformanceProjectionService` | [[SRS#RF-47 — Histórico de recuperação\|RF-47]], [[SRS#RN-20 — Histórico de pontos fracos\|RN-20]] |
| `P-09` | A associação de uma resposta a um `Subtopic` propaga a observação estatística para o seu `Subject` pai e para a sua `Discipline` raiz sem duplicar a contagem caso a questão tenha múltiplos subassuntos do mesmo pai. | `PerformanceProjectionService` | [[SRS#RF-36 — Dimensões estatísticas\|RF-36]], [[decisoes-organizacao-conhecimento#D-04 — Classificação temática múltipla\|D-04]] |
| `P-10` | Toda a base de `PerformanceSummary` e `WeakPointRecord` pode ser apagada e integralmente reconstruída a partir dos agregados de `BC-01`, `BC-02` e `WeakPointDetectionConfig`. | `PerformanceProjectionService` | [[SRS#RN-21 — Dados derivados\|RN-21]] |

## 5. Contratos dos Serviços de Domínio

```typescript
interface WeakPointScoringPolicy {
  computeFactors(observations: NodeObservation[], now: Timestamp): FactorBreakdown;
  computeScore(factors: FactorBreakdown, config: WeakPointDetectionConfig): number;
  classifyIntensity(score: number): WeakPointIntensity | null;
}

interface RecoveryProgressionPolicy {
  applyObservation(
    current: RecoveryProgress,
    isCorrect: boolean,
    difficulty: DifficultyLevel | null,
    observedAt: Timestamp
  ): { progress: RecoveryProgress; isRecoveredNow: boolean };
}

interface PerformanceProjectionService {
  querySummary(filter: PerformanceQueryFilter): PerformanceSummary;
  queryEvolution(filter: EvolutionQueryFilter): EvolutionSeries;
  rebuildProjections(): void;
}
```
~~~~

- [x] **Step 2: Verificar as 10 invariantes (`P-01` a `P-10`)**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\domain\modelo-dominio-desempenho.md" -Pattern "\| `P-(0[1-9]|10)` \|" -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `10`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/domain/modelo-dominio-desempenho.md
git commit -m "docs: add tactical domain model for performance and weak points (BC-03)"
```

---

### Task 4: Fechar pendências PA-01 e PA-02 em `modelo-dominio-questoes.md` e validar links

**Files:**
- Modify: `docs/StudyApp/modeling/domain/modelo-dominio-questoes.md` (seção 9)

**Interfaces:**
- Consumes: `decisoes-desempenho-pontos-fracos.md` (`DD-01`, `DD-02`).
- Produces: seção 9 de `modelo-dominio-questoes.md` atualizada e 0 links quebrados.

- [x] **Step 1: Atualizar PA-01 e PA-02 em `docs/StudyApp/modeling/domain/modelo-dominio-questoes.md`**

Substituir na seção `## 9. Pendências remanescentes`:
- De:
  ```markdown
  - **PA-01 — Níveis de dificuldade:** valores e semântica de `DifficultyLevel` ([[SRS#RF-11 — Dificuldade|RF-11]], [[SRS#RN-19 — Dificuldade|RN-19]]). Precisa ser decidido antes de modelar a recuperação de pontos fracos.
  - **PA-02 — Classificação no snapshot:** decidir se `QuestionSnapshot` também guarda a classificação temática da época, o que afeta como as estatísticas por dimensão ([[SRS#RF-36 — Dimensões estatísticas|RF-36]]) reagem a uma reclassificação. Resolver na modelagem de Tentativa/Desempenho.
  ```
- Para:
  ```markdown
  - ~~**PA-01 — Níveis de dificuldade:**~~ Resolvido em [[decisoes-desempenho-pontos-fracos#DD-01 — Escala de DifficultyLevel e resolução de PA-01|DD-01]] (`Easy`, `Medium`, `Hard`).
  - ~~**PA-02 — Classificação no snapshot:**~~ Resolvido em [[decisoes-simulados-tentativas#DS-02 — Momento da captura do QuestionSnapshot|DS-02]] e [[decisoes-desempenho-pontos-fracos#DD-02 — Classificação temática nas estatísticas e resolução de PA-02|DD-02]].
  ```

- [x] **Step 2: Validar wikilinks em todos os documentos do plano**

Run:
```powershell
$targets = @{
  'SRS' = 'docs\StudyApp\requirements\SRS.md'
  'decisoes-organizacao-conhecimento' = 'docs\StudyApp\decisions\decisoes-organizacao-conhecimento.md'
  'decisoes-simulados-tentativas' = 'docs\StudyApp\decisions\decisoes-simulados-tentativas.md'
  'decisoes-desempenho-pontos-fracos' = 'docs\StudyApp\decisions\decisoes-desempenho-pontos-fracos.md'
  'modelo-dominio-questoes' = 'docs\StudyApp\modeling\domain\modelo-dominio-questoes.md'
  'modelo-dominio-desempenho' = 'docs\StudyApp\modeling\domain\modelo-dominio-desempenho.md'
  'desempenho-pontos-fracos' = 'docs\StudyApp\modeling\usecases\desempenho-pontos-fracos.md'
}
$headings = @{}
foreach ($k in $targets.Keys) {
  if (Test-Path $targets[$k]) {
    $headings[$k] = Get-Content $targets[$k] -Encoding UTF8 | Where-Object { $_ -match '^#{1,6} ' } | ForEach-Object { ($_ -replace '^#{1,6} ', '').Trim() }
  }
}
$files = 'docs\StudyApp\decisions\decisoes-desempenho-pontos-fracos.md', 'docs\StudyApp\modeling\usecases\desempenho-pontos-fracos.md', 'docs\StudyApp\modeling\domain\modelo-dominio-desempenho.md', 'docs\StudyApp\modeling\domain\modelo-dominio-questoes.md'
$broken = 0
foreach ($f in $files) {
  $text = Get-Content $f -Raw -Encoding UTF8
  foreach ($m in [regex]::Matches($text, '\[\[([^#\]|\\]+)#([^|\]\\]+)')) {
    $file = $m.Groups[1].Value; $h = $m.Groups[2].Value.Trim()
    if ($headings.ContainsKey($file) -and ($headings[$file] -notcontains $h)) { "QUEBRADO em ${f}: [[$file#$h]]"; $broken++ }
  }
}
"links quebrados: $broken"
```
Expected: `links quebrados: 0`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/domain/modelo-dominio-questoes.md
git commit -m "docs: mark PA-01 and PA-02 as resolved in questions tactical model"
```

