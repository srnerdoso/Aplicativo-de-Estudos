# Documento de Requisitos de Software (DRS)

## 1. Identificação

**Projeto:** Aplicativo local multiplataforma de estudos e simulados  
**Versão:** 1.0  
**Status:** Requisitos funcionais e não funcionais consolidados  
**Plataformas:** Android e Desktop  
**Arquitetura de execução:** Tauri 2 + React/TypeScript + Rust  
**Persistência:** SQLite  
**IA inicial:** Google Gemini  
**Sincronização inicial:** Google Drive

---

# 2. Visão geral

O sistema será um aplicativo de estudos e simulados, com funcionamento **offline-first**, armazenamento local e recursos de inteligência artificial.

O aplicativo deverá permitir:

- organizar disciplinas, assuntos e subassuntos;
- criar, importar e gerar questões;
- executar simulados;
- registrar tentativas e desempenho;
- identificar pontos fracos;
- revisar questões erradas;
- analisar evolução;
- utilizar IA para geração, correção, explicação e análise;
- consultar materiais de estudo por RAG;
- instalar e executar Skills de agentes;
- sincronizar dados entre dispositivos;
- realizar backups locais;
- importar e exportar dados;
- proteger dados sensíveis localmente.

O sistema não possuirá uma conta própria. A conta Google será utilizada como identidade lógica e para autenticação da sincronização.

---

# 3. Objetivos

## 3.1 Objetivos principais

1. Centralizar questões, materiais e histórico de estudos.
2. Permitir criação e execução flexível de simulados.
3. Produzir dados históricos confiáveis sobre desempenho.
4. Utilizar IA de forma contextualizada e com consumo reduzido de tokens.
5. Permitir uso offline da maior parte do sistema.
6. Preservar privacidade e manter credenciais localmente.
7. Permitir extensibilidade por meio de Skills, agentes, ferramentas e provedores.
8. Permitir sincronização entre dispositivos sem acoplamento arquitetural ao Google Drive.
9. Oferecer recuperação de dados por meio de backups locais.

---

# 4. Escopo

## 4.1 Incluído

- gerenciamento de disciplinas;
- assuntos e subassuntos;
- questões;
- simulados;
- tentativas;
- estatísticas;
- pontos fracos;
- histórico;
- materiais;
- RAG;
- IA;
- agentes;
- Skills;
- ferramentas;
- sincronização;
- Google Drive;
- backups;
- lixeira;
- importação/exportação;
- configurações;
- proteção local;
- acessibilidade;
- logs;
- testes automatizados.

## 4.2 Fora do escopo inicial

- conta própria do aplicativo;
- múltiplos provedores de IA na primeira versão;
- múltiplos provedores de sincronização na primeira implementação;
- criação de novas ferramentas pelas Skills;
- execução de código arbitrário por Skills;
- manipulação direta de arquivos do Google Drive pelo usuário através do aplicativo.

---

# 5. Requisitos funcionais

## 5.1 Disciplinas, assuntos e questões

### RF-01 — Gerenciamento de disciplinas
O sistema deve permitir criar, editar e excluir disciplinas.

### RF-02 — Gerenciamento de assuntos
O sistema deve permitir criar, editar e excluir assuntos vinculados às disciplinas.

### RF-03 — Gerenciamento de subassuntos
O sistema deve permitir criar, editar e excluir subassuntos.

### RF-04 — Associação de questões
Uma questão deve poder ser associada a zero ou várias disciplinas, assuntos e subassuntos conforme o modelo definido.

### RF-05 — Questões sem classificação
O sistema deve permitir questões sem associação temática.

### RF-06 — Criação manual de questões
O usuário deve poder criar questões manualmente.

### RF-07 — Geração de questões por IA
O sistema deve permitir gerar questões utilizando IA.

### RF-08 — Importação de questões
O sistema deve permitir importar questões.

### RF-09 — Tipos de questão
O sistema deve suportar:
- múltipla escolha com uma resposta;
- múltipla escolha com múltiplas respostas;
- verdadeiro/falso;
- resposta aberta.

### RF-10 — Correção de resposta aberta
Respostas abertas devem poder ser avaliadas por IA.

### RF-11 — Dificuldade
A dificuldade pode ser definida pelo usuário ou sugerida/definida pela IA.

### RF-12 — Edição de dificuldade
O usuário deve poder alterar posteriormente a dificuldade.

### RF-13 — Metadados de questão
Uma questão deve poder armazenar:
- tags;
- referência bibliográfica;
- página;
- explicação;
- data de criação;
- origem.

### RF-14 — Origem da questão
A origem deve distinguir, no mínimo:
- manual;
- IA;
- importação.

---

# 6. Simulados e tentativas

