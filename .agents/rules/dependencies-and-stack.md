---
trigger: model_decision
description: "Aplicar ao planejar, implementar ou revisar tarefas que dependam da stack oficial do StudyApp: separa dependências transversais obrigatórias de módulos futuros, exige checagem prévia em app/package.json e app/src-tauri/Cargo.toml e proíbe fallback silencioso."
---

# Governança de Dependências da Stack e Proibição de Fallback Silencioso

Diretrizes obrigatórias para agentes solo, workers em Swarm e revisores ao planejar, implementar ou auditar tarefas que utilizam bibliotecas da stack oficial do **StudyApp**. Complementa `AGENTS.md` e `.agents/rules/architecture-and-ddd.md`.

---

## 1. Checagem Prévia Obrigatória

Antes de planejar ou escrever código que dependa de qualquer biblioteca da stack oficial, verifique os manifestos reais do workspace:

* **Frontend / TypeScript:** `app/package.json`
* **Core Nativo / Rust:** `app/src-tauri/Cargo.toml`

Nunca presuma que uma biblioteca já está instalada apenas porque aparece na arquitetura do produto.

---

## 2. Matriz de Stack por Escopo

### Dependências Transversais Obrigatórias (por camada)

* **Frontend / Apresentação e Domínio (`app/src/`):**
  * **React** (`react`, `react-dom`) — interface de usuário.
  * **TypeScript Strict** (`typescript`) — tipagem estrita em todo o código TS.
  * **Tailwind CSS** (`tailwindcss`) — estilização da camada de apresentação.
  * **Zustand** (`zustand`) — gerenciamento de estado desacoplado do domínio.
  * **Zod** (`zod`) — validação de invariantes e contratos/schemas de IPC.
* **Core Nativo / Persistência (`app/src-tauri/`):**
  * **Tauri 2** (`tauri`, `serde`, `serde_json`) — shell desktop e IPC tipado.
  * **`rusqlite` / SQLite em modo WAL** — persistência local transacional com pragmas obrigatórios.

### Dependências de Módulos / Bounded Contexts Futuros

Estas dependências só são exigidas quando o módulo/Bounded Context correspondente for efetivamente implementado:

* **OS `keyring`** — armazenamento seguro de segredos (chaves de API e tokens OAuth).
* **SQLCipher** — criptografia em repouso do banco SQLite.
* **ONNX local** — inferência/embeddings locais para recursos de busca semântica/RAG.

Não instale dependências de módulos futuros antecipadamente sem demanda aprovada no escopo da tarefa.

---

## 3. Proibição de Fallback Silencioso (Agente Solo e Swarm)

Se uma dependência da stack oficial necessária para a tarefa **não estiver presente** em `app/package.json` ou `app/src-tauri/Cargo.toml`:

1. **Proibido improvisar alternativa:** não substitua silenciosamente por CSS puro/inline no lugar de Tailwind CSS, validadores manuais ad-hoc no lugar de Zod, `localStorage`/arquivo texto no lugar de `keyring`, JSON/memória no lugar de SQLite/WAL, ou qualquer outro *shim*/fallback equivalente.
2. **Pare e escale:**
   * **Em Swarm:** o worker interrompe a implementação e reporta a dependência ausente ao Coordinator.
   * **Agente solo:** interrompe a implementação e reporta diretamente ao usuário.
3. **Auditoria de versão e segurança:** antes de propor a instalação, o Coordinator (ou agente solo) verifica versões **estáveis/LTS** sem vulnerabilidades conhecidas (ecossistema Node/pnpm ou Rust/Cargo) e avalia compatibilidade com a stack atual do workspace.
4. **Aprovação explícita do usuário:** apresente a recomendação e aguarde autorização explícita para:
   * instalar a dependência oficial auditada; **ou**
   * registrar uma exceção documentada e justificada para o escopo específico.

---

## 4. Gate do Revisor Independente

Durante a auditoria de `git diff`, commits e código real:

* Qualquer **fallback silencioso** ou substituição improvisada de uma dependência da stack oficial sem aprovação explícita e documentada do usuário deve ser classificado como **`BLOCKER`**.
* Um `BLOCKER` impede o veredicto `VERDICT: APPROVED` até que a dependência oficial seja instalada e usada conforme aprovado, ou que exista exceção formal autorizada pelo usuário.
