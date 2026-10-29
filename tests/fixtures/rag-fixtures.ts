/**
 * StudyApp E2E Test Infrastructure - Study Material and RAG Fixtures
 */

import type { StudyMaterialInput } from '../harness/types.ts';
import crypto from 'node:crypto';

const licitacoesText = `
# Modalidades de Licitação na Lei 14.133
A nova lei de licitações estabeleceu cinco modalidades oficiais: pregão, concorrência, concurso, leilão e diálogo competitivo.
Extinguiu-se o convite e a tomada de preços.

## Diálogo Competitivo
O diálogo competitivo é cabível para contratações complexas e inovadoras onde a Administração não consegue definir previamente as soluções técnicas ou financeiras mais adequadas.
Nesta modalidade, o edital define as necessidades e realiza diálogos sucessivos com os concorrentes pré-selecionados.

## Critérios de Julgamento
Os critérios incluem menor preço, maior desconto, melhor técnica ou conteúdo artístico, técnica e preço, maior lance e maior retorno econômico.
`;

const shaLicitacoes = crypto.createHash('sha256').update(licitacoesText).digest('hex');

const icText = `
# Diretrizes Clínicas da Insuficiência Cardíaca
A Insuficiência Cardíaca com Fração de Ejeção Reduzida (ICFER) exige terapia quadrupla baseada em evidências.

## Pilares Farmacológicos
Os quatro pilares fundamentais são:
1. Inibidores do Receptor de Angiotensina e Neprilisina (sacubitril/valsartana) ou IECA/BRA;
2. Betabloqueadores comprovados (carvedilol, succinato de metoprolol, bisoprolol);
3. Antagonistas dos receptores de mineralocorticoides (espironolactona);
4. Inibidores do cotransportador sódio-glicose 2 (dapagliflozina ou empagliflozina).
`;

const shaIC = crypto.createHash('sha256').update(icText).digest('hex');

export const RAG_FIXTURES: Record<string, StudyMaterialInput> = {
  materialLicitacoes: {
    id: 'mat-lic-14133',
    title: 'Manual Completo da Lei 14.133/2021',
    format: 'md',
    rawText: licitacoesText.trim(),
    fileSizeBytes: Buffer.byteLength(licitacoesText, 'utf8'),
    contentSha256: shaLicitacoes,
    associatedNodeIds: ['disc-dir-adm', 'subj-licitacoes-14133'],
  },
  materialIC: {
    id: 'mat-cardio-ic',
    title: 'Guia de Condutas em Insuficiência Cardíaca Crônica',
    format: 'md',
    rawText: icText.trim(),
    fileSizeBytes: Buffer.byteLength(icText, 'utf8'),
    contentSha256: shaIC,
    associatedNodeIds: ['disc-med-cardio', 'subj-ic-cardio'],
  },
};