### RF-15 — Criação de simulados
O sistema deve permitir criar simulados manualmente ou por critérios.

### RF-16 — Seleção manual
O usuário deve poder selecionar questões individualmente.

### RF-17 — Seleção automática
O sistema deve selecionar questões automaticamente utilizando combinações de critérios.

### RF-18 — Critérios de seleção
Os critérios devem poder incluir:
- aleatoriedade;
- questões não respondidas;
- questões anteriormente erradas;
- pontos fracos;
- dificuldade escolhida.

### RF-19 — Mistura de disciplinas
O usuário deve poder definir se um simulado poderá conter múltiplas disciplinas.

### RF-20 — Mistura de assuntos
O usuário deve poder definir se um simulado poderá conter múltiplos assuntos.

### RF-21 — Pausar simulado
O usuário deve poder pausar um simulado.

### RF-22 — Retomar simulado
O sistema deve preservar o estado pausado e permitir retomá-lo posteriormente.

### RF-23 — Navegação
O usuário deve poder retornar livremente às questões anteriores.

### RF-24 — Correção configurável
O momento da correção deve ser configurável.

### RF-25 — Alteração durante o simulado
O usuário deve poder alterar uma resposta antes da finalização.

### RF-26 — Alteração após finalização
O usuário deve poder alterar uma resposta mesmo depois da finalização.

### RF-27 — Histórico de alteração
Alterações posteriores devem preservar:
- resposta anterior;
- nova resposta;
- data/hora da alteração.

### RF-28 — Recalcular tentativa
Uma alteração posterior deve atualizar o resultado da tentativa original.

### RF-29 — Registro completo da tentativa
O sistema deve registrar, no mínimo:
- questão apresentada;
- resposta;
- resposta correta;
- acerto/erro;
- tempo por questão;
- data/hora;
- explicação apresentada;
- avaliação de resposta aberta;
- modelo de IA utilizado na avaliação.

### RF-30 — Nova tentativa
O usuário deve poder refazer um simulado como uma nova tentativa independente.

### RF-31 — Histórico de tentativas
Cada tentativa deve ser preservada no histórico.

### RF-32 — Resultado do simulado
O resultado deve apresentar:
- acertos;
- erros;
- precisão;
- tempo total derivado;
- tempo médio derivado;
- desempenho por disciplina;
- desempenho por assunto;
- desempenho por subassunto;
- desempenho por dificuldade;
- questões erradas;
- explicações/correções;
- comparação com tentativas anteriores.

### RF-33 — Comparação de tentativas
O sistema deve permitir comparar tentativas anteriores.

---

# 7. Desempenho e estatísticas

### RF-34 — Consulta histórica
O sistema deve calcular desempenho considerando todo o histórico.

### RF-35 — Período selecionável
O usuário deve poder selecionar períodos para análise.

### RF-36 — Dimensões estatísticas
As análises devem considerar:
- disciplina;
- assunto;
- subassunto;
- dificuldade;
- tipo de questão.

### RF-37 — Identificação de pontos fracos
O sistema deve identificar automaticamente pontos fracos.

### RF-38 — Fatores de ponto fraco
O cálculo deve considerar:
- acurácia;
- quantidade de erros;
- recência;
- dificuldade;
- tempo por questão.

### RF-39 — Pesos configuráveis
Os pesos dos fatores de ponto fraco devem ser configuráveis.

### RF-40 — Dados mínimos
A quantidade mínima de dados necessária para classificar um ponto fraco deve ser configurável.

### RF-41 — Intensidade
Pontos fracos devem possuir níveis de intensidade.

### RF-42 — Evolução
O sistema deve apresentar evolução de:
- acurácia;
- quantidade de questões;
- tempo médio por questão;
- desempenho por disciplina;
- desempenho por assunto.

### RF-43 — Revisão de questões erradas
O sistema deve permitir revisar questões erradas com filtros configuráveis.

### RF-44 — Simulado de recuperação
O sistema deve permitir criar uma revisão priorizando questões erradas e pontos fracos.

### RF-45 — Recuperação de ponto fraco
Um ponto fraco será considerado recuperado após três respostas corretas consecutivas.

### RF-46 — Peso da dificuldade na recuperação
A dificuldade deve influenciar o peso dos acertos durante a recuperação.

### RF-47 — Histórico de recuperação
Um ponto fraco recuperado deve permanecer no histórico como recuperado.

### RF-48 — Análise por IA
A IA deve poder:
- identificar pontos fracos;
- sugerir assuntos;
- identificar padrões de erro;
- sugerir questões.

### RF-49 — Exclusão de tentativa
O usuário deve poder excluir uma tentativa individual.

### RF-50 — Exclusão do histórico
O usuário deve poder excluir todo o histórico.

