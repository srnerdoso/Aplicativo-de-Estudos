# Casos de Uso: Sincronização Multi-Dispositivo e Resolução de Conflitos (BC-07)

## 1. Objetivo e escopo

Este documento modela os casos de uso do Bounded Context **Sincronização Multi-Dispositivo (`BC-07`)**, cobrindo [[SRS#RF-93 — Dados sincronizados|RF-93]] a [[SRS#RF-108 — Desconexão Google|RF-108]], [[SRS#RF-142 — Notificação de falha de sincronização|RF-142]], [[SRS#RN-15 — Exclusões sincronizadas|RN-15]], [[SRS#RN-16 — Conflitos|RN-16]], [[SRS#RN-27 — Google|RN-27]] e [[SRS#RN-28 — Conta única|RN-28]].

## 2. Catálogo de Casos de Uso

| ID | Caso de uso | Requisitos | Objetivo |
|---|---|---|---|
| `UC-55` | Conectar conta Google única para identidade e sincronização | [[SRS#RF-95 — Google Drive\|RF-95]], [[SRS#RF-107 — Conta Google única\|RF-107]], [[SRS#RF-124 — Identidade Google\|RF-124]], [[SRS#RN-27 — Google\|RN-27]], [[SRS#RN-28 — Conta única\|RN-28]] | Autenticar uma única conta Google na instalação e habilitar o provedor de sincronização. |
| `UC-56` | Executar sincronização incremental automática ou manual | [[SRS#RF-93 — Dados sincronizados\|RF-93]], [[SRS#RF-94 — Provedor abstrato\|RF-94]], [[SRS#RF-96 — Sincronização automática\|RF-96]], [[SRS#RF-97 — Sincronização manual\|RF-97]], [[SRS#RN-21 — Dados derivados\|RN-21]] | Sincronizar alterações locais e remotas quando houver conectividade ou por comando manual do usuário. |
| `UC-57` | Propagar exclusões permanentes (Tombstones) e estado de lixeira | [[SRS#RF-105 — Exclusões\|RF-105]], [[SRS#RF-106 — Lixeira sincronizada\|RF-106]], [[SRS#RN-15 — Exclusões sincronizadas\|RN-15]] | Garantir que itens movidos/restaurados na lixeira e exclusões permanentes sejam refletidos entre dispositivos sem ressurreição de itens apagados. |
| `UC-58` | Detectar conflitos e preservar sincronização parcial | [[SRS#RF-98 — Conflitos\|RF-98]], [[SRS#RF-104 — Conflitos pendentes\|RF-104]], [[SRS#RN-16 — Conflitos\|RN-16]] | Isolar entidades conflitantes preservando ambas as versões sem interromper a sincronização dos demais dados. |
| `UC-59` | Visualizar diferenças e resolver conflito individualmente | [[SRS#RF-99 — Visualização de diferenças\|RF-99]], [[SRS#RF-103 — Cópias incrementadas\|RF-103]], [[SRS#RN-16 — Conflitos\|RN-16]] | Inspecionar o diff entre a versão local e a remota e escolher manter local, manter remota ou mesclar. |
| `UC-60` | Resolver conflitos em lote (Substituir tudo ou Mesclar tudo) | [[SRS#RF-100 — Resolução em lote\|RF-100]] a [[SRS#RF-103 — Cópias incrementadas\|RF-103]] | Aplicar uma decisão em lote para todos os conflitos pendentes, gerando sufixos `_copy_n` quando houver colisão de nomes. |
| `UC-61` | Desconectar conta Google preservando dados locais | [[SRS#RF-108 — Desconexão Google\|RF-108]], [[SRS#RF-145 — Operação offline\|RF-145]] | Desvincular a conta Google e remover tokens OAuth mantendo todos os dados locais acessíveis offline. |
| `UC-62` | Notificar imediatamente falha de sincronização | [[SRS#RF-142 — Notificação de falha de sincronização\|RF-142]], [[SRS#RNF-06 — Confiabilidade da sincronização\|RNF-06]] | Alertar o usuário imediatamente caso uma sincronização falhe por erro de rede, autenticação ou armazenamento remoto. |

## 3. Detalhamento dos Casos de Uso

### UC-55 — Conectar conta Google única para identidade e sincronização
1. O usuário inicia a conexão com sua conta Google ([[SRS#RF-124 — Identidade Google|RF-124]], [[SRS#RN-27 — Google|RN-27]]).
2. Se já houver uma conta conectada, o sistema impede a adição de uma segunda conta simultânea ([[SRS#RF-107 — Conta Google única|RF-107]], [[SRS#RN-28 — Conta única|RN-28]]).
3. Após autorização OAuth, os tokens são gravados exclusivamente no `SecureStoragePort` local (`RN-07`) e a sincronização inicial (`UC-56`) é disparada.

### UC-56 — Executar sincronização incremental automática ou manual
1. Quando o dispositivo detecta conectividade e alterações pendentes ([[SRS#RF-96 — Sincronização automática|RF-96]]) ou quando o usuário aciona o botão de sincronizar ([[SRS#RF-97 — Sincronização manual|RF-97]]), o `SyncEngineService` consulta a porta `SyncProvider` ([[SRS#RF-94 — Provedor abstrato|RF-94]]).
2. O motor compara os descritores locais e remotos dos 9 tipos de dados sincronizados ([[SRS#RF-93 — Dados sincronizados|RF-93]]).
3. Itens sem conflito são baixados/enviados incrementalmente; após receber novos materiais ou tentativas, os serviços locais de `BC-03` e `BC-04` atualizam as estatísticas e índices RAG derivados em segundo plano ([[SRS#RN-21 — Dados derivados|RN-21]]).

### UC-57 — Propagar exclusões permanentes (Tombstones) e estado de lixeira
1. Mudanças de `LifecycleState` (`Active` ↔ `Trashed`) são sincronizadas como revisões da entidade ([[SRS#RF-106 — Lixeira sincronizada|RF-106]]).
2. Exclusões permanentes são propagadas via registros `Tombstone` no manifesto de sincronização ([[SRS#RF-105 — Exclusões|RF-105]], [[SRS#RN-15 — Exclusões sincronizadas|RN-15]]).

### UC-58 — Detectar conflitos e preservar sincronização parcial
1. Quando um item foi modificado tanto localmente quanto remotamente desde a `baseRevision` com `contentHash` distintos, o `SyncEngineService` cria um registro `SyncConflict` contendo ambas as versões intactas ([[SRS#RF-98 — Conflitos|RF-98]], [[SRS#RN-16 — Conflitos|RN-16]]).
2. Os demais itens não conflitantes prosseguem normalmente até a conclusão da sessão ([[SRS#RF-104 — Conflitos pendentes|RF-104]]).

### UC-59 — Visualizar diferenças e resolver conflito individualmente
1. O usuário abre um conflito pendente e visualiza as diferenças lado a lado entre a versão local e a versão remota ([[SRS#RF-99 — Visualização de diferenças|RF-99]]).
2. O usuário escolhe `KeepLocal`, `KeepRemote` ou `Merge`; o sistema aplica a resolução, incrementa a `revision` e remove o item da fila de conflitos.

### UC-60 — Resolver conflitos em lote (Substituir tudo ou Mesclar tudo)
1. Diante de múltiplos conflitos pendentes, o usuário aciona a resolução em lote ([[SRS#RF-100 — Resolução em lote|RF-100]]):
   - **Substituir tudo por um lado escolhido** (`ReplaceAllWithLocal` ou `ReplaceAllWithRemote` — [[SRS#RF-101 — Substituir tudo|RF-101]]); ou
   - **Mesclar tudo** (`MergeAll` — [[SRS#RF-102 — Mesclar tudo|RF-102]]).
2. Na mesclagem, sempre que duas entidades distintas colidirem em nome onde nomes duplicados não podem coexistir, o sistema renomeia a cópia conflitante com `_copy_1`, `_copy_2`, etc. ([[SRS#RF-103 — Cópias incrementadas|RF-103]], [[decisoes-sincronizacao#DY-04 — Algoritmo de mesclagem e convenção de renomeação _copy_n (RF-102 e RF-103)|DY-04]]).

### UC-61 — Desconectar conta Google preservando dados locais
1. O usuário solicita desconectar sua conta Google ([[SRS#RF-108 — Desconexão Google|RF-108]]).
2. O sistema remove os tokens de autenticação do cofre local, desativa a sincronização em nuvem e preserva integralmente todos os dados locais para uso offline contínuo.

### UC-62 — Notificar imediatamente falha de sincronização
1. Caso ocorra falha de rede, expiração de token ou erro do provedor durante `UC-56`, o sistema aborta a transação remota de forma atômica, mantém as alterações locais na fila de pendências e exibe notificação imediata ao usuário com o diagnóstico da falha ([[SRS#RF-142 — Notificação de falha de sincronização|RF-142]]).
