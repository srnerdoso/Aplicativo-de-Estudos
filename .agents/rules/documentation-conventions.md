# Convenções e Padrões de Documentação do StudyApp

Este documento estabelece as regras estritas e os padrões editoriais para criação, edição e manutenção de toda a documentação técnica e funcional do repositório **StudyApp**, localizada principalmente em `docs/StudyApp/` e em artefatos de planejamento do agente.

Todos os agentes de IA e desenvolvedores que operam neste repositório devem seguir rigorosamente estas diretrizes.

---

## 1. Regra Crítica: Escape de Pipes em Links Obsidian dentro de Tabelas

Em Markdown padrão, o caractere pipe (`|`) é o delimitador de células em tabelas. Quando um link do Obsidian contém um alias no formato `[[Arquivo#Seção|Rótulo]]`, a presença do caractere pipe sem escape corrompe a estrutura da tabela, gerando colunas fantasmas e quebrando o parser.

### Diretriz Obrigatória:
Todo pipe dentro de links Obsidian em células de tabelas Markdown **DEVE ser escapado com barra invertida (`\|`)**:

* **Incorreto (quebra a tabela):**
  ```markdown
  | Caso de Uso | Documento de Referência |
  |---|---|
  | UC-01 | [[docs/StudyApp/modeling/usecases/organizacao-conhecimento.md#UC-01|UC-01]] |
  ```

* **Correto (tabela válida e link funcional):**
  ```markdown
  | Caso de Uso | Documento de Referência |
  |---|---|
  | UC-01 | [[docs/StudyApp/modeling/usecases/organizacao-conhecimento.md#UC-01\|UC-01]] |
  ```

> **Nota:** Em texto corrido fora de tabelas, o pipe não conflita com delimitadores de células e pode ser usado no formato padrão `[[Arquivo#Seção|Rótulo]]`.

---

## 2. Integridade e Resolução de Wikilinks

1. **Rastreabilidade Bidirecional:**
   * Qualquer wikilink referenciando outro documento deve apontar para um arquivo existente no repositório.
   * Ao referenciar uma âncora de cabeçalho (`#Nome-da-Secao`), verifique se o cabeçalho existe literalmente no arquivo de destino.
   * Evite referências relativas ambíguas; utilize o caminho a partir da raiz do repositório ou de `docs/StudyApp/`.

2. **Nomenclatura de Arquivos e Pastas:**
   * Utilize exclusivamente letras minúsculas, números e hífens para nomes de arquivos de documentação (ex: `modelo-dominio-questoes.md`, `decisoes-sincronizacao.md`).
   * Não utilize caracteres especiais, acentos gráficos ou espaços em nomes de arquivos ou pastas, assegurando portabilidade entre Linux, macOS e Windows.

---

## 3. Imutabilidade e Rastreabilidade de Identificadores Formais

O sistema possui uma malha rígida de 40 decisões formais, 62 casos de uso e 91 invariantes de domínio. É terminantemente proibido renomear, reatribuir ou sobrescrever identificadores já consolidados:

### Tabela Mestra de Prefixos de Identificadores

