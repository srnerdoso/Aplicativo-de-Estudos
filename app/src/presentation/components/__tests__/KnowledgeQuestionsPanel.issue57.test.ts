import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DisciplineDto,
  SubjectDto,
  SubtopicDto,
} from '../../../application/knowledge/KnowledgeApplicationService';
import { QuestionDto } from '../../../application/question/QuestionApplicationService';
import { createCoreStudyStore } from '../../stores/createCoreStudyStore';
import { KnowledgeQuestionsPanel } from '../KnowledgeQuestionsPanel';

describe('Issue #57 — KnowledgeQuestionsPanel & CoreStudyStore BC-01 extensions', () => {
  const discipline: DisciplineDto = {
    id: 'disc-1',
    name: 'Direito Constitucional',
    code: 'DIR-CONST',
    orderIndex: 0,
    description: 'Princípios fundamentais',
    prerequisiteIds: [],
    lifecycleStatus: 'ACTIVE',
    createdAt: '2026-11-25T10:00:00.000Z',
    updatedAt: '2026-11-25T10:00:00.000Z',
  };

  const subject: SubjectDto = {
    id: 'subj-1',
    disciplineId: 'disc-1',
    name: 'Direitos Fundamentais',
    code: 'DF-01',
    orderIndex: 0,
    description: '',
    prerequisiteIds: [],
    lifecycleStatus: 'ACTIVE',
    createdAt: '2026-11-25T10:00:00.000Z',
    updatedAt: '2026-11-25T10:00:00.000Z',
  };

  const subtopic: SubtopicDto = {
    id: 'sub-1',
    subjectId: 'subj-1',
    parentSubtopicId: null,
    name: 'Remédios Constitucionais',
    code: 'RC-01',
    orderIndex: 0,
    description: '',
    prerequisiteIds: [],
    depth: 1,
    lifecycleStatus: 'ACTIVE',
    createdAt: '2026-11-25T10:00:00.000Z',
    updatedAt: '2026-11-25T10:00:00.000Z',
  };

  const draftQuestion: QuestionDto = {
    id: 'q-draft-1',
    version: 1,
    kind: 'true_false',
    statement: 'Rascunho sobre Habeas Corpus.',
    statementFormat: 'PLAIN_TEXT',
    difficulty: 'MEDIUM',
    difficultySource: 'ai',
    bibliography: { reference: 'CF/88 Art. 5º LXVIII', page: 'p. 12' },
    status: 'DRAFT',
    publicationStatus: 'draft',
    isDraft: true,
    originKind: 'ai_staged',
    explanation: '',
    trueFalseValue: true,
    classifications: [],
    lifecycleStatus: 'ACTIVE',
    toSnapshot: (() => ({})) as unknown as QuestionDto['toSnapshot'],
    createdAt: '2026-11-25T10:00:00.000Z',
    updatedAt: '2026-11-25T10:00:00.000Z',
  };

  it('renders Subject/Subtopic CRUD, Bibliography fields/display, and Draft approve/reject buttons', () => {
    const html = renderToStaticMarkup(
      React.createElement(KnowledgeQuestionsPanel, {
        disciplines: [discipline],
        subjects: [subject],
        subtopics: [subtopic],
        questions: [draftQuestion],
        selectedDisciplineId: null,
        initialExpandedDisciplineIds: ['disc-1'],
        onSelectDiscipline: vi.fn(),
        onCreateDiscipline: vi.fn(async () => {}),
        onCreateSubject: vi.fn(async () => subject),
        onUpdateSubject: vi.fn(async () => subject),
        onCreateSubtopic: vi.fn(async () => subtopic),
        onUpdateSubtopic: vi.fn(async () => subtopic),
        onCreateQuestion: vi.fn(async () => draftQuestion),
        onApproveQuestion: vi.fn(async () => ({ ...draftQuestion, isDraft: false, status: 'ACTIVE' as const })),
        onRejectQuestion: vi.fn(async () => {}),
        onMoveQuestionToDiscipline: vi.fn(async () => draftQuestion),
      })
    );

    expect(html).toContain('Direitos Fundamentais');
    expect(html).toContain('Remédios Constitucionais');
    expect(html).toContain('Adicionar Assunto');
    expect(html).toContain('Adicionar Subassunto');
    expect(html).toContain('Referência bibliográfica');
    expect(html).toContain('CF/88 Art. 5º LXVIII (p. 12)');
    expect(html).toContain('Aprovar Rascunho');
    expect(html).toContain('Rejeitar Rascunho');
  });

  it('exposes Subject/Subtopic CRUD and Draft approve/reject actions on CoreStudyStore', async () => {
    const knowledgeApp = {
      listDisciplines: vi.fn(async () => [discipline]),
      getKnowledgeTreeDag: vi.fn(async () => ({
        disciplines: [discipline],
        subjects: [subject],
        subtopics: [subtopic],
        topologicalOrder: [],
      })),
      createDiscipline: vi.fn(async () => discipline),
      updateDiscipline: vi.fn(async () => discipline),
      createSubject: vi.fn(async () => subject),
      updateSubject: vi.fn(async (input: { id: string; name?: string }) => ({
        ...subject,
        name: input.name ?? subject.name,
      })),
      createSubtopic: vi.fn(async () => subtopic),
      updateSubtopic: vi.fn(async (input: { id: string; name?: string }) => ({
        ...subtopic,
        name: input.name ?? subtopic.name,
      })),
    };

    const approvedQuestion: QuestionDto = {
      ...draftQuestion,
      status: 'ACTIVE',
      publicationStatus: 'published',
      isDraft: false,
    };

    const questionApp = {
      listQuestions: vi.fn(async () => [draftQuestion]),
      createQuestion: vi.fn(async () => draftQuestion),
      updateQuestion: vi.fn(async () => draftQuestion),
      publishQuestion: vi.fn(async () => approvedQuestion),
      rejectQuestion: vi.fn(async () => {}),
      trashQuestion: vi.fn(async () => {}),
      moveQuestionToDiscipline: vi.fn(async () => draftQuestion),
    };

    const store = createCoreStudyStore({
      knowledgeApp: knowledgeApp as any,
      questionApp: questionApp as any,
      simulationApp: {} as any,
      analyticsApp: { listWeakPoints: vi.fn(async () => []) } as any,
    });

    await store.getState().loadKnowledgeTree();
    expect(store.getState().subjects).toHaveLength(1);
    expect(store.getState().subtopics).toHaveLength(1);

    const updatedSubj = await store.getState().updateSubject({
      id: 'subj-1',
      name: 'Direitos e Garantias',
    });
    expect(updatedSubj.name).toBe('Direitos e Garantias');
    expect(store.getState().subjects[0].name).toBe('Direitos e Garantias');

    const updatedSt = await store.getState().updateSubtopic({
      id: 'sub-1',
      name: 'Habeas Corpus e Mandado',
    });
    expect(updatedSt.name).toBe('Habeas Corpus e Mandado');

    await store.getState().loadQuestions();
    const approved = await store.getState().approveQuestion('q-draft-1');
    expect(approved.isDraft).toBe(false);
    expect(store.getState().questions[0].isDraft).toBe(false);

    await store.getState().rejectQuestion('q-draft-1');
    expect(store.getState().questions).toHaveLength(0);
  });
});
