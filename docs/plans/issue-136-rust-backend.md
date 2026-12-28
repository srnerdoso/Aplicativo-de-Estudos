# Plano de Implementação TDD — Issue #136 (Backend Rust de Disciplinas)

> **Issue:** #136 — `[TECH DEBT]: Garantir paridade de validação, Unicode NFC e cobertura de testes no backend Rust de Disciplinas`
> **Specs de referência:** `docs/specs/disciplinas/{criar,listar,renomear,mover-para-lixeira,restaurar}.md`
> **Idioma:** Este plano está em PT-BR. Todo **código, testes, identificadores, mensagens de erro e commits** devem ser escritos em **inglês** e **sem citar IDs de spec** (`TP-*`, `TN-*`, `TV-*`, `RF-*`, `RN-*`, `UC-*`, `K-*`, `D-*`, etc.).

---

## 1. Resumo e Escopo

### Objetivo
Alinhar o backend Rust de Disciplinas (`app/src-tauri/`) ao domínio/aplicação TS (Issue #135), eliminando divergências de validação, normalização Unicode e cobertura de testes em SQLite temporário real:

1. Endurecer a sanitização e validação de nomes (`validate_name`) na ordem exata compartilhada com #135 (controle/invisíveis → `trim` + `NFC` + colapso de espaços → vazio → limite de 120 caracteres).
2. Adicionar os códigos de erro `INVALID_NODE_NAME` e `NODE_NAME_TOO_LONG` em `error.rs`.
3. Aplicar normalização Unicode `NFC` (e colapso de espaços) em `normalize_name`, cobrindo `create_discipline`, `rename_discipline`, `restore_discipline`, `save_disciplines_batch` e `exists_active_by_normalized_name` sem alterar o schema SQLite.
4. Tratar `rename_discipline` como *no-op* quando o nome sanitizado for exatamente igual (`==`) ao nome atual persistido (sem `UPDATE` nem rotação de `sync_revision`).
5. Validar `status: Option<&str>` em `list_disciplines` (apenas `"active"` ou `"trashed"`).
6. Validar `trashed_at` como timestamp ISO-8601 parseável com timezone (`Z` ou `±HH:MM`) via `jiff::Timestamp` (reutilizado em `trash_discipline` e `validate_status`).
7. Validar conflitos de nome intra-lote e com ativas **antes** de gravar em `restore_discipline`, garantindo rollback integral e zero escritas espúrias.
8. Cobrir todas as lacunas de testes Rust mapeadas nas 5 specs usando arquivo SQLite temporário real (`tempfile`).

### Fora de Escopo
- **Schema SQLite / DDL (`migrations.rs`):** não adicionar coluna `normalized_name`; manter o índice parcial `idx_disciplines_active_name_unique` (`LOWER(TRIM(name))`) como proteção adicional para ASCII.
- **Assinaturas IPC (`commands/disciplines.rs`):** permanecem inalteradas (apenas delegam para `discipline_store`).
- **Frontend / Domínio TS / UI:** alterações em `node-name.ts`, `knowledge-errors.ts`, `error-mapper`, ordenação PT-BR e reidratação de registros corrompidos pertencem às Issues #135 e #137/#138.
- **Conflitos multi-dispositivo (sync):** escopo futuro (`BC-08`).

---

## 2. Dependências Cargo (Auditoria Prévia)

Estado verificado em `app/src-tauri/Cargo.toml` e `app/src-tauri/Cargo.lock`:

| Crate | Status atual | Ação necessária |
|---|---|---|
| `jiff = "0.2"` | **Presente** em `Cargo.toml` (já importada em `discipline_store.rs`) | **Reutilizar.** `jiff::Timestamp` cobre parsing de ISO-8601 com timezone (`Z` ou `±HH:MM`). **Não adicionar `chrono` nem `time`.** |
| `tempfile = "3.27"` | **Presente** em `[dev-dependencies]` | **Reutilizar** nos testes em arquivo SQLite temporário real. |
| `unicode-normalization` | **Ausente** em `Cargo.toml` e `Cargo.lock` | **Aprovação obrigatória antes de codificar.** Adicionar em `[dependencies]` após auditoria de versão estável e advisories de segurança. **Proibido fallback silencioso** (tabela manual de NFC ou uso implícito de crates transitivas). |
| `unicode-general-category` | **Ausente** em `Cargo.toml` e `Cargo.lock` | **Decisão explícita necessária (sem fallback silencioso):** ver opções abaixo. |

> **Nota sobre `Cargo.lock`:** `icu_normalizer 2.4.0` e `icu_properties` existem apenas como dependências *transitivas* (não são dependências diretas de `study-app` e não devem ser consumidas diretamente sem declaração explícita no manifesto).

### Opções para detecção de caracteres Unicode `Cf` (a aprovar pelo Coordinator/usuário antes do GREEN)
- **Opção A (recomendada):** Adicionar `unicode-normalization` (para `.nfc()`) **e** `unicode-general-category` (para `GeneralCategory::Format`, cobrindo 100% da categoria `Cf` sem tabela manual acoplada a versão Unicode), após auditoria de versão estável/segurança.
- **Opção B (somente se aprovada explicitamente para evitar segunda crate):** Adicionar apenas `unicode-normalization` e implementar `is_invisible_or_format(c: char) -> bool` cobrindo explicitamente os ranges `Cf` (espelhando `\p{Cf}` no TS: `\u{00AD}`, `\u{0600}..=\u{0605}`, `\u{061C}`, `\u{06DD}`, `\u{070F}`, `\u{0890}..=\u{0891}`, `\u{08E2}`, `\u{180E}`, `\u{200B}..=\u{200F}`, `\u{202A}..=\u{202E}`, `\u{2060}..=\u{206F}`, `\u{FEFF}`, `\u{FFF9}..=\u{FFFB}`, `\u{110BD}`, `\u{110CD}`, `\u{13430}..=\u{1343F}`, `\u{1BCA0}..=\u{1BCA3}`, `\u{1D173}..=\u{1D17A}`, `\u{E0001}`, `\u{E0020}..=\u{E007F}`) mais `\u{2800}`.

---

## 3. Contratos e Arquivos Alterados

| Arquivo | Tipo de alteração | Resumo |
|---|---|---|
| `app/src-tauri/Cargo.toml` | Editar (após aprovação) | Adicionar `unicode-normalization` (e `unicode-general-category`, se Opção A). Atualizar `Cargo.lock` via Cargo. |
| `app/src-tauri/src/error.rs` | Editar | Adicionar constantes `INVALID_NODE_NAME` e `NODE_NAME_TOO_LONG` em `codes` e construtores `AppError::invalid_node_name` e `AppError::node_name_too_long`. |
| `app/src-tauri/src/db/discipline_store.rs` | Editar | Atualizar `validate_name`, `normalize_name`, `validate_trash_timestamp`, `validate_status`, `list_disciplines`, `rename_discipline`, `restore_discipline` e adicionar testes TDD. |
| `app/src-tauri/src/commands/disciplines.rs` | Sem alterações | Já delega integralmente para `discipline_store` retornando `Result<..., AppError>`. |
| `app/src-tauri/src/db/migrations.rs` | Sem alterações | Schema SQLite permanece inalterado. |

### Contratos Exatos (paridade #135 ↔ #136)

#### 3.1 `validate_name(name: &str) -> Result<String, AppError>`
Executar **estritamente** nesta ordem:
1. **Controle e invisíveis (antes do `trim()`):** iterar `name.chars()`. Se `c.is_control() || is_invisible_or_format(c)` (categoria Unicode `Cf` + `\u{2800}`) → retornar `Err(AppError::invalid_node_name("Discipline name contains invalid control or invisible characters."))`.
   - Garante que `\n`, `\t`, `\r`, `\u{200B}`, `\u{FEFF}` e `\u{2800}` mesmo nas bordas retornem `INVALID_NODE_NAME` (e não sejam silenciosamente removidos por `trim()`).
2. **Sanitização:** aplicar `trim()`, normalização Unicode `NFC` (`nfc().collect::<String>()`) e colapso de espaços internos múltiplos (`split_whitespace().collect::<Vec<_>>().join(" ")`).
3. **Vazio:** se `collapsed.is_empty()` → retornar `Err(AppError::empty_node_name("Discipline name cannot be empty."))`.
4. **Comprimento máximo:** se `collapsed.chars().count() > 120` → retornar `Err(AppError::node_name_too_long("Discipline name cannot exceed 120 characters."))`.
   - A contagem em `chars()` ocorre **após** `NFC` (ex.: `"e\u{0301}"` conta como 1 caractere `"é"`).
5. Retornar `Ok(collapsed)`.

#### 3.2 `normalize_name(name: &str) -> String`
```rust
fn normalize_name(name: &str) -> String {
    name.trim()
        .nfc()
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}
```
- Preserva acentos (*case-insensitive*, **não** *accent-insensitive*: `"História"` ≠ `"Historia"`).
- Garante paridade para entradas `NFC` vs `NFD` e espaços internos múltiplos em `create_discipline`, `rename_discipline`, `restore_discipline`, `save_disciplines_batch` e `exists_active_by_normalized_name`.

#### 3.3 `validate_trash_timestamp(raw: &str) -> Result<String, AppError>`
1. `let trimmed = raw.trim();`
2. Se vazio → `INVALID_TRASH_TIMESTAMP` (`"Trash timestamp cannot be empty."`).
3. Verificar formato ISO-8601 com timezone (`Z` ou `±HH:MM`) e **sem** anotação RFC 9557 `[...]`, na fatia ASCII, antes de chamar `jiff::Timestamp`:
   - Rejeitar se contiver `[` ou `]`.
   - Exigir separador `'T'` na posição 10 (`YYYY-MM-DDT...`) — rejeita strings sem horário (`"2026-01-01"`) ou com espaço (`"2026-01-01 10:00:00Z"`).
   - Rejeitar vírgula decimal `,` (permitir apenas ponto `.` para frações de segundo, ex.: `"2026-01-01T00:00:00,123Z"` → inválido).
   - Exigir segundos `SS <= 59` (rejeitar *leap second* `:60`, ex.: `"2026-12-31T23:59:60Z"` → inválido).
   - Exigir sufixo `'Z'` ou offset `[+-]HH:MM` (ex.: `+00:00`, `-03:00`).
4. Parsear com `trimmed.parse::<Timestamp>()`; se falhar (ex.: `"2026-02-30T00:00:00Z"`, `"not-a-date"`, `"2026-01-01T10:00:00"`) → `INVALID_TRASH_TIMESTAMP`.
5. Retornar `Ok(trimmed.to_string())`.
- Reutilizar `validate_trash_timestamp` tanto em `trash_discipline` quanto em `validate_status` (para registros `trashed` em `upsert_record` / `save_disciplines_batch`).

#### 3.4 `list_disciplines(conn: &Connection, status: Option<&str>)`
- `Some(filter @ ("active" | "trashed"))` → consulta filtrando por `lifecycle_status = ?1`.
- `None` → consulta todos os registros (comportamento atual mantido).
- `Some(other)` → retornar `Err(AppError::invalid_lifecycle_transition(format!("Unsupported discipline lifecycle status: '{other}'.")))`.
- **Nunca** retornar `Ok(vec![])` silenciosamente para filtros inválidos.

#### 3.5 `rename_discipline(conn: &mut Connection, id: &str, name: &str)`
- Após `validate_id`, `validate_name`, buscar `existing` e verificar `existing.status == "active"`:
- **No-op:** se `existing.name == valid_name`, retornar `Ok(existing)` imediatamente **sem** chamar `upsert_record` (zero `UPDATE`, zero rotação de `sync_revision`, `sync_base_revision`, `sync_content_hash` ou `updated_at`).
  - Ex.: `"Física"` → `"  Física  "`, `"Direito Civil"` → `"Direito   Civil"`, `"Matemática"` → `"Matema\u{0301}tica"` (NFD vira `"Matemática"` NFC após `validate_name`).
- Alteração apenas de caixa (ex.: `"Calculus"` → `"calculus"`) **não** é *no-op* (`existing.name != valid_name`), portanto segue para verificação de unicidade (excluindo `valid_id`), grava e rotaciona metadados de sync.

#### 3.6 `restore_discipline(conn: &mut Connection, id: &str)`
- Dentro da transação `Immediate`, após validar que `target` existe (`DISCIPLINE_NOT_FOUND`), está `trashed` (`DISCIPLINE_NOT_TRASHED`) e possui `trash_batch_id`:
- Coletar os membros `trashed` do lote (`batch_items`).
- **Fase de pré-validação (antes de qualquer `upsert_record`):**
  - Criar `seen_names: HashSet<String>`.
  - Para cada membro `trashed`:
    - Calcular `let norm = normalize_name(&item.name);`
    - Se `!seen_names.insert(norm)` → retornar `DUPLICATE_DISCIPLINE_NAME` (conflito intra-lote).
    - Se `exists_active_in_conn(&tx, &item.name, Some(&item.id))?` → retornar `DUPLICATE_DISCIPLINE_NAME` (conflito com ativa, cobrindo `NFC` × `NFD` e *case-insensitive*).
- **Fase de escrita:** somente se todos os membros passarem, executar `upsert_record` para cada membro com o mesmo `updated_at` e `tx.commit()`.

---

## 4. Passos TDD (RED → GREEN)

> **Pré-requisito de execução:** Antes de iniciar o passo GREEN, confirmar aprovação explícita do Coordinator/usuário para as dependências Cargo da Seção 2.

### Fase 1 — RED (Escrever testes que falham)
Adicionar os testes abaixo no módulo `#[cfg(test)] mod tests` de `app/src-tauri/src/db/discipline_store.rs` (todos usando `open_temp_db()` com arquivo SQLite temporário real, em inglês e sem IDs de spec):

**Sanitização e limites (`validate_name` / `create_discipline`):**
1. `create_discipline_rejects_control_characters_as_invalid_node_name` — testa `\n`, `\t`, `\r` (no meio e nas bordas) esperando `INVALID_NODE_NAME`.
2. `create_discipline_rejects_invisible_and_format_characters_as_invalid_node_name` — testa `\u{200B}`, `\u{200F}`, `\u{202E}`, `\u{2060}`, `\u{FEFF}`, `\u{00AD}` e `\u{2800}` (isolados e misturados com texto) esperando `INVALID_NODE_NAME`.
3. `create_discipline_rejects_empty_and_ascii_whitespace_as_empty_node_name` — testa `""` e `"   "` esperando `EMPTY_NODE_NAME`.
4. `create_discipline_accepts_120_chars_after_nfc_and_rejects_121` — aceita 120 caracteres com acentos enviados em NFD (que têm >120 code points antes de NFC, mas 120 após NFC) e rejeita 121 caracteres com `NODE_NAME_TOO_LONG`.
5. `create_discipline_collapses_internal_whitespace_and_detects_duplicates` — cria `"Direito   Civil"`, verifica persistência como `"Direito Civil"`, e rejeita `"Direito Civil"` e `"  direito    civil  "` como `DUPLICATE_DISCIPLINE_NAME` (e confirma `exists_active_by_normalized_name`).
6. `create_discipline_rejects_nfc_and_nfd_duplicates_but_keeps_accents_distinct` — cria `"Matemática"`, rejeita `"Matema\u{0301}tica"` e `"MATEMA\u{0301}TICA"` como `DUPLICATE_DISCIPLINE_NAME`, e permite `"Matematica"` (sem acento).

**Listagem (`list_disciplines`):**
7. `list_disciplines_rejects_invalid_status_filters` — testa `Some("deleted")`, `Some("")` e `Some("ACTIVE")` esperando `INVALID_LIFECYCLE_TRANSITION`.
8. `list_disciplines_is_pure_read_without_mutating_sync_metadata` — chama `list_disciplines` com `Some("active")`, `Some("trashed")` e `None` e confirma que `sync_revision`, `sync_base_revision`, `sync_content_hash` e `updated_at` não mudaram.

**Renomeação (`rename_discipline`):**
9. `rename_discipline_is_noop_when_sanitized_name_is_identical` — testa `"  Física  "`, `"Fi\u{0301}sica"` (NFD) e espaços colapsados contra o registro existente, verificando que `sync_revision`, `sync_base_revision`, `sync_content_hash` e `updated_at` permanecem idênticos.
10. `rename_discipline_case_only_change_persists_and_rotates_sync_metadata` — `"Calculus"` → `"calculus"` grava novo nome e rotaciona `sync_base_revision` para a `sync_revision` anterior.
11. `rename_discipline_allows_name_of_trashed_discipline` — renomear ativa para o mesmo nome de outra `trashed` é permitido.
12. `rename_discipline_rejects_nfc_nfd_and_collapsed_whitespace_conflicts` — colisão `NFC` × `NFD` e após colapso de espaços com outra ativa retorna `DUPLICATE_DISCIPLINE_NAME` sem alterar a linha nem a `sync_revision`.
13. `rename_discipline_rejects_invalid_control_invisible_and_overlong_names` — valida `INVALID_NODE_NAME` e `NODE_NAME_TOO_LONG` sem alterar a linha.
14. `rename_discipline_rejects_missing_empty_id_and_trashed_status` — `""` → `INVALID_IDENTIFIER`, inexistente → `DISCIPLINE_NOT_FOUND`, `trashed` → `DISCIPLINE_NOT_ACTIVE`.

**Lixeira (`trash_discipline` e `save_disciplines_batch`):**
15. `trash_discipline_allows_duplicate_names_with_distinct_ids_in_trash` — duas disciplinas com mesmo nome e `id`s distintos coexistem em `trashed` com `trashed_at` e `trash_batch_id` próprios.
16. `trash_discipline_rejects_already_trashed_without_mutating_metadata` — retorna `INVALID_LIFECYCLE_TRANSITION` e preserva `trashed_at`, `trash_batch_id` e `sync_revision` originais.
17. `trash_discipline_rejects_invalid_iso8601_timestamps` — rejeita `""`, `"   "`, `"not-a-date"`, `"2026-01-01"`, `"2026-01-01T10:00:00"`, `"2026-01-01 10:00:00Z"`, `"2026-01-01T00:00:00,123Z"`, `"2026-12-31T23:59:60Z"`, `"2026-02-30T00:00:00Z"` e `"2026-01-01T00:00:00Z[UTC]"` com `INVALID_TRASH_TIMESTAMP`; aceita `"2026-01-01T00:00:00Z"` e `"2026-01-01T10:30:00.123-03:00"`.
18. `trash_discipline_rejects_missing_id_and_empty_batch_id` — inexistente → `DISCIPLINE_NOT_FOUND`; `batch_id: Some("   ")` → `INVALID_IDENTIFIER`.
19. `trash_discipline_rotates_sync_metadata` — confirma `sync_base_revision == rev1`, `rev2 != rev1`, `hash2 != hash1` e `updated_at` preenchido.
20. `save_disciplines_batch_rolls_back_on_invalid_trashed_timestamp` — lote com item válido + item `trashed` com timestamp inválido retorna `INVALID_TRASH_TIMESTAMP` e faz rollback integral.

**Restauração (`restore_discipline`):**
21. `restore_discipline_rejects_empty_missing_and_active_targets` — `""` → `INVALID_IDENTIFIER`, inexistente → `DISCIPLINE_NOT_FOUND`, `active` → `DISCIPLINE_NOT_TRASHED`.
22. `restore_discipline_rolls_back_entire_batch_on_nfc_nfd_active_conflict` — lote com 2 membros (`"Physics"` válido + `"Matema\u{0301}tica"` NFD) colidindo com `"Matemática"` ativa falha com `DUPLICATE_DISCIPLINE_NAME`; ambos continuam `trashed` com `sync_revision` original intacta.
23. `restore_discipline_rolls_back_entire_batch_on_intra_batch_name_conflict` — lote com 2 membros `trashed` equivalentes (`"Matemática"` e `"matema\u{0301}tica"`) falha com `DUPLICATE_DISCIPLINE_NAME`; nenhum membro é restaurado e `sync_revision` não muda.
24. `restore_discipline_does_not_affect_other_batches_and_rotates_sync_metadata` — restaura lote alvo sem tocar em item de outro `trash_batch_id` e verifica rotação de `sync_base_revision`, `sync_revision`, `sync_content_hash` e `updated_at` para cada membro restaurado.

Executar `cargo test` para confirmar que os novos testes falham (RED) pelos motivos esperados.

### Fase 2 — GREEN (Implementação mínima e limpa)
1. Atualizar `app/src-tauri/Cargo.toml` com a(s) crate(s) aprovada(s) na Seção 2.
2. Em `app/src-tauri/src/error.rs`: adicionar `INVALID_NODE_NAME` e `NODE_NAME_TOO_LONG` + métodos construtores em `AppError`.
3. Em `app/src-tauri/src/db/discipline_store.rs`:
   - Implementar `is_invisible_or_format`, `validate_name` (ordem exata) e `normalize_name` (`NFC` + colapso + `to_lowercase()`).
   - Implementar `validate_trash_timestamp` usando `jiff::Timestamp` e checagem de forma ISO-8601 com timezone (`Z` ou `±HH:MM`, sem `[...]`).
   - Atualizar `validate_status` para reutilizar `validate_trash_timestamp`.
   - Atualizar `list_disciplines` para rejeitar qualquer `Some(other)` fora de `"active" | "trashed"` com `INVALID_LIFECYCLE_TRANSITION`.
   - Atualizar `rename_discipline` com o *early return* de *no-op* (`existing.name == valid_name`).
   - Atualizar `restore_discipline` com pré-validação intra-lote (`HashSet`) + ativas (`NFC`) antes de qualquer `upsert_record`.
4. Manter os 8 testes existentes intactos e verdes.

### Fase 3 — Refactor e Verificação
1. Garantir ausência de `unwrap()`/`panic!` em código de produção, duplicação desnecessária e IDs de spec.
2. Rodar os comandos da Seção 5 e validar saída limpa.

---

## 5. Comandos de Verificação

Executar em PowerShell a partir da raiz do repositório:

```powershell
Set-Location app/src-tauri
cargo test --lib 2>&1 | Select-Object -Last 40
```

```powershell
Set-Location app/src-tauri
cargo clippy --all-targets -- -D warnings 2>&1 | Select-Object -Last 40
```

*(Caso queira rodar apenas os testes de `discipline_store` durante o ciclo TDD: `cargo test --lib discipline_store::tests`.)*

---

## 6. Critérios de Conclusão
- [ ] Dependências Cargo da Seção 2 aprovadas e declaradas em `Cargo.toml` (zero fallback silencioso).
- [ ] Todos os 8 testes existentes + os 24 novos testes passam em `cargo test --lib` usando SQLite temporário real.
- [ ] `cargo clippy --all-targets -- -D warnings` conclui sem erros/warnings.
- [ ] `app/src-tauri/src/db/migrations.rs` e `app/src-tauri/src/commands/disciplines.rs` sem alterações.
- [ ] Nenhum ID de spec presente em código, testes ou mensagem de commit.
- [ ] Mensagem de commit sugerida (em inglês, sem IDs de spec): `fix(rust): enforce node name sanitization, unicode nfc parity, and strict discipline validation`.