### RF-51 — Exclusão das estatísticas
Dados excluídos não devem influenciar estatísticas.

### RF-52 — Tempo por questão
O sistema deve registrar e utilizar o tempo de cada questão.

### RF-53 — Dashboard
O dashboard deve apresentar desempenho geral e atividade recente.

---

# 8. IA, agentes e Skills

### RF-54 — Gemini
A primeira integração de IA será com o Google Gemini.

### RF-55 — Modelo global
O usuário deve poder selecionar o modelo de IA globalmente.

### RF-56 — Credenciais
O usuário deve fornecer suas credenciais de IA.

### RF-57 — Credenciais locais
Credenciais devem permanecer exclusivamente no dispositivo.

### RF-58 — Skills
O sistema deve permitir instalar, editar, ativar, desativar, substituir e restaurar Skills.

### RF-59 — Skills locais
Skills devem ser importadas a partir de arquivos locais.

### RF-60 — Manifesto
Cada Skill deve possuir metadados padronizados.

### RF-61 — Capacidades
A Skill deve declarar explicitamente as capacidades e recursos solicitados.

### RF-62 — Contexto solicitado
A Skill deve declarar explicitamente os dados/contextos necessários.

### RF-63 — Ferramentas existentes
Skills somente poderão utilizar ferramentas previamente disponibilizadas pelo aplicativo.

### RF-64 — Criação de ferramentas
Skills não poderão criar novas ferramentas.

### RF-65 — Validação de Skills
O sistema deve validar Skills antes da ativação.

### RF-66 — Bloqueio
Skills inválidas ou não confiáveis devem poder ser bloqueadas/desativadas.

### RF-67 — Visualização de permissões
O usuário deve visualizar capacidades e permissões antes da ativação.

### RF-68 — Agentes especializados
O sistema deve possuir agentes especializados para:
- geração de questões;
- correção de respostas abertas;
- tutoria/explicação;
- análise de desempenho;
- pesquisa/RAG.

### RF-69 — Orquestração
Um agente principal/orquestrador deve coordenar os agentes especializados.

### RF-70 — Comunicação entre agentes
Agentes especializados devem se comunicar somente por meio do agente principal.

### RF-71 — Contexto automático
O sistema deve compor automaticamente o contexto relevante para cada operação.

### RF-72 — RAG contextual
O sistema deve utilizar RAG quando for relevante para a operação.

### RF-73 — Questões geradas como rascunho
Questões geradas por IA devem ser armazenadas como rascunho até aprovação.

### RF-74 — Aprovação de questão
O usuário deve poder aprovar ou rejeitar questões geradas.

### RF-75 — Revisão de correção
O usuário deve poder aceitar, rejeitar ou editar manualmente uma avaliação de resposta aberta.

### RF-76 — Histórico de conversas
Conversas com IA devem ser armazenadas localmente.

### RF-77 — Exclusão de conversas
O usuário deve poder excluir conversas.

### RF-78 — Falha do provedor
Quando o provedor de IA estiver indisponível, o sistema deve informar o usuário e permitir troca de provedor quando houver outro configurado.

---

# 9. Materiais e RAG

### RF-79 — Materiais
O sistema deve permitir gerenciar materiais de estudo.

### RF-80 — Formatos
O sistema deve suportar inicialmente:
- PDF;
- TXT;
- Markdown;
- páginas web;
- outros formatos futuramente.

### RF-81 — Associação de materiais
Materiais podem ser associados a:
- disciplinas;
- assuntos;
- questões;
- múltiplos desses elementos.

### RF-82 — Reutilização
Um material deve existir como uma entidade única, mesmo quando associado a vários elementos.

### RF-83 — Indexação automática
Materiais devem ser indexados automaticamente quando aplicável.

### RF-84 — Indexação em segundo plano
A indexação de materiais grandes deve ocorrer em segundo plano.

### RF-85 — Progresso
O sistema deve informar o progresso da indexação.

### RF-86 — Reindexação manual
O usuário deve poder solicitar reindexação manual.

### RF-87 — Substituição de material
Ao substituir um PDF/material indexado, o sistema deve solicitar confirmação antes de reindexar.

### RF-88 — Exclusão de material
A exclusão de um material deve remover seu índice RAG associado.

### RF-89 — Busca textual
O sistema deve permitir busca manual por texto exato.

### RF-90 — Recuperação contextual
A IA deve pesquisar automaticamente materiais relevantes quando necessário.

### RF-91 — Referências RAG
Resultados RAG devem preservar referências:
- documento;
- página;
- capítulo/seção, quando disponível.

### RF-92 — Contexto adaptativo
O sistema deve selecionar somente o contexto relevante para cada interação de IA.

---

# 10. Sincronização

