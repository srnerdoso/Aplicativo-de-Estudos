import { DifficultyLevelType, DifficultyLevelVo } from '../../domain/shared/DifficultyLevel';
import { InvariantViolationException } from '../../domain/shared/DomainException';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import {
  IQuestionRepository,
  QuestionThematicFilter,
} from '../../domain/question/IQuestionRepository';
import {
  DifficultySource,
  Question,
  QuestionOriginKind,
  QuestionStatus,
} from '../../domain/question/Question';
import { Bibliography } from '../../domain/question/Bibliography';
import {
  AssertionReasonRelation,
  AssertionReasoningContent,
  MultipleChoiceContent,
  OpenEndedContent,
  QuestionContent,
  QuestionOption,
  SingleChoiceContent,
  TrueFalseContent,
  TrueFalseItem,
} from '../../domain/question/QuestionContent';
import {
  QuestionSnapshot,
  QuestionType,
  StatementFormat,
} from '../../domain/question/QuestionSnapshot';
import { ThematicClassification } from '../../domain/question/ThematicClassification';

export interface QuestionOptionInput {
  id: string;
  text: string;
  explanation?: string;
  pinned?: boolean;
}

export interface QuestionContentInput {
  kind: QuestionType;
  options?: QuestionOptionInput[];
  shuffleLocked?: boolean;
  correctOptionId?: string;
  correctOptionIds?: string[];
  items?: Array<{ id: string; statement: string; isTrue: boolean; explanation?: string }>;
  trueFalseValue?: boolean;
  assertion?: string;
  reason?: string;
  relationType?: AssertionReasonRelation;
  referenceAnswer?: string;
  expectedKeywords?: string[];
  maxScore?: number;
}

export interface ClassificationInput {
  disciplineId: string;
  subjectId?: string | null;
  subtopicId?: string | null;
  isPrimary?: boolean;
}

export interface BibliographyInput {
  reference: string;
  page?: string;
}

export interface QuestionCreationInput {
  id?: string;
  difficulty: DifficultyLevelType | string;
  difficultySource?: DifficultySource;
  bibliography?: BibliographyInput | null;
  kind: QuestionType;
  statement: string;
  statementFormat?: StatementFormat;
  explanation?: string;
  options?: QuestionOptionInput[];
  shuffleLocked?: boolean;
  correctOptionId?: string;
  correctOptionIds?: string[];
  items?: Array<{ id: string; statement: string; isTrue: boolean; explanation?: string }>;
  trueFalseValue?: boolean;
  assertion?: string;
  reason?: string;
  relationType?: AssertionReasonRelation;
  referenceAnswer?: string;
  expectedKeywords?: string[];
  maxScore?: number;
  classifications?: ClassificationInput[] | Array<{ kind: string; id: string }>;
  originKind?: QuestionOriginKind;
  tags?: string[];
  isDraft?: boolean;
}

export interface QuestionDto {
  id: string;
  version: number;
  kind: QuestionType;
  statement: string;
  statementFormat: StatementFormat;
  difficulty: DifficultyLevelType;
  difficultySource?: DifficultySource;
  bibliography?: BibliographyInput | null;
  status: QuestionStatus;
  publicationStatus: 'draft' | 'published';
  isDraft: boolean;
  originKind: QuestionOriginKind;
  explanation: string;
  options?: ReadonlyArray<QuestionOption>;
  shuffleLocked?: boolean;
  correctOptionId?: string;
  correctOptionIds?: ReadonlyArray<string>;
  trueFalseValue?: boolean;
  referenceAnswer?: string;
  expectedKeywords?: ReadonlyArray<string>;
  classifications: Array<{
    disciplineId: string;
    subjectId: string | null;
    subtopicId: string | null;
    isPrimary: boolean;
  }>;
  lifecycleStatus: string;
  toSnapshot: () => QuestionSnapshot;
  createdAt: string;
  updatedAt: string;
}

