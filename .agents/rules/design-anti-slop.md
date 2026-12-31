---
trigger: model_decision
description: "Aplicar ao criar, revisar ou editar banners, Social Previews, interfaces, tokens visuais ou designs no Figma no StudyApp: define a identidade visual Editorial Suíça aprovada do projeto (princípios editoriais, paleta, tipografia, motivo geométrico e caminhos de assets), complementando design-anti-slop-global.md."
---

# Identidade Visual Editorial Suíça — StudyApp

*(Complementa `design-anti-slop-global.md`, sem duplicar guardrails gerais Anti-AI Slop ou dimensões padrão do GitHub.)*

## 1. Direção Criativa e Princípios Editoriais

* **Conceito:** *Editorial Técnico & Instrumento de Precisão* (folha de prova, caderno técnico, rigor acadêmico).
* **Elementos Visuais do Estilo (Editorial Suíço):**
  1. **Espaço Negativo (Respiro):** trate o vazio como peso estrutural para isolar o título — não preencha cada centímetro com caixas ou bordas.
  2. **Contraste de Escala:** diferença marcante entre o título heroico (`104–132px`) e metadados técnicos (`12–16px`), com texto alinhado à esquerda (*ragged-right*).
  3. **Forma, Sangria (*Bleed*) e Figura-Fundo:** formas geométricas fortes que sangrem para fora das bordas e recortes figura-fundo para gerar profundidade sem sombras.
  4. **Linha, Ritmo e Tensão Visual:** linhas `1px` direcionais, matrizes modulares, cruzetas de registro (`+`) e **um único ponto focal** de alto contraste.
* **Motivo Geométrico:** matriz modular que funde **Grafo DAG** e **Folha de Gabarito** (anéis vazados, nós sólidos, arestas direcionais, sangria em petróleo e nó focal em vermelhão).

## 2. Tipografia

* **Display / Marca:** `Newsreader` (`SemiBold`, tracking `-3.5%`)
* **Corpo / Subtítulos:** `IBM Plex Sans` (`Regular` / `Medium`)
* **Metadados / Códigos / Cronômetro:** `IBM Plex Mono` (`Regular` / `Medium`, `tabular-nums`)

## 3. Paleta de Cores

| Papel | Light (*Papel Técnico*) | Dark (*Grafite de Bancada*) |
| :--- | :--- | :--- |
| **Fundo Primário** | `#F4F1EA` | `#141513` |
| **Painel / Superfície** | `#EAE5D9` | `#1C1E1B` |
| **Tinta / Texto Primário** | `#141513` | `#ECE9E0` |
| **Texto Secundário** | `#4A4D46` | `#9FA39A` |
| **Acento Estrutural (Petróleo)** | `#1B4D5C` | `#235E70` |
| **Ponto Focal (Vermelhão)** | `#C94424` | `#D95634` |

## 4. Referências de Design e Assets no Repositório

* **Figma (Design System, Protótipos e Banners):** [StudyApp UI/UX Design](https://www.figma.com/design/Rzcs8ps4F6WX3pt1GXSL4s/StudyApp-%E2%80%94-Complete-UI-UX-Design--SRS-v1.0-?t=YPMhZRLKb98CjNrH-1)
* **README Desktop:** `docs/assets/banner-dark.png` e `docs/assets/banner-light.png`
* **README Mobile:** `docs/assets/banner-mobile-dark.png` e `docs/assets/banner-mobile-light.png`
* **Social Preview:** `docs/assets/social-preview.png`