### RF-93 — Dados sincronizados
O sistema deve sincronizar:
- questões;
- disciplinas;
- assuntos;
- simulados;
- tentativas;
- histórico de IA;
- materiais/PDFs;
- Skills;
- configurações sincronizáveis.

### RF-94 — Provedor abstrato
A arquitetura deve abstrair o provedor de sincronização.

### RF-95 — Google Drive
Google Drive será o primeiro provedor de sincronização.

### RF-96 — Sincronização automática
O sistema deve sincronizar automaticamente quando houver conectividade.

### RF-97 — Sincronização manual
O usuário deve poder iniciar uma sincronização manual.

### RF-98 — Conflitos
O sistema deve detectar conflitos entre versões.

### RF-99 — Visualização de diferenças
O usuário deve poder visualizar diferenças entre versões quando aplicável.

### RF-100 — Resolução em lote
O usuário deve poder resolver conflitos em lote.

### RF-101 — Substituir tudo
A resolução em lote deve permitir substituir todas as versões conflitantes por um lado escolhido.

### RF-102 — Mesclar tudo
A resolução em lote deve permitir mesclar as versões.

### RF-103 — Cópias incrementadas
Quando a mesclagem produzir entidades que não possam coexistir com o mesmo nome, o sistema deverá gerar nomes incrementados, como `_copy_1`, `_copy_2`.

### RF-104 — Conflitos pendentes
Conflitos não resolvidos devem preservar ambas as versões e não impedir a sincronização de outros dados.

### RF-105 — Exclusões
Exclusões devem ser propagadas entre dispositivos.

### RF-106 — Lixeira sincronizada
Restaurações e exclusões na lixeira devem ser sincronizadas.

### RF-107 — Conta Google única
Cada instalação deve utilizar uma única conta Google para identidade/sincronização.

### RF-108 — Desconexão Google
Ao desconectar a conta Google, os dados locais devem permanecer disponíveis e o aplicativo deve continuar funcionando sem sincronização.

---

# 11. Backup

### RF-109 — Backup automático
O sistema deve realizar backups automáticos locais.

### RF-110 — Intervalo
O intervalo de backup deve ser configurável.

**Valor padrão:** 30 minutos.

### RF-111 — Retenção
A retenção de backups deve ser configurável.

**Valor padrão:** 2 dias.

### RF-112 — Snapshot
Cada backup deve representar um snapshot completo do estado respaldado.

### RF-113 — Limpeza
Backups fora do período de retenção devem ser removidos automaticamente.

### RF-114 — Restauração
O usuário deve poder restaurar um backup.

### RF-115 — Restauração integral
A restauração de backup deve restaurar o estado integral correspondente ao snapshot.

### RF-116 — Backup pré-restauração
Antes de restaurar, o sistema deve criar automaticamente um backup do estado atual.

---

# 12. Configurações e segurança

### RF-117 — Configurações
O sistema deve permitir configurar:
- tema;
- modelo de IA;
- comportamento dos simulados;
- backup;
- sincronização;
- RAG/indexação;
- notificações;
- outras configurações funcionais.

### RF-118 — Configurações sincronizáveis
Configurações funcionais devem ser sincronizadas.

### RF-119 — Configurações locais
Configurações dependentes do dispositivo devem permanecer locais, incluindo:
- tamanho de texto;
- zoom;
- responsividade;
- outras preferências diretamente relacionadas ao dispositivo.

### RF-120 — Proteção local
O sistema deve permitir proteção por PIN/senha.

### RF-121 — Biometria
O sistema deve utilizar biometria quando disponível.

### RF-122 — Criptografia
Dados sensíveis locais devem ser criptografados.

### RF-123 — Credenciais não sincronizadas
Credenciais e segredos nunca devem ser sincronizados ou incluídos em backups.

### RF-124 — Identidade Google
A identidade lógica do usuário deve utilizar a conta Google conectada, sem conta própria do aplicativo.

---

# 13. Interface e acessibilidade

### RF-125 — Navegação principal
A interface deve possuir dashboard e seções independentes.

### RF-126 — Adaptação multiplataforma
A interface deve preservar a mesma identidade funcional entre Android e Desktop, adaptando-se às características de cada plataforma.

### RF-127 — Navegação durante simulado
O usuário deve poder acessar outras áreas durante um simulado.

### RF-128 — Tamanho de texto
O usuário deve poder ajustar o tamanho dos textos.

### RF-129 — Alto contraste
O sistema deve oferecer suporte a alto contraste.

### RF-130 — Navegação por teclado
A versão desktop deve permitir navegação por teclado.

### RF-131 — Leitores de tela
A interface deve oferecer suporte a tecnologias de leitores de tela.

