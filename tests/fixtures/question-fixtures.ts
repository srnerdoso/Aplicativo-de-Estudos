/**
 * StudyApp E2E Test Infrastructure - Question Fixtures
 */

import type { QuestionCreationInput } from '../harness/types.ts';

export const QUESTION_FIXTURES: Record<string, QuestionCreationInput> = {
  singleChoiceLicitacao1: {
    id: 'q-lic-01',
    difficulty: 'medium',
    kind: 'single_choice',
    statement:
      'Nos termos da Lei nº 14.133/2021, a modalidade de licitação diálogo competitivo é cabível para:',
    explanation:
      'O diálogo competitivo é restrito a contratações que envolvam inovação tecnológica ou técnica, impossibilidade de o órgão definir as especificações técnicas com precisão.',
    options: [
      { id: 'opt-a', text: 'Alienação de bens móveis inservíveis à Administração Pública.' },
      { id: 'opt-b', text: 'Contratação de obras de engenharia padronizadas de baixa complexidade.' },
      { id: 'opt-c', text: 'Inovação tecnológica ou técnica com impossibilidade de especificação prévia completa pelo órgão.' },
      { id: 'opt-d', text: 'Aquisição de bens e serviços comuns com ampla disputa de preços em pregão.' },
    ],
    correctOptionId: 'opt-c',
    classifications: [
      { kind: 'discipline', id: 'disc-dir-adm' },
      { kind: 'subject', id: 'subj-licitacoes-14133' },
    ],
  },
  singleChoiceLicitacao2: {
    id: 'q-lic-02',
    difficulty: 'easy',
    kind: 'single_choice',
    statement: 'Qual é o critério de julgamento obrigatório para a modalidade Pregão na Lei nº 14.133/2021?',
    explanation: 'O pregão adota sempre os critérios de menor preço ou maior desconto.',
    options: [
      { id: 'opt-a', text: 'Melhor técnica e preço.' },
      { id: 'opt-b', text: 'Menor preço ou maior desconto.' },
      { id: 'opt-c', text: 'Conteúdo artístico.' },
      { id: 'opt-d', text: 'Maior retorno econômico exclusivamente.' },
    ],
    correctOptionId: 'opt-b',
    classifications: [
      { kind: 'discipline', id: 'disc-dir-adm' },
      { kind: 'subject', id: 'subj-licitacoes-14133' },
    ],
  },
  trueFalseCardioIC: {
    id: 'q-cardio-01',
    difficulty: 'hard',
    kind: 'true_false',
    statement:
      'Em pacientes com Insuficiência Cardíaca com Fração de Ejeção Reduzida (ICFER), os inibidores de SGLT2 (como dapagliflozina e empagliflozina) reduzem mortalidade cardiovascular e hospitalizações, independentemente da presença de diabetes mellitus.',
    explanation:
      'Ensaios clínicos DAPA-HF e EMPEROR-Reduced demonstraram benefício consistente dos iSGLT2 em pacientes com ICFER, inclusive não-diabéticos.',
    trueFalseValue: true,
    classifications: [
      { kind: 'discipline', id: 'disc-med-cardio' },
      { kind: 'subject', id: 'subj-ic-cardio' },
    ],
  },
  multipleChoiceArritmias: {
    id: 'q-cardio-02',
    difficulty: 'hard',
    kind: 'multiple_choice',
    statement:
      'Assinale os fármacos recomendados para controle de frequência ventricular na Fibrilação Atrial com fração de ejeção preservada:',
    explanation:
      'Betabloqueadores e bloqueadores dos canais de cálcio não-di-hidropiridínicos (diltiazem e verapamil) são escolhas de primeira linha.',
    options: [
      { id: 'opt-bb', text: 'Betabloqueadores cardioseletivos (ex: Metoprolol, Bisoprolol)' },
      { id: 'opt-bcc', text: 'Bloqueadores dos canais de cálcio não-di-hidropiridínicos (Diltiazem/Verapamil)' },
      { id: 'opt-flec', text: 'Flecainida em monoterapia para controle de frequência crônico' },
      { id: 'opt-adeno', text: 'Adenosina intravenosa em infusão contínua domiciliar' },
    ],
    correctOptionIds: ['opt-bb', 'opt-bcc'],
    classifications: [
      { kind: 'discipline', id: 'disc-med-cardio' },
      { kind: 'subject', id: 'subj-arritmias-cardio' },
    ],
  },
  singleChoiceSoftwareDDD: {
    id: 'q-soft-01',
    difficulty: 'medium',
    kind: 'single_choice',
    statement:
      'No Domain-Driven Design (DDD), qual é a principal distinção entre uma Entidade e um Value Object?',
    explanation:
      'Entidades possuem identidade conceitual persistente através do tempo, enquanto Value Objects são imutáveis e definidos exclusivamente por seus atributos.',
    options: [
      { id: 'opt-a', text: 'Entidades são salvas no banco e Value Objects nunca são persistidos.' },
      { id: 'opt-b', text: 'Entidades possuem identidade única e ciclo de vida; Value Objects são imutáveis e comparados por igualdade estrutural.' },
      { id: 'opt-c', text: 'Value Objects contêm regras de negócio e Entidades contêm apenas getters e setters.' },
      { id: 'opt-d', text: 'Entidades pertencem à camada de infraestrutura e Value Objects pertencem à camada de UI.' },
    ],
    correctOptionId: 'opt-b',
    classifications: [
      { kind: 'discipline', id: 'disc-eng-soft' },
    ],
  },
};
