#!/usr/bin/env node
/**
 * Gera um visualizador HTML standalone a partir de docs/flows/data/<modulo>.json.
 * Uso: node docs/flows/build-flow.mjs <modulo>
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.join(__dirname, "template.html");
const DATA_DIR = path.join(__dirname, "data");
const PLACEHOLDER = "/*__FLOW_DATA__*/";
const REQUIRED_STAGES = ["input", "processing", "output", "exceptions"];
const VALID_STAGES = new Set(REQUIRED_STAGES);
const VALID_KINDS = new Set(["code", "payload", "rule", "ui_ipc"]);
const VALID_EDGE_KINDS = new Set(["flow", "exception"]);

function fail(message) {
  console.error(`[build-flow] Erro: ${message}`);
  process.exit(1);
}

function validateDetails(details, prefix) {
  if (details === undefined) return;
  if (!Array.isArray(details)) {
    fail(`${prefix}.details deve ser um array.`);
  }
  for (const [dIdx, detail] of details.entries()) {
    if (!detail || typeof detail !== "object") {
      fail(`${prefix}.details[${dIdx}] inválido.`);
    }
    if (!VALID_KINDS.has(detail.kind)) {
      fail(`${prefix}.details[${dIdx}].kind inválido: "${detail.kind}".`);
    }
    if (typeof detail.label !== "string" || !detail.label.trim()) {
      fail(`${prefix}.details[${dIdx}].label obrigatório.`);
    }
    if (typeof detail.content !== "string" || !detail.content.trim()) {
      fail(`${prefix}.details[${dIdx}].content obrigatório.`);
    }
  }
}

function validateGraph(graph, prefix) {
  if (graph === undefined) return;
  if (!graph || typeof graph !== "object") {
    fail(`${prefix}.graph deve ser um objeto.`);
  }
  if (!Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    fail(`${prefix}.graph.nodes deve ser um array com pelo menos 1 nó.`);
  }
  if (!Array.isArray(graph.edges)) {
    fail(`${prefix}.graph.edges deve ser um array.`);
  }

  const nodeIds = new Set();
  for (const [nIdx, node] of graph.nodes.entries()) {
    const nPrefix = `${prefix}.graph.nodes[${nIdx}]`;
    for (const field of ["id", "code", "title", "summary"]) {
      if (typeof node?.[field] !== "string" || !node[field].trim()) {
        fail(`${nPrefix}.${field} deve ser string não vazia.`);
      }
    }
    if (!VALID_STAGES.has(node.stage)) {
      fail(`${nPrefix}.stage inválido: "${node.stage}".`);
    }
    if (nodeIds.has(node.id)) {
      fail(`${nPrefix}.id duplicado: "${node.id}".`);
    }
    nodeIds.add(node.id);
    validateDetails(node.details, nPrefix);
  }

  for (const [eIdx, edge] of graph.edges.entries()) {
    const ePrefix = `${prefix}.graph.edges[${eIdx}]`;
    if (!edge || typeof edge !== "object") {
      fail(`${ePrefix} inválido.`);
    }
    if (!nodeIds.has(edge.from)) {
      fail(`${ePrefix}.from referencia nó inexistente: "${edge.from}".`);
    }
    if (!nodeIds.has(edge.to)) {
      fail(`${ePrefix}.to referencia nó inexistente: "${edge.to}".`);
    }
    if (edge.kind !== undefined && !VALID_EDGE_KINDS.has(edge.kind)) {
      fail(`${ePrefix}.kind inválido: "${edge.kind}".`);
    }
  }
}

function validateFlowData(data) {
  if (!data || typeof data !== "object") {
    fail("JSON raiz deve ser um objeto.");
  }
  if (!data.module || typeof data.module !== "object") {
    fail("Campo obrigatório 'module' ausente.");
  }
  for (const field of ["slug", "name", "summary"]) {
    if (typeof data.module[field] !== "string" || !data.module[field].trim()) {
      fail(`Campo obrigatório 'module.${field}' deve ser string não vazia.`);
    }
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.module.slug)) {
    fail(`'module.slug' inválido: "${data.module.slug}" (use kebab-case).`);
  }
  if (!Array.isArray(data.useCases) || data.useCases.length === 0) {
    fail("Campo 'useCases' deve ser um array com pelo menos 1 caso de uso.");
  }

  const seenIds = new Set();
  for (const [idx, uc] of data.useCases.entries()) {
    const prefix = `useCases[${idx}]`;
    for (const field of ["id", "name", "summary"]) {
      if (typeof uc?.[field] !== "string" || !uc[field].trim()) {
        fail(`${prefix}.${field} deve ser string não vazia.`);
      }
    }
    if (seenIds.has(uc.id)) {
      fail(`ID de caso de uso duplicado: "${uc.id}".`);
    }
    seenIds.add(uc.id);

    if (!uc.stages || typeof uc.stages !== "object") {
      fail(`${prefix}.stages ausente.`);
    }
    for (const stageKey of REQUIRED_STAGES) {
      const stage = uc.stages[stageKey];
      if (!stage || typeof stage !== "object") {
        fail(`${prefix}.stages.${stageKey} ausente.`);
      }
      if (typeof stage.summary !== "string" || !stage.summary.trim()) {
        fail(`${prefix}.stages.${stageKey}.summary deve ser string não vazia.`);
      }
      if (!Array.isArray(stage.steps)) {
        fail(`${prefix}.stages.${stageKey}.steps deve ser um array.`);
      }
      validateDetails(stage.details, `${prefix}.stages.${stageKey}`);
    }

    validateGraph(uc.graph, prefix);
  }
}

function main() {
  const moduleSlug = process.argv[2];
  if (!moduleSlug) {
    fail("Informe o slug do módulo. Exemplo: node docs/flows/build-flow.mjs disciplina");
  }

  const dataPath = path.join(DATA_DIR, `${moduleSlug}.json`);
  if (!fs.existsSync(dataPath)) {
    fail(`Arquivo de dados não encontrado: ${dataPath}`);
  }
  if (!fs.existsSync(TEMPLATE_PATH)) {
    fail(`Template não encontrado: ${TEMPLATE_PATH}`);
  }

  let data;
  try {
    const rawJson = fs.readFileSync(dataPath, "utf8").replace(/^\uFEFF/, "");
    data = JSON.parse(rawJson);
  } catch (err) {
    fail(`JSON inválido em ${dataPath}: ${err.message}`);
  }

  validateFlowData(data);

  const template = fs.readFileSync(TEMPLATE_PATH, "utf8");
  if (!template.includes(PLACEHOLDER)) {
    fail(`Placeholder ${PLACEHOLDER} não encontrado em ${TEMPLATE_PATH}.`);
  }

  // Escapa </script> para evitar quebra do bloco JSON inline no HTML
  const serialized = JSON.stringify(data).replace(/</g, "\\u003c");
  const outputHtml = template.replace(PLACEHOLDER, serialized);
  const outputPath = path.join(__dirname, `${moduleSlug}.html`);

  fs.writeFileSync(outputPath, outputHtml, "utf8");
  console.log(`[build-flow] Gerado: ${outputPath}`);
}

main();