### RF-132 — Densidade
O usuário deve poder ajustar a densidade/informação exibida na interface.

---

# 14. Importação, exportação e ciclo de vida

### RF-133 — Importação
O sistema deve importar questões em:
- JSON;
- CSV;
- TXT;
- formatos Anki.

### RF-134 — Detecção de duplicidade
O sistema deve detectar automaticamente possíveis questões duplicadas durante importação.

### RF-135 — Conflitos de importação
Quando houver conflito durante importação, o usuário deve decidir como proceder.

### RF-136 — Exportação
O usuário deve poder selecionar quais dados deseja exportar.

### RF-137 — Restauração segura
Antes de restaurar dados exportados/backup, o sistema deve preservar o estado atual quando aplicável.

### RF-138 — Lixeira
Dados excluídos devem passar pela lixeira antes da exclusão definitiva, respeitando a política configurável de retenção.

### RF-139 — Exclusão permanente
O usuário deve poder excluir definitivamente itens da lixeira.

### RF-140 — Restauração da lixeira
O usuário deve poder restaurar itens da lixeira.

---

# 15. Qualidade, observabilidade e operação

### RF-141 — Testes de regras de negócio
O sistema deve possuir alta cobertura automatizada das regras de negócio.

### RF-142 — Notificação de falha de sincronização
Falhas de sincronização devem ser informadas imediatamente ao usuário.

### RF-143 — Logs locais
O sistema deve manter logs diagnósticos locais.

### RF-144 — Conteúdo sensível em logs
Logs somente poderão conter conteúdo de questões, conversas ou documentos mediante consentimento/configuração explícita do usuário.

### RF-145 — Operação offline
O aplicativo deve continuar funcionando sem serviços externos sempre que a operação não depender deles.

### RF-146 — Atualizações
O aplicativo deve informar o usuário sobre atualizações e permitir que ele decida quando aplicá-las.

### RF-147 — Auditoria de dependências
O projeto deve possuir mecanismos automatizados de auditoria de vulnerabilidades em dependências.

### RF-148 — Lockfiles
Dependências devem utilizar lockfiles versionados.

---

# 16. Regras de negócio

### RN-01 — Independência das tentativas
Cada execução de um simulado constitui uma tentativa independente.

### RN-02 — Histórico
Tentativas não devem ser sobrescritas por novas execuções.

### RN-03 — Alteração posterior
Alterações de respostas após a finalização modificam a tentativa original e recalculam seu resultado.

### RN-04 — Histórico de alteração
Alterações posteriores devem preservar resposta anterior, resposta nova e data/hora.

### RN-05 — Resposta aberta
A avaliação de resposta aberta por IA deve armazenar o modelo utilizado.

### RN-06 — Questões geradas
Questões geradas por IA não entram automaticamente como questões definitivas; permanecem como rascunho até aprovação.

### RN-07 — Credenciais
Credenciais são exclusivamente locais.

### RN-08 — Material único
Um mesmo material associado a múltiplas entidades não deve ser duplicado fisicamente nem no índice RAG.

### RN-09 — Índice por versão
O índice RAG deve estar vinculado à versão do material indexado.

### RN-10 — Exclusão de material
A exclusão de material implica remoção de seu índice RAG.

### RN-11 — Contexto mínimo
A IA deve receber somente o conhecimento necessário para a operação atual.

### RN-12 — Agente principal
Agentes especializados somente são acionados pelo agente orquestrador.

### RN-13 — Ferramentas
Skills não criam ferramentas e somente utilizam ferramentas existentes e permitidas.

### RN-14 — Permissões
Cada Skill deve declarar explicitamente os recursos e capacidades solicitados.

### RN-15 — Exclusões sincronizadas
Exclusões devem possuir informação suficiente para impedir que um item excluído reapareça durante sincronização.

### RN-16 — Conflitos
Conflitos não devem ser resolvidos automaticamente descartando uma versão.

### RN-17 — Lixeira
Itens excluídos permanecem recuperáveis durante o período configurado.

### RN-18 — Recuperação
Após três respostas corretas consecutivas, um ponto fraco é considerado recuperado.

### RN-19 — Dificuldade
A dificuldade deve influenciar a recuperação de pontos fracos.

### RN-20 — Histórico de pontos fracos
Pontos fracos recuperados continuam disponíveis no histórico.

### RN-21 — Dados derivados
Estatísticas, pontos fracos e índices RAG são reconstruíveis e não precisam ser sincronizados.

### RN-22 — Backup
Backups são independentes da sincronização.

### RN-23 — Backup local
Backups são armazenados localmente.

### RN-24 — Backup completo
Cada backup é um snapshot completo.

### RN-25 — Pré-restauração
Toda restauração deve gerar backup do estado atual antes de alterar os dados.