export class QuestionApplicationService {
  private readonly hlc = new HybridLogicalClock('device-question');

  constructor(
    private readonly questionRepo: IQuestionRepository,
    private readonly uow: IUnitOfWork
  ) {}

  private createInitialSync(contentHash = 'init-q'): SyncMetadata {
    return SyncMetadata.createInitial(this.hlc.now().toString(), contentHash);
  }

  private advanceSync(current: SyncMetadata, contentHash = 'update-q'): SyncMetadata {
    return current.advance(this.hlc.now().toString(), contentHash);
  }

  /**
   * Helper to build polymorphic QuestionContent from input
   */
  public static buildContentFromInput(input: QuestionContentInput, statementFallback = ''): QuestionContent {
    switch (input.kind) {
      case 'single_choice': {
        const options = (input.options ?? []).map((o) => ({
          id: o.id,
          text: o.text,
          explanation: o.explanation,
          ...(o.pinned ? { pinned: true } : {}),
        }));
        return new SingleChoiceContent(
          options,
          input.correctOptionId ?? '',
          Boolean(input.shuffleLocked)
        );
      }
      case 'multiple_choice': {
        const options = (input.options ?? []).map((o) => ({
          id: o.id,
          text: o.text,
          explanation: o.explanation,
          ...(o.pinned ? { pinned: true } : {}),
        }));
        return new MultipleChoiceContent(
          options,
          input.correctOptionIds ?? [],
          Boolean(input.shuffleLocked)
        );
      }
      case 'true_false': {
        if (input.items && input.items.length > 0) {
          const items: TrueFalseItem[] = input.items.map((i) => ({
            id: i.id,
            statement: i.statement,
            isTrue: i.isTrue,
            explanation: i.explanation,
          }));
          return new TrueFalseContent(items);
        }
        if (typeof input.trueFalseValue === 'boolean') {
          return new TrueFalseContent([
            {
              id: 'tf-item-1',
              statement: statementFallback || 'Assertiva',
              isTrue: input.trueFalseValue,
            },
          ]);
        }
        throw new InvariantViolationException(
          'Q-02',
          'True/False question requires items or trueFalseValue boolean'
        );
      }
      case 'assertion_reasoning': {
        return new AssertionReasoningContent(
          input.assertion ?? '',
          input.reason ?? '',
          input.relationType ?? 'BOTH_TRUE_REASON_EXPLAINS'
        );
      }
      case 'open_ended': {
        return new OpenEndedContent(input.referenceAnswer ?? '', {
          expectedKeywords: input.expectedKeywords ?? [],
          maxScore: input.maxScore ?? 10,
        });
      }
      default:
        throw new InvariantViolationException(
          'Q-02',
          `Unsupported question kind: ${(input as { kind: string }).kind}`
        );
    }
  }

  /**
   * Helper to normalize classifications input (supports both standard and fixture formats)
   */
  public static normalizeClassifications(
    rawClassifications?: ClassificationInput[] | Array<{ kind: string; id: string }>
  ): ThematicClassification[] {
    if (!rawClassifications || rawClassifications.length === 0) {
      return [];
    }

    const first = rawClassifications[0] as Record<string, unknown>;
    // Check if fixture format: [{ kind: 'discipline', id: 'disc-1' }, { kind: 'subject', id: 'subj-1' }]
    if ('kind' in first && typeof first.kind === 'string') {
      const fixtures = rawClassifications as Array<{ kind: string; id: string }>;
      let disciplineId: string | null = null;
      let subjectId: string | null = null;
      let subtopicId: string | null = null;

      for (const item of fixtures) {
        if (item.kind === 'discipline') disciplineId = item.id;
        else if (item.kind === 'subject') subjectId = item.id;
        else if (item.kind === 'subtopic') subtopicId = item.id;
      }

      if (disciplineId) {
        return [
          new ThematicClassification({
            disciplineId,
            subjectId,
            subtopicId,
            isPrimary: true,
          }),
        ];
      }
      return [];
    }

    // Standard ClassificationInput format
    const inputs = rawClassifications as ClassificationInput[];
    return inputs.map(
      (c, idx) =>
        new ThematicClassification({
          disciplineId: c.disciplineId,
          subjectId: c.subjectId ?? null,
          subtopicId: c.subtopicId ?? null,
          isPrimary: c.isPrimary !== undefined ? Boolean(c.isPrimary) : idx === 0,
        })
    );
  }

