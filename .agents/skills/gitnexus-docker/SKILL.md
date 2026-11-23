---
name: gitnexus-docker
description: Execute GitNexus code intelligence and knowledge graph analysis tools (analyze, query, context, impact, trace, cypher, augment, detect-changes, check, status, doctor, clean/remove) inside an isolated, read-only, networkless Docker container for StudyApp.
---

# GitNexus Isolated Docker Skill (`gitnexus-docker`)

Use this skill to run **GitNexus** (`ghcr.io/abhigyanpatwari/gitnexus:1.6.12`) against the StudyApp repository inside a hardened Docker container without installing Node.js/native dependencies on the host and without granting write access to the source code.

## Security & Architecture Guarantees

1. **Read-Only Source Code Mount**: The repository is mounted at `/workspace/studyapp:ro`. GitNexus cannot modify any project source files, `.git/`, or `AGENTS.md`.
2. **Secret Masking**: `/workspace/studyapp/.env` is masked by mounting `/dev/null:ro` over it.
3. **External Persistent Volume**: The LadybugDB knowledge graph index and global registry (`registry.json`) are stored inside the dedicated Docker volume `gitnexus_studyapp_data` (`/data/gitnexus` via `GITNEXUS_HOME` and `GITNEXUS_STORAGE_ROOT=/data/gitnexus/indexes`).
4. **Container Hardening**:
   - `network_mode: "none"` (100% air-gapped offline execution, zero exposed ports)
   - `user: "1000:1000"` (unprivileged `node` user)
   - `read_only: true` (immutable container root filesystem with `noexec,nosuid,nodev` `/tmp` tmpfs)
   - `cap_drop: [ALL]` and `security_opt: [no-new-privileges:true]`
5. **Project Configuration (`.gitnexusrc`)**: Defaults `analyze` to `indexOnly: true`, `skipAgentsMd: true`, `skipSkills: true`, `pdg: true` (Program Dependence Graph / CFG substrate enabled), and `name: "studyapp"`.

---

## Core Commands (via PowerShell Wrapper or Docker Compose)

Run commands from the repository root using `.\scripts\gitnexus.ps1 <command> [options]` (or `docker-compose -f docker-compose.gitnexus.yml run --rm -T gitnexus <command> [options]`):

### 1. Index / Refresh Knowledge Graph (`analyze` with `--pdg`)
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 analyze
```
*Note: `.gitnexusrc` enables `pdg: true` by default so control-flow (`CFG`) and data-dependence edges are indexed alongside the call graph. Uses incremental indexing when an index already exists in the `gitnexus_studyapp_data` volume. Pass `--force` for a full graph, PDG, and FTS rebuild.*

### 2. Check Index Freshness (`status` & `list`)
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 status
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 list
```

### 3. Process-Grouped Hybrid Search (`query`)
Finds execution flows (`Process`) and symbol definitions matching a concept:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 query "SqliteSubjectRepository" -l 5
```

### 4. Fast Search Pattern Augmentation (`augment`)
Enriches a search pattern or symbol name with knowledge-graph context (related symbols, callers, and execution flows):
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 augment Discipline
```

### 5. 360-Degree Symbol View (`context`)
Inspects incoming callers, outgoing callees, interfaces, and execution flows for a symbol:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 context Discipline -l 5
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 context Discipline --file app/src/domain/knowledge/Discipline.ts --content
```

### 6. Blast-Radius Analysis (`impact` — Callgraph & Intra-Procedural PDG)
Evaluates upstream dependents (`--direction upstream`, default) or downstream dependencies (`--direction downstream`) that could break if a symbol or specific line changes:
```powershell
# Call-graph blast radius
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 impact Discipline --depth 2 --summary-only
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 impact Discipline --depth 2 --include-tests

# Statement-level PDG slice (requires index built with --pdg / pdg: true)
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 impact createProductionCompositionRoot --mode pdg --line 560
```

### 7. Shortest Call/Member Path Between Symbols (`trace`)
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 trace createProductionCompositionRoot SqliteSubjectRepository
```

### 8. Raw Cypher Graph Queries (`cypher`)
Queries the underlying LadybugDB knowledge graph directly:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 cypher "MATCH (c:Class) WHERE c.filePath STARTS WITH 'app/src/domain/' RETURN c.name AS name, c.filePath AS file ORDER BY c.name LIMIT 20"
```

### 9. Structural & Circular Dependency Checks (`check`)
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 check --cycles --json
```

### 10. Map Git Diff Hunks to Affected Symbols & Flows (`detect-changes`)
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 detect-changes --scope all
```

### 11. Runtime & Capabilities Diagnostics (`doctor`)
Verifies container platform capabilities, LadybugDB/FTS extensions, and embedding readiness:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 doctor
```

### 12. Index Reset & Maintenance (`clean` / `remove`)
Deletes the repository index from the external storage volume (`gitnexus_studyapp_data`) and unregisters it so a fresh analysis can run from scratch:
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 clean --force
# Or remove by registered alias:
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 remove studyapp --force
```