### RN-26 — Configurações locais
Preferências relacionadas diretamente às características do dispositivo não são sincronizadas.

### RN-27 — Google
A desconexão da conta Google não deve apagar os dados locais.

### RN-28 — Conta única
Uma instalação não deve manter múltiplas contas Google simultaneamente.

---

# 17. Requisitos não funcionais

## RNF-01 — Baixo consumo de tokens
O sistema deve minimizar o consumo de tokens por meio de:
- RAG;
- recuperação seletiva;
- poucos chunks relevantes;
- filtragem;
- reranking;
- resumo de histórico;
- contexto estruturado;
- cache quando apropriado.

## RNF-02 — Offline-first
A maior parte das funcionalidades locais deve funcionar sem internet.

## RNF-03 — Privacidade
Dados devem permanecer localmente sempre que possível, minimizando transmissão para serviços externos.

## RNF-04 — Segurança de credenciais
Credenciais e segredos devem ser armazenados com mecanismos seguros do sistema operacional e nunca enviados para sincronização.

## RNF-05 — Integridade
Operações de persistência, sincronização, importação e restauração devem preservar a integridade dos dados.

## RNF-06 — Confiabilidade da sincronização
Falhas não devem causar perda silenciosa de dados.

## RNF-07 — Performance
Operações locais devem possuir baixa latência.

## RNF-08 — Escalabilidade local
O armazenamento local deve suportar crescimento significativo do volume de questões, tentativas e materiais.

## RNF-09 — Disponibilidade da IA
Falhas externas de IA não devem comprometer funcionalidades que não dependem da IA.

## RNF-10 — Extensibilidade
A arquitetura deve permitir futuros:
- provedores de IA;
- provedores de sincronização;
- formatos de materiais;
- agentes;
- ferramentas;
- Skills.

## RNF-11 — Manutenibilidade
O sistema deve separar domínio, aplicação, infraestrutura e apresentação.

## RNF-12 — Testabilidade
Regras de negócio devem ser testáveis independentemente de infraestrutura externa.

## RNF-13 — Portabilidade
O aplicativo deve funcionar em Android e Desktop utilizando uma base de código compartilhada sempre que possível.

## RNF-14 — Usabilidade
Operações comuns devem exigir poucos passos e apresentar estados claramente.

## RNF-15 — Observabilidade
O sistema deve fornecer logs diagnósticos locais sem expor conteúdo sensível sem consentimento.

## RNF-16 — Segurança de dependências
O projeto deve utilizar lockfiles e auditoria automatizada de vulnerabilidades.

## RNF-17 — Relevância de recuperação
O sistema RAG deve priorizar relevância dos documentos/chunks recuperados.

---

# 18. Arquitetura tecnológica preliminar

## 18.1 Stack

- React
- TypeScript
- Vite
- Zustand
- Zod
- Tauri 2
- Rust
- SQLite
- Google Gemini
- Google Drive
- ADK para orquestração de agentes/Skills/contexto
- Vitest
- React Testing Library
- Playwright
- GitHub Actions
- Dependabot

## 18.2 Organização arquitetural

```text
src/
├── domain/
│   ├── question/
│   ├── simulation/
│   ├── study/
│   └── subject/
│
├── application/
│   ├── create-simulation/
│   ├── answer-question/
│   ├── generate-question/
│   └── synchronize/
│
├── infrastructure/
│   ├── sqlite/
│   ├── sync/
│   ├── ai/
│   ├── rag/
│   └── secure-storage/
│
└── presentation/
    └── react/
```

A divisão acima é preliminar e deverá ser refinada durante a modelagem.

---

# 19. Arquitetura de IA

O fluxo conceitual será:

```text
Usuário
   ↓
Interface
   ↓
Agente Orquestrador
   ↓
Composição dinâmica de contexto
   ├── Questão
   ├── Resposta
   ├── Histórico
   ├── Desempenho
   ├── Materiais/RAG
   └── Conversação atual
   ↓
Agente especializado
   ↓
Gemini
```

Quando houver necessidade de conhecimento externo aos dados estruturados, o sistema poderá executar:

```text
Material
   ↓
Extração
   ↓
Chunking
   ↓
Embeddings
   ↓
Índice local
   ↓
Busca semântica
   ↓
Filtragem/Reranking
   ↓
Chunks relevantes
   ↓
Contexto do agente
```

As referências deverão preservar documento, página e capítulo/seção quando disponíveis.

---

# 20. Segurança e permissões

A integração com Tauri deve utilizar o princípio do menor privilégio.

Ferramentas devem expor operações específicas, em vez de fornecer acesso irrestrito ao sistema de arquivos.

Exemplos conceituais:

