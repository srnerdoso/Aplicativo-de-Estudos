---
trigger: always_on
---

# Eficiência de Contexto e Terminal

* **Saídas de terminal:** Ao executar testes ou builds (`pnpm test`, `cargo test`), filtre a saída no PowerShell (`Select-Object -Last 40` ou `Select-String -Pattern "FAIL|ERROR|Error|failed"`) ou redirecione saídas extensas para um arquivo temporário e leia apenas as falhas.
* **Leitura econômica:** Não reabra arquivos já conhecidos no contexto nem liste diretórios inteiros quando `gitnexus`, `git grep` ou `Select-String` puderem localizar o trecho exato.
* **Respostas objetivas:** Mantenha respostas concisas e evite explicações extensas quando a tarefa for puramente de execução.