  /**
   * UC-04: Create Question Draft
   */
  public async createQuestionDraft(input: {
    id?: string;
    statement: string;
    statementFormat?: StatementFormat;
    content: QuestionContentInput;
    difficulty: DifficultyLevelType | string;
    classifications?: ClassificationInput[];
    originKind?: QuestionOriginKind;
    explanation?: string;
    tags?: string[];
  }): Promise<QuestionDto> {
    return this.uow.execute(async (txId) => {
      const content = QuestionApplicationService.buildContentFromInput(input.content, input.statement);
      const classifications = QuestionApplicationService.normalizeClassifications(input.classifications);

      const id = input.id?.trim() || `q-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const difficultyVo = DifficultyLevelVo.from(input.difficulty);
      const syncMetadata = this.createInitialSync();

      const question = Question.createDraft({
        id,
        statement: input.statement,
        statementFormat: input.statementFormat,
        content,
        difficulty: difficultyVo,
        classifications,
        originKind: input.originKind,
        explanation: input.explanation,
        tags: input.tags,
        syncMetadata,
      });

      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);

      return this.mapQuestionToDto(question);
    });
  }

  /**
   * Flexible question creation (supports both draft and published, with fixture compatibility)
   */
  public async createQuestion(input: QuestionCreationInput): Promise<QuestionDto> {
    return this.uow.execute(async (txId) => {
      const contentInput: QuestionContentInput = {
        kind: input.kind,
        options: input.options,
        shuffleLocked: input.shuffleLocked,
        correctOptionId: input.correctOptionId,
        correctOptionIds: input.correctOptionIds,
        items: input.items,
        trueFalseValue: input.trueFalseValue,
        assertion: input.assertion,
        reason: input.reason,
        relationType: input.relationType,
        referenceAnswer: input.referenceAnswer,
        expectedKeywords: input.expectedKeywords,
        maxScore: input.maxScore,
      };

      const content = QuestionApplicationService.buildContentFromInput(contentInput, input.statement);
      const classifications = QuestionApplicationService.normalizeClassifications(input.classifications);
      const id = input.id?.trim() || `q-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const difficultyVo = DifficultyLevelVo.from(input.difficulty);
      const syncMetadata = this.createInitialSync();
      const isDraft = Boolean(input.isDraft);

      const bibliography =
        input.bibliography && input.bibliography.reference.trim().length > 0
          ? new Bibliography(input.bibliography)
          : null;

      let question: Question;
      if (isDraft) {
        question = Question.createDraft({
          id,
          statement: input.statement,
          statementFormat: input.statementFormat,
          content,
          difficulty: difficultyVo,
          difficultySource: input.difficultySource,
          bibliography,
          classifications,
          originKind: input.originKind,
          explanation: input.explanation,
          tags: input.tags,
          syncMetadata,
        });
      } else {
        question = Question.createPublished({
          id,
          statement: input.statement,
          statementFormat: input.statementFormat,
          content,
          difficulty: difficultyVo,
          difficultySource: input.difficultySource,
          bibliography,
          classifications,
          originKind: input.originKind,
          explanation: input.explanation,
          tags: input.tags,
          syncMetadata,
        });
      }

      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);

      return this.mapQuestionToDto(question);
    });
  }

  /**
   * UC-05: Update Question Content & Bump Version
   */
  public async updateQuestionContent(input: {
    questionId: string;
    content?: QuestionContentInput;
    statement?: string;
    explanation?: string;
  }): Promise<QuestionDto> {
    return this.uow.execute(async (txId) => {
      const question = await this.questionRepo.findById(input.questionId);
      if (!question) {
        throw new Error(`Question not found: ${input.questionId}`);
      }

      const nextSync = this.advanceSync(question.syncMetadata);

      if (input.statement) {
        question.updateStatement(input.statement, nextSync);
      }

      if (input.content) {
        const newContent = QuestionApplicationService.buildContentFromInput(
          input.content,
          input.statement ?? question.statement
        );
        question.updateContent(newContent, nextSync);
      }

      if (input.explanation !== undefined) {
        question.updateExplanation(input.explanation, nextSync);
      }

      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);

      return this.mapQuestionToDto(question);
    });
  }

  /**
   * Convenient updateQuestion method matching Partial<QuestionCreationInput>
   */
  public async updateQuestion(
    id: string,
    updates: Partial<QuestionCreationInput>
  ): Promise<QuestionDto> {
    return this.uow.execute(async (txId) => {
      const question = await this.questionRepo.findById(id);
      if (!question) {
        throw new Error(`Question not found: ${id}`);
      }

      const nextSync = this.advanceSync(question.syncMetadata);

      if (updates.statement !== undefined) {
        question.updateStatement(updates.statement, nextSync);
      }

      const hasContentUpdate =
        updates.kind !== undefined ||
        updates.options !== undefined ||
        updates.shuffleLocked !== undefined ||
        updates.correctOptionId !== undefined ||
        updates.correctOptionIds !== undefined ||
        updates.items !== undefined ||
        updates.trueFalseValue !== undefined ||
        updates.assertion !== undefined ||
        updates.reason !== undefined ||
        updates.relationType !== undefined ||
        updates.referenceAnswer !== undefined ||
        updates.expectedKeywords !== undefined ||
        updates.maxScore !== undefined;

      if (hasContentUpdate) {
        const existingShuffleLocked =
          question.content instanceof SingleChoiceContent ||
          question.content instanceof MultipleChoiceContent
            ? question.content.shuffleLocked
            : undefined;
        const existingOpenEnded =
          question.content instanceof OpenEndedContent ? question.content : undefined;
        const existingAssertion =
          question.content instanceof AssertionReasoningContent ? question.content : undefined;

        const contentInput: QuestionContentInput = {
          kind: updates.kind ?? question.content.questionType,
          options: updates.options ?? (question.options ? [...question.options] : undefined),
          shuffleLocked: updates.shuffleLocked ?? existingShuffleLocked,
          correctOptionId: updates.correctOptionId ?? question.correctOptionId,
          correctOptionIds:
            updates.correctOptionIds ??
            (question.correctOptionIds ? [...question.correctOptionIds] : undefined),
          items: updates.items,
          trueFalseValue: updates.trueFalseValue ?? question.trueFalseValue,
          assertion: updates.assertion ?? existingAssertion?.assertion,
          reason: updates.reason ?? existingAssertion?.reason,
          relationType: updates.relationType ?? existingAssertion?.relationType,
          referenceAnswer: updates.referenceAnswer ?? existingOpenEnded?.referenceAnswer,
          expectedKeywords:
            updates.expectedKeywords ??
            (existingOpenEnded ? [...existingOpenEnded.gradingRubric.expectedKeywords] : undefined),
          maxScore: updates.maxScore ?? existingOpenEnded?.gradingRubric.maxScore,
        };
        const newContent = QuestionApplicationService.buildContentFromInput(
          contentInput,
          updates.statement ?? question.statement
        );
        question.updateContent(newContent, nextSync);
      }

      if (updates.difficulty !== undefined) {
        question.updateDifficulty(updates.difficulty, nextSync, updates.difficultySource);
      }

      if (updates.bibliography !== undefined) {
        const bib =
          updates.bibliography && updates.bibliography.reference.trim().length > 0
            ? new Bibliography(updates.bibliography)
            : null;
        question.updateBibliography(bib, nextSync);
      }

      if (updates.explanation !== undefined) {
        question.updateExplanation(updates.explanation, nextSync);
      }

      if (updates.classifications !== undefined) {
        const classifications = QuestionApplicationService.normalizeClassifications(
          updates.classifications
        );
        question.reclassify(classifications, nextSync);
      }

      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);

      return this.mapQuestionToDto(question);
    });
  }

  /**
   * UC-06 / UC-07: Publish / Approve Question Draft (DRAFT -> ACTIVE)
   */
  public async publishQuestion(input: {
    questionId: string;
    classifications?: ClassificationInput[];
  }): Promise<QuestionDto> {
    return this.uow.execute(async (txId) => {
      const question = await this.questionRepo.findById(input.questionId);
      if (!question) {
        throw new Error(`Question not found: ${input.questionId}`);
      }

      const nextSync = this.advanceSync(question.syncMetadata);

      if (input.classifications !== undefined) {
        const classifications = QuestionApplicationService.normalizeClassifications(
          input.classifications
        );
        question.publish(classifications, nextSync);
      } else {
        question.approve(nextSync);
      }

      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);

      return this.mapQuestionToDto(question);
    });
  }

  /**
   * UC-07 (D-03, Q-04): Reject Question Draft (moves DRAFT to trash)
   */
  public async rejectQuestion(questionId: string, trashBatchId?: string): Promise<void> {
    return this.uow.execute(async (txId) => {
      const question = await this.questionRepo.findById(questionId);
      if (!question) {
        throw new Error(`Question not found: ${questionId}`);
      }

      const nowIso = new Date().toISOString();
      const batch = trashBatchId?.trim() || `reject-q-${Date.now()}`;
      const nextSync = this.advanceSync(question.syncMetadata, `reject:${question.id}`);

      question.reject(batch, nextSync, nowIso);
      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);
    });
  }

  /**
   * UC-07: Deprecate Question (ACTIVE -> OUTDATED / CANCELLED)
   */
  public async deprecateQuestion(input: {
    questionId: string;
    reason: 'outdated' | 'cancelled';
    explanation?: string;
  }): Promise<QuestionDto> {
    return this.uow.execute(async (txId) => {
      const question = await this.questionRepo.findById(input.questionId);
      if (!question) {
        throw new Error(`Question not found: ${input.questionId}`);
      }

      const nextSync = this.advanceSync(question.syncMetadata);
      if (input.reason === 'outdated') {
        question.markOutdated(input.explanation ?? 'Outdated', nextSync);
      } else {
        question.cancel(input.explanation ?? 'Cancelled', nextSync);
      }

      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);

      return this.mapQuestionToDto(question);
    });
  }

  /**
   * UC-08: Query Questions by Thematic Filter
   */
  public async queryQuestions(filter?: QuestionThematicFilter): Promise<{
    items: QuestionDto[];
    totalCount: number;
  }> {
    const items = await this.questionRepo.findByFilter(filter);
    const totalCount = await this.questionRepo.countByFilter(filter);

    return {
      items: items.map((q) => this.mapQuestionToDto(q)),
      totalCount,
    };
  }

  /**
   * UC-09: Reclassify Question Thematic Classifications
   */
  public async reclassifyQuestion(input: {
    questionId: string;
    classifications: ClassificationInput[];
  }): Promise<QuestionDto> {
    return this.uow.execute(async (txId) => {
      const question = await this.questionRepo.findById(input.questionId);
      if (!question) {
        throw new Error(`Question not found: ${input.questionId}`);
      }

      const classifications = QuestionApplicationService.normalizeClassifications(input.classifications);
      const nextSync = this.advanceSync(question.syncMetadata);

      question.reclassify(classifications, nextSync);

      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);

      return this.mapQuestionToDto(question);
    });
  }

  /**
   * Convenience use case: Move Question to another Discipline (delegates to UC-09)
   */
  public async moveQuestionToDiscipline(input: {
    questionId: string;
    disciplineId: string;
  }): Promise<QuestionDto> {
    const trimmedDisciplineId = input.disciplineId ? input.disciplineId.trim() : '';
    if (trimmedDisciplineId.length === 0) {
      throw new InvariantViolationException(
        'Q-03',
        'Target disciplineId cannot be empty when moving a question.'
      );
    }

    return this.reclassifyQuestion({
      questionId: input.questionId,
      classifications: [
        {
          disciplineId: trimmedDisciplineId,
          subjectId: null,
          subtopicId: null,
          isPrimary: true,
        },
      ],
    });
  }

  /**
   * UC-47 / BC-06: Soft-delete question to Trash
   */
  public async trashQuestion(questionId: string, trashBatchId?: string): Promise<void> {
    return this.uow.execute(async (txId) => {
      const question = await this.questionRepo.findById(questionId);
      if (!question) {
        throw new Error(`Question not found: ${questionId}`);
      }

      const nowIso = new Date().toISOString();
      const batch = trashBatchId?.trim() || `trash-q-${Date.now()}`;
      const nextSync = this.advanceSync(question.syncMetadata, `trash:${question.id}`);

      question.moveToTrash(nowIso, batch, nextSync);
      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);
    });
  }

  /**
   * UC-47 / BC-06: Restore trashed question
   */
  public async restoreQuestion(questionId: string): Promise<QuestionDto> {
    return this.uow.execute(async (txId) => {
      const question = await this.questionRepo.findById(questionId);
      if (!question) {
        throw new Error(`Question not found: ${questionId}`);
      }

      const nextSync = this.advanceSync(question.syncMetadata, `restore:${question.id}`);
      question.restoreFromTrash(nextSync);
      await this.questionRepo.save(question, txId);
      this.uow.collectEventsFrom(question);

      return this.mapQuestionToDto(question);
    });
  }

  /**
   * UC-10: Get Question Snapshot by ID & Version (Guardrail 4)
   */
  public async getQuestionSnapshot(input: {
    questionId: string;
    version?: number;
  }): Promise<QuestionSnapshot> {
    const snapshot = await this.questionRepo.findSnapshotByIdAndVersion(
      input.questionId,
      input.version
    );
    if (!snapshot) {
      throw new Error(
        `Question snapshot not found for ID "${input.questionId}"${
          input.version !== undefined ? ` version ${input.version}` : ''
        }`
      );
    }
    return snapshot;
  }

  private mapQuestionToDto(q: Question): QuestionDto {
    return {
      id: q.id,
      version: q.version,
      kind: q.kind,
      statement: q.statement,
      statementFormat: q.statementFormat,
      difficulty: q.difficultyLevel,
      difficultySource: q.difficultySource,
      bibliography: q.bibliography ? q.bibliography.toJSON() : null,
      status: q.status,
      publicationStatus: q.publicationStatus,
      isDraft: q.isDraft,
      originKind: q.originKind,
      explanation: q.explanation,
      options: q.options,
      shuffleLocked:
        q.content instanceof SingleChoiceContent || q.content instanceof MultipleChoiceContent
          ? q.content.shuffleLocked
          : undefined,
      correctOptionId: q.correctOptionId,
      correctOptionIds: q.correctOptionIds,
      trueFalseValue: q.trueFalseValue,
      referenceAnswer:
        q.content instanceof OpenEndedContent ? q.content.referenceAnswer : undefined,
      expectedKeywords:
        q.content instanceof OpenEndedContent
          ? q.content.gradingRubric.expectedKeywords
          : undefined,
      classifications: q.classifications.map((c) => ({
        disciplineId: c.disciplineId,
        subjectId: c.subjectId,
        subtopicId: c.subtopicId,
        isPrimary: c.isPrimary,
      })),
      lifecycleStatus: q.lifecycle.status,
      toSnapshot: () => q.toSnapshot(),
      createdAt: q.createdAt,
      updatedAt: q.syncMetadata.updatedAt,
    };
  }
}