```text
read_pdf(documentId, pages)
search_documents(query)
get_question(id)
search_questions(criteria)
get_performance(criteria)
```

Não deverá existir uma ferramenta genérica que permita a uma Skill acessar arbitrariamente o filesystem.

Skills não poderão executar código arbitrário.

---

# 21. Modelo de sincronização

A arquitetura deve utilizar uma abstração semelhante a:

```text
SyncProvider
    └── GoogleDriveSyncProvider
```

O domínio não deve depender diretamente do Google Drive.

O mesmo princípio deverá ser aplicado a provedores de IA:

```text
AIProvider
    └── GeminiProvider
```

Isso permite adicionar futuros provedores sem modificar o domínio.

---

# 22. Modelo de backup

Backup e sincronização possuem responsabilidades diferentes:

**Sincronização**
- mantém o estado compartilhado atual entre dispositivos;
- propaga alterações e exclusões;
- resolve conflitos.

**Backup**
- mantém snapshots históricos locais;
- permite recuperação;
- possui intervalo configurável;
- possui retenção configurável.

Configuração inicial:

```text
Intervalo: 30 minutos
Retenção: 2 dias
Armazenamento: local
Estratégia: snapshot completo
```

---

# 23. Ciclo de vida de dados

Dados excluídos seguem:

```text
Ativo
  ↓
Lixeira
  ├── Restaurar → Ativo
  └── Excluir permanentemente
```

A exclusão e a restauração devem ser representadas de forma que a sincronização consiga preservar a intenção do usuário entre dispositivos.

---

# 24. Estratégia de testes

O foco principal de cobertura deve ser o domínio e as regras de negócio.

### Testes unitários
- entidades;
- value objects;
- cálculo de desempenho;
- pontos fracos;
- recuperação;
- seleção de questões;
- regras de simulados;
- conflitos;
- importação.

### Testes de integração
- SQLite;
- RAG;
- sincronização;
- armazenamento seguro;
- integração com IA.

### Testes de interface
- React Testing Library;
- Playwright.

### Princípio
A maior parte das regras de negócio deve ser testável sem depender de Gemini, Google Drive, filesystem ou interface gráfica.

---

# 25. Restrições e decisões arquiteturais

1. SQLite é a persistência local principal.
2. O domínio não deve conhecer detalhes do SQLite.
3. Google Drive é apenas o primeiro provedor de sincronização.
4. Gemini é apenas o primeiro provedor de IA.
5. Credenciais nunca são sincronizadas.
6. Skills não criam ferramentas.
7. Skills não executam código arbitrário.
8. O aplicativo deve funcionar offline sempre que a funcionalidade não exigir serviço externo.
9. RAG é local sempre que tecnicamente possível.
10. Dados derivados devem ser reconstruíveis.
11. Backup não substitui sincronização.
12. Sincronização não substitui backup.
13. O sistema não terá conta própria.
14. Uma instalação utiliza uma única conta Google.
15. A UI deve adaptar-se a Android e Desktop.
16. Preferências específicas de responsividade permanecem locais.

---

# 26. Documentação e modelagem

### DR-01 — Cofre de documentação
O projeto deverá possuir um **vault do Obsidian** como repositório principal da documentação técnica e da modelagem do sistema.

- O vault deverá estar no mesmo repositório Git do projeto.
- O vault deverá ficar em um diretório separado do código-fonte da aplicação.
- A documentação deverá ser versionada junto ao projeto.
- O vault poderá conter requisitos, decisões arquiteturais, documentação de domínio, regras de negócio, diagramas e demais artefatos de engenharia.
- O Obsidian será utilizado como ferramenta de navegação e edição da documentação, não como dependência da aplicação.

Estrutura inicial: 

```text
projeto/
├── docs/
│   ├── StudyApp/
│      ├── .obsidian/
│      ├── requisitos/
│      ├── arquitetura/
│      ├── modelagem/
│      ├── decisoes/
│      └── ...
│
└── app/
    ├── src/
    ├── tests/
    └── ...
```

### DR-02 — Mermaid como formato padrão de diagramas
A documentação deverá utilizar **Mermaid como formato padrão para diagramas**.

Os diagramas Mermaid deverão ser armazenados diretamente em arquivos Markdown sempre que isso for adequado, permitindo:

- versionamento pelo Git;
- edição por agentes de IA;
- revisão das alterações por diff;
- renderização nativa pelo GitHub;
- visualização integrada no Obsidian;
- manutenção dos diagramas junto da documentação que os explica.

Mermaid será tratado principalmente como uma ferramenta de documentação visual, e não como um modelo formal obrigatório que a implementação deverá seguir rigidamente.

### DR-03 — Modelagem formal seletiva
A modelagem formal não deverá ser obrigatória para todo o sistema.