| Categoria | Prefixo / Faixa | Quantidade | Regra de Imutabilidade |
|---|---|---|---|
| **Decisões BC-01** | `D-01` a `D-06` | 6 | Imutáveis. Novas decisões de BC-01 recebem `D-07+`. |
| **Decisões BC-02** | `DS-01` a `DS-06` | 6 | Imutáveis. Novas decisões de BC-02 recebem `DS-07+`. |
| **Decisões BC-03** | `DD-01` a `DD-06` | 6 | Imutáveis. Novas decisões de BC-03 recebem `DD-07+`. |
| **Decisões BC-04** | `DM-01` a `DM-05` | 5 | Imutáveis. Novas decisões de BC-04 recebem `DM-06+`. |
| **Decisões BC-05** | `DA-01` a `DA-06` | 6 | Imutáveis. Novas decisões de BC-05 recebem `DA-07+`. |
| **Decisões BC-06** | `DL-01` a `DL-05` | 5 | Imutáveis. Novas decisões de BC-06 recebem `DL-06+`. |
| **Decisões BC-07** | `DY-01` a `DY-06` | 6 | Imutáveis. Novas decisões de BC-07 recebem `DY-07+`. |
| **Casos de Uso** | `UC-01` a `UC-62` | 62 | Sequencial contínuo. Novos casos de uso recebem `UC-63+`. |
| **Invariantes K** | `K-01` a `K-07` | 7 | Invariantes de árvore e organização do conhecimento. |
| **Invariantes Q** | `Q-01` a `Q-11` | 11 | Invariantes de questões, enunciados e gabaritos. |
| **Invariantes S** | `S-01` a `S-06` | 6 | Invariantes de simulados e seleção de itens. |
| **Invariantes A** | `A-01` a `A-12` | 12 | Invariantes de tentativas, snapshots e respostas. |
| **Invariantes P** | `P-01` a `P-10` | 10 | Invariantes de diagnóstico e pontos fracos. |
| **Invariantes M** | `M-01` a `M-10` | 10 | Invariantes de materiais e chunks de RAG local. |
| **Invariantes AI** | `AI-01` a `AI-12` | 12 | Invariantes de agentes, anti-spoiler e staging de IA. |
| **Invariantes L** | `L-01` a `L-11` | 11 | Invariantes de lixeira, importação e backup ZIP. |
| **Invariantes Y** | `Y-01` a `Y-12` | 12 | Invariantes de HLC, causalidade e sincronização. |

### Regras de Ouro de Identificadores:
* **NUNCA reutilize** um ID existente para outro propósito.
* Se um item formal for descontinuado, marque seu status como `DEPRECATED` mantendo o ID histórico.
* Qualquer novo caso de uso ou invariante deve ser adicionado ao final da sequência do respectivo domínio.

---

## 4. Consistência Estrutural de Tabelas Markdown

1. **Número Consistente de Colunas:**
   * Cada linha de uma tabela (incluindo o cabeçalho e o separador `|---|`) deve conter exatamente o mesmo número de delimitadores pipe.
   * Não omita células vazias: insira ` ` ou `-` entre os pipes.

2. **Espaçamento e Alinhamento:**
   * Prefira manter as colunas visualmente alinhadas quando viável, facilitando a revisão de diffs em Git.

---

## 5. Diretrizes para Diagramas Mermaid

Diagramas em documentação devem obedecer aos padrões suportados pelo parser do GitHub e ferramentas locais:

1. **Tipos Suportados:**
   * `flowchart TD` / `flowchart LR`
   * `sequenceDiagram`
   * `stateDiagram-v2`
   * `classDiagram`
   * `erDiagram`
   * `xychart-beta`

2. **Sintaxe Segura de Rótulos de Nós:**
   * Todo texto de rótulo que contenha parênteses, colchetes, chaves, barras ou símbolos de pontuação deve ser envolto por aspas duplas:
     ```mermaid
     flowchart TD
         A["Início do Simulado (Tentativa Criada)"] --> B["Congelamento de Snapshots (Q-01 a Q-11)"]
     ```
   * **PROIBIDO:** Usar tags HTML como `<br/>`, `<b>`, `<span>` dentro de rótulos Mermaid quando causarem instabilidade em parsers estritos. Utilize quebra de linha padrão ou nós sequenciais.

---

## 6. Auditoria Automatizada Obrigatória

Antes de submeter ou finalizar qualquer alteração que modifique arquivos em `docs/StudyApp/`, execute o script de verificação formal:

```powershell
powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1
```

O script valida:
1. Ausência de pipes desescapados dentro de links em tabelas.
2. Integridade referencial de todos os wikilinks internos.
3. Consistência na contagem de IDs formais (40 decisões, 62 casos de uso, 91 invariantes).
4. Código de retorno `0` com zero erros reportados.
