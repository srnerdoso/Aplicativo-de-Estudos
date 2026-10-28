# Casos de Uso: Ciclo de Vida, Lixeira, Importação/Exportação e Backup (BC-06)

## 1. Objetivo e escopo

Este documento modela os casos de uso do Bounded Context **Ciclo de Vida, Importação/Exportação e Backup (`BC-06`)**, cobrindo [[SRS#RF-109 — Backup automático|RF-109]] a [[SRS#RF-116 — Backup pré-restauração|RF-116]], [[SRS#RF-133 — Importação|RF-133]] a [[SRS#RF-140 — Restauração da lixeira|RF-140]], [[SRS#RN-17 — Lixeira|RN-17]] e [[SRS#RN-22 — Backup|RN-22]] a [[SRS#RN-25 — Pré-restauração|RN-25]].

## 2. Catálogo de Casos de Uso

| ID | Caso de uso | Requisitos | Objetivo |
|---|---|---|---|
| `UC-47` | Consultar e restaurar itens da lixeira | [[SRS#RF-138 — Lixeira\|RF-138]], [[SRS#RF-140 — Restauração da lixeira\|RF-140]], [[SRS#RN-17 — Lixeira\|RN-17]] | Visualizar itens excluídos na lixeira e restaurá-los ao estado ativo respeitando regras de hierarquia e lote. |
| `UC-48` | Excluir itens permanentemente ou expurgar lixeira por retenção | [[SRS#RF-138 — Lixeira\|RF-138]], [[SRS#RF-139 — Exclusão permanente\|RF-139]], [[SRS#RN-15 — Exclusões sincronizadas\|RN-15]], [[SRS#RN-17 — Lixeira\|RN-17]] | Destruir definitivamente itens da lixeira (manualmente ou por expiração da retenção) registrando tombstones para sincronização. |
| `UC-49` | Importar questões com detecção de duplicidade e resolução de conflitos | [[SRS#RF-08 — Importação de questões\|RF-08]], [[SRS#RF-133 — Importação\|RF-133]] a [[SRS#RF-135 — Conflitos de importação\|RF-135]] | Importar questões de JSON, CSV, TXT ou Anki, detectar duplicatas exatas/prováveis e aplicar a decisão do usuário. |
| `UC-50` | Exportar dados selecionados pelo usuário | [[SRS#RF-123 — Credenciais não sincronizadas\|RF-123]], [[SRS#RF-136 — Exportação\|RF-136]] | Exportar subconjuntos escolhidos de dados do aplicativo sem incluir credenciais. |
| `UC-51` | Executar backup automático local e limpeza por retenção | [[SRS#RF-109 — Backup automático\|RF-109]] a [[SRS#RF-113 — Limpeza\|RF-113]], [[SRS#RN-22 — Backup\|RN-22]] a [[SRS#RN-24 — Backup completo\|RN-24]] | Criar snapshots locais completos no intervalo configurado (padrão 30 min) e remover snapshots expirados (padrão 2 dias). |
| `UC-52` | Configurar intervalo e retenção de backups e da lixeira | [[SRS#RF-110 — Intervalo\|RF-110]], [[SRS#RF-111 — Retenção\|RF-111]], [[SRS#RF-117 — Configurações\|RF-117]], [[SRS#RF-138 — Lixeira\|RF-138]] | Ajustar os parâmetros de periodicidade e tempo de retenção de backups locais e da lixeira. |
| `UC-53` | Restaurar snapshot de backup integral com backup pré-restauração | [[SRS#RF-114 — Restauração\|RF-114]] a [[SRS#RF-116 — Backup pré-restauração\|RF-116]], [[SRS#RF-137 — Restauração segura\|RF-137]], [[SRS#RN-25 — Pré-restauração\|RN-25]] | Criar automaticamente um snapshot do estado atual e restaurar integralmente o estado de um backup escolhido. |
| `UC-54` | Restaurar pacote de dados exportados com segurança | [[SRS#RF-116 — Backup pré-restauração\|RF-116]], [[SRS#RF-136 — Exportação\|RF-136]], [[SRS#RF-137 — Restauração segura\|RF-137]], [[SRS#RN-25 — Pré-restauração\|RN-25]] | Preservar o estado atual em snapshot pré-restauração e incorporar ou restaurar dados de um arquivo exportado. |

## 3. Detalhamento dos Casos de Uso

### UC-47 — Consultar e restaurar itens da lixeira
1. O usuário abre a Lixeira e visualiza os itens `Trashed` com data de exclusão e tempo restante de retenção ([[SRS#RF-138 — Lixeira|RF-138]], [[SRS#RN-17 — Lixeira|RN-17]]).
2. O usuário seleciona um item (ou lote `TrashBatchId`) e solicita restaurar ([[SRS#RF-140 — Restauração da lixeira|RF-140]]).
3. Para nós da hierarquia de conhecimento, o sistema valida `K-06` (pai deve estar `Active` e ausência de colisão de nome ativo `K-04`), restaura o nó e seus descendentes do mesmo lote e emite o evento de restauração para sincronização ([[SRS#RF-106 — Lixeira sincronizada|RF-106]]).

### UC-48 — Excluir itens permanentemente ou expurgar lixeira por retenção
1. O usuário seleciona itens na lixeira e solicita exclusão permanente ([[SRS#RF-139 — Exclusão permanente|RF-139]]), ou o job automático identifica itens cujo `trashedAt` excedeu a política de retenção ([[SRS#RF-138 — Lixeira|RF-138]]).
2. O sistema remove fisicamente a entidade do banco local, limpa referências órfãs (ex.: desassocia um nó excluído permanentemente das questões — `D-06`) e registra um `Tombstone` com o ID e timestamp de exclusão para impedir que o item reapareça na sincronização ([[SRS#RN-15 — Exclusões sincronizadas|RN-15]]).

### UC-49 — Importar questões com detecção de duplicidade e resolução de conflitos
1. O usuário seleciona um arquivo nos formatos `JSON`, `CSV`, `TXT` ou `Anki` ([[SRS#RF-133 — Importação|RF-133]]).
2. O parser converte os registros e o `QuestionDuplicateDetector` verifica duplicidades exatas e prováveis ([[SRS#RF-134 — Detecção de duplicidade|RF-134]], [[decisoes-ciclo-vida-importacao-backup#DL-02 — Critério de detecção de duplicidade na importação e resolução de PA-03 (RF-134)|DL-02]]).
3. Se houver conflitos, o sistema exibe o comparativo lado a lado e solicita a decisão do usuário (`Skip`, `ReplaceExisting` ou `KeepBoth` — [[SRS#RF-135 — Conflitos de importação|RF-135]]).
4. O sistema aplica as decisões e persiste as questões com `origin.source = 'import'`.

### UC-50 — Exportar dados selecionados pelo usuário
1. O usuário escolhe quais categorias e itens deseja exportar ([[SRS#RF-136 — Exportação|RF-136]]).
2. O sistema serializa os dados selecionados garantindo que nenhuma credencial ou token secreto seja incluído ([[SRS#RF-123 — Credenciais não sincronizadas|RF-123]]) e grava o arquivo no destino indicado.

### UC-51 — Executar backup automático local e limpeza por retenção
1. A cada intervalo configurado (padrão: `30 minutos` — [[SRS#RF-110 — Intervalo|RF-110]]), se houver alterações locais desde o último snapshot, o sistema gera um `BackupSnapshot` completo ([[SRS#RF-109 — Backup automático|RF-109]], [[SRS#RF-112 — Snapshot|RF-112]], [[SRS#RN-23 — Backup local|RN-23]], [[SRS#RN-24 — Backup completo|RN-24]]).
2. Em seguida, o sistema remove snapshots automáticos cuja idade supere a retenção configurada (padrão: `2 dias` — [[SRS#RF-111 — Retenção|RF-111]], [[SRS#RF-113 — Limpeza|RF-113]]).

### UC-52 — Configurar intervalo e retenção de backups e da lixeira
1. O usuário altera o intervalo de backup (`RF-110`), o período de retenção de backups (`RF-111`) ou o período de retenção da lixeira (`RF-138`).
2. O sistema valida valores positivos mínimos e reagenda os serviços locais.

### UC-53 — Restaurar snapshot de backup integral com backup pré-restauração
1. O usuário seleciona um `BackupSnapshot` disponível e solicita a restauração ([[SRS#RF-114 — Restauração|RF-114]]).
2. Antes de substituir o estado atual, o sistema cria obrigatoriamente um backup completo com gatilho `pre_restore` ([[SRS#RF-116 — Backup pré-restauração|RF-116]], [[SRS#RN-25 — Pré-restauração|RN-25]]).
3. O sistema verifica o checksum SHA-256 do snapshot selecionado, restaura integralmente o estado correspondente ([[SRS#RF-115 — Restauração integral|RF-115]]) e dispara a reconstrução assíncrona dos índices derivados caso necessário.

### UC-54 — Restaurar pacote de dados exportados com segurança
1. O usuário seleciona um pacote anteriormente exportado para restauração ([[SRS#RF-137 — Restauração segura|RF-137]]).
2. O sistema gera automaticamente um backup `pre_restore` do estado atual (`RN-25`) e aplica a restauração do pacote.

