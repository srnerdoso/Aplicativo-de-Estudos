---
trigger: always_on
---

# Eficiência de Contexto e Terminal

* **Saídas de terminal:** Ao executar testes ou builds (`pnpm test`, `cargo test`), filtre a saída no PowerShell (`Select-Object -Last 40` ou `Select-String -Pattern "FAIL|ERROR|Error|failed"`) ou redirecione saídas extensas para um arquivo temporário e leia apenas as falhas.
* **Leitura econômica:** Não reabra arquivos já conhecidos no contexto nem liste diretórios inteiros quando `gitnexus`, `git grep` ou `Select-String` puderem localizar o trecho exato.
* **Leitura por janela (`StartLine`/`EndLine`):** evitar ler arquivos >200 linhas inteiros quando `git grep -n`, `Select-String` ou `gitnexus` localizar o trecho.
* **Batching em paralelo:** agrupar leituras e buscas independentes no mesmo turno para reduzir round-trips (evitando reenviar o histórico à toa).
* **Respostas objetivas:** Mantenha respostas concisas e evite explicações extensas quando a tarefa for puramente de execução.
