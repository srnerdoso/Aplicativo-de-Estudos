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