Deverão ser formalizadas principalmente as decisões que possuam impacto relevante no domínio ou na arquitetura, como:

- entidades centrais do domínio;
- relacionamentos importantes;
- agregados e Aggregate Roots, quando necessários;
- invariantes relevantes;
- limites de módulos ou Bounded Contexts;
- fluxos de negócio críticos;
- decisões arquiteturais que exijam representação estrutural.

Detalhes de implementação e estruturas sujeitas a mudanças frequentes poderão ser documentados por diagramas derivados da implementação, sem obrigação de manter um modelo formal completo e sincronizado com o código.

O objetivo é reduzir o custo de manutenção da documentação em um processo de desenvolvimento ágil e iterativo.

### DR-04 — Canvas para exploração
O Canvas nativo do Obsidian poderá ser utilizado para exploração visual, brainstorming e organização conceitual durante a análise e modelagem.

O Canvas não será considerado fonte normativa do modelo e não substituirá os artefatos textuais versionados.

### DR-05 — Documentação orientada a agentes
A documentação e os modelos deverão utilizar formatos que possam ser lidos, interpretados e modificados por agentes de IA, priorizando **Markdown e Mermaid** em detrimento de formatos exclusivamente gráficos.

Os diagramas deverão ser considerados documentação derivada sempre que não houver uma decisão explícita de modelagem formal associada a eles. A documentação deverá permanecer compatível com o fluxo de desenvolvimento orientado por SDD.

### DR-06 — Uso excepcional de outras linguagens de diagramas
Outras linguagens de diagramas, incluindo PlantUML, poderão ser utilizadas quando Mermaid não representar adequadamente uma necessidade específica de modelagem.

A introdução de outra linguagem deverá ocorrer de forma localizada, sem exigir a conversão dos diagramas existentes.

---

# 27. Pontos de atenção para a modelagem

Embora os requisitos estejam fechados, algumas decisões de implementação deverão ser tomadas durante a modelagem:

- estrutura exata da entidade `Attempt`;
- histórico de alterações de respostas;
- representação de versões;
- algoritmo matemático dos pontos fracos;
- modelo de pesos configuráveis;
- estrutura da lixeira;
- tombstones para exclusões sincronizadas;
- representação de conflitos;
- algoritmo de mesclagem;
- convenção `_copy_n`;
- formato concreto do manifesto de Skill compatível com o padrão escolhido;
- armazenamento e versionamento de Skills;
- modelo de material e suas versões;
- estrutura do índice RAG;
- estratégia de embeddings;
- representação de referências de página/seção;
- entidades e agregados;
- limites entre módulos;
- estratégia de transações SQLite;
- criptografia de dados sensíveis;
- armazenamento seguro de tokens OAuth;
- mecanismo de sincronização incremental;
- resolução de concorrência.

Esses itens não devem ser tratados como novos requisitos funcionais sem necessidade; são decisões de projeto que deverão ser derivadas dos requisitos já estabelecidos.

---

# 28. Critérios gerais de aceitação

O sistema deverá ser considerado aderente aos requisitos quando:

1. puder funcionar localmente sem internet para operações que não dependam de serviços externos;
2. preservar questões, tentativas e histórico de forma consistente;
3. permitir criação e execução dos tipos de simulados definidos;
4. calcular desempenho e pontos fracos conforme as regras configuradas;
5. utilizar IA somente quando necessário e com contexto relevante;
6. permitir uso de materiais via RAG;
7. permitir instalação e controle de Skills conforme suas capacidades declaradas;
8. sincronizar dados por meio de uma camada abstrata;
9. resolver conflitos sem perda silenciosa de versões;
10. possuir backups locais restauráveis;
11. proteger credenciais e dados sensíveis;
12. funcionar em Android e Desktop;
13. possuir cobertura automatizada significativa das regras de negócio;
14. permitir evolução futura sem acoplamento ao Gemini ou Google Drive.

---

# 29. Próxima etapa

Com o DRS consolidado, a próxima etapa recomendada é a **modelagem conceitual seletiva**, começando por:

1. identificação das entidades centrais;
2. Value Objects relevantes;
3. relacionamentos importantes;
4. agregados e Aggregate Roots quando necessários;
5. invariantes e regras de domínio;
6. módulos/Bounded Contexts;
7. casos de uso prioritários;
8. identificação dos diagramas realmente úteis para documentação.

A modelagem deve ser derivada deste DRS, sem introduzir funcionalidades que não estejam justificadas pelos requisitos. Os diagramas não deverão ser tratados como uma barreira à evolução do sistema: quando os requisitos, o SDD ou a implementação mudarem, a documentação deverá ser atualizada conforme a necessidade e o nível de formalidade de cada artefato.
