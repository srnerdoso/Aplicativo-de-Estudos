import { AggregateRoot } from '../shared/AggregateRoot';
import { DifficultyLevelType, DifficultyLevelVo } from '../shared/DifficultyLevel';
import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';
import {
  AssertionReasoningContent,
  MultipleChoiceContent,
  OpenEndedContent,
  QuestionContent,
  QuestionOption,
  SingleChoiceContent,
  TrueFalseContent,
} from './QuestionContent';
import {
  QuestionSnapshot,
  QuestionStatus,
  QuestionType,
  StatementFormat,
} from './QuestionSnapshot';
import { orderOptionsByIds, shuffleOptions } from './OptionShuffler';
import { Bibliography } from './Bibliography';
import { ThematicClassification } from './ThematicClassification';
import {
  QuestionActivatedEvent,
  QuestionContentEditedEvent,
  QuestionCreatedEvent,
  QuestionRejectedEvent,
  QuestionRestoredEvent,
  QuestionStatusChangedEvent,
  QuestionTrashedEvent,
} from './events/QuestionEvents';

export type { QuestionStatus };
export type QuestionOriginKind = 'manual' | 'imported' | 'ai_staged';
export type DifficultySource = 'user' | 'ai';

export interface QuestionProps {
  id: string;
  version: number;
  statement: string;
  statementFormat: StatementFormat;
  content: QuestionContent;
  difficulty: DifficultyLevelVo;
  difficultySource?: DifficultySource;
  bibliography?: Bibliography | null;
  classifications: ReadonlyArray<ThematicClassification>;
  status: QuestionStatus;
  originKind: QuestionOriginKind;
  explanation: string;
  tags: ReadonlyArray<string>;
  lifecycle: LifecycleState;
  syncMetadata: SyncMetadata;
  createdAt: string;
}

export class Question extends AggregateRoot<string> {
  private _version: number;
  private _statement: string;
  private _statementFormat: StatementFormat;
  private _content: QuestionContent;
  private _difficulty: DifficultyLevelVo;
  private _difficultySource: DifficultySource;
  private _bibliography: Bibliography | null;
  private _classifications: ThematicClassification[];
  private _status: QuestionStatus;
  private readonly _originKind: QuestionOriginKind;
  private _explanation: string;
  private _tags: string[];
  private _lifecycle: LifecycleState;
  private _syncMetadata: SyncMetadata;
  private readonly _createdAt: string;

  private constructor(props: QuestionProps) {
    super(props.id);
    this._version = props.version;
    this._statement = props.statement;
    this._statementFormat = props.statementFormat;
    this._content = props.content;
    this._difficulty = props.difficulty;
    this._difficultySource =
      props.difficultySource ?? (props.originKind === 'ai_staged' ? 'ai' : 'user');
    this._bibliography = props.bibliography ?? null;
    this._classifications = [...props.classifications];
    this._status = props.status;
    this._originKind = props.originKind;
    this._explanation = props.explanation;
    this._tags = [...props.tags];
    this._lifecycle = props.lifecycle;
    this._syncMetadata = props.syncMetadata;
    this._createdAt = props.createdAt;
  }

  public static assertValidStatement(statement: string): string {
    const trimmed = statement ? statement.trim() : '';
    if (!trimmed || trimmed.length === 0) {
      throw new InvariantViolationException('Q-01', 'Question statement cannot be empty.');
    }
    return trimmed;
  }

  public static createDraft(params: {
    id: string;
    statement: string;
    statementFormat?: StatementFormat;
    content: QuestionContent;
    difficulty: DifficultyLevelType | DifficultyLevelVo | string;
    difficultySource?: DifficultySource;
    bibliography?: Bibliography | null;
    classifications?: ReadonlyArray<ThematicClassification>;
    originKind?: QuestionOriginKind;
    explanation?: string;
    tags?: string[];
    syncMetadata: SyncMetadata;
    createdAt?: string;
  }): Question {
    const validStatement = Question.assertValidStatement(params.statement);
    const difficultyVo =
      params.difficulty instanceof DifficultyLevelVo
        ? params.difficulty
        : DifficultyLevelVo.from(params.difficulty);

    const nowIso = params.createdAt ?? new Date().toISOString();
    const originKind = params.originKind ?? 'manual';

    const question = new Question({
      id: params.id.trim(),
      version: 1,
      statement: validStatement,
      statementFormat: params.statementFormat ?? 'PLAIN_TEXT',
      content: params.content,
      difficulty: difficultyVo,
      difficultySource: params.difficultySource ?? (originKind === 'ai_staged' ? 'ai' : 'user'),
      bibliography: params.bibliography ?? null,
      classifications: params.classifications ? [...params.classifications] : [],
      status: 'DRAFT',
      originKind,
      explanation: params.explanation?.trim() ?? '',
      tags: params.tags ?? [],
      lifecycle: LifecycleState.active(),
      syncMetadata: params.syncMetadata,
      createdAt: nowIso,
    });

    const event: QuestionCreatedEvent = {
      eventId: `evt-q-created-${question.id}-${Date.now()}`,
      eventName: 'QuestionCreated',
      aggregateId: question.id,
      occurredAt: nowIso,
      questionType: params.content.questionType,
      difficulty: difficultyVo.level,
      status: 'DRAFT',
      isDraft: true,
    };
    question.addDomainEvent(event);

    return question;
  }

  public static createPublished(params: {
    id: string;
    statement: string;
    statementFormat?: StatementFormat;
    content: QuestionContent;
    difficulty: DifficultyLevelType | DifficultyLevelVo | string;
    difficultySource?: DifficultySource;
    bibliography?: Bibliography | null;
    classifications?: ReadonlyArray<ThematicClassification>;
    originKind?: QuestionOriginKind;
    explanation?: string;
    tags?: string[];
    syncMetadata: SyncMetadata;
    createdAt?: string;
  }): Question {
    const validStatement = Question.assertValidStatement(params.statement);
    const classifications = params.classifications ? [...params.classifications] : [];

    // RF-05 / UC-04: Classification is optional, but if provided it must have at least 1 primary classification (Q-03)
    if (classifications.length > 0 && !classifications.some((c) => c.isPrimary)) {
      throw new InvariantViolationException(
        'Q-03',
        'Active question with classifications must have at least 1 primary thematic classification'
      );
    }

    const difficultyVo =
      params.difficulty instanceof DifficultyLevelVo
        ? params.difficulty
        : DifficultyLevelVo.from(params.difficulty);

    const nowIso = params.createdAt ?? new Date().toISOString();
    const originKind = params.originKind ?? 'manual';

    const question = new Question({
      id: params.id.trim(),
      version: 1,
      statement: validStatement,
      statementFormat: params.statementFormat ?? 'PLAIN_TEXT',
      content: params.content,
      difficulty: difficultyVo,
      difficultySource: params.difficultySource ?? (originKind === 'ai_staged' ? 'ai' : 'user'),
      bibliography: params.bibliography ?? null,
      classifications,
      status: 'ACTIVE',
      originKind,
      explanation: params.explanation?.trim() ?? '',
      tags: params.tags ?? [],
      lifecycle: LifecycleState.active(),
      syncMetadata: params.syncMetadata,
      createdAt: nowIso,
    });

    const event: QuestionCreatedEvent = {
      eventId: `evt-q-created-${question.id}-${Date.now()}`,
      eventName: 'QuestionCreated',
      aggregateId: question.id,
      occurredAt: nowIso,
      questionType: params.content.questionType,
      difficulty: difficultyVo.level,
      status: 'ACTIVE',
      isDraft: false,
    };
    question.addDomainEvent(event);

    return question;
  }

  public static reconstitute(props: QuestionProps): Question {
    return new Question(props);
  }

  public get version(): number {
    return this._version;
  }

  public get statement(): string {
    return this._statement;
  }

  public get statementFormat(): StatementFormat {
    return this._statementFormat;
  }

  public get content(): QuestionContent {
    return this._content;
  }

  public get difficulty(): DifficultyLevelVo {
    return this._difficulty;
  }

  public get difficultyLevel(): DifficultyLevelType {
    return this._difficulty.level;
  }

  public get difficultySource(): DifficultySource {
    return this._difficultySource;
  }

  public get bibliography(): Bibliography | null {
    return this._bibliography;
  }

  public get classifications(): ReadonlyArray<ThematicClassification> {
    return this._classifications;
  }

  public get status(): QuestionStatus {
    return this._status;
  }

  public get originKind(): QuestionOriginKind {
    return this._originKind;
  }

  public get explanation(): string {
    return this._explanation;
  }

  public get tags(): ReadonlyArray<string> {
    return this._tags;
  }

  public get lifecycle(): LifecycleState {
    return this._lifecycle;
  }

  public get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }

  public get createdAt(): string {
    return this._createdAt;
  }

  // Convenience getters for test compatibility
  public get kind(): QuestionType {
    return this._content.questionType;
  }

  public get isDraft(): boolean {
    return this._status === 'DRAFT';
  }

  public get publicationStatus(): 'draft' | 'published' {
    return this._status === 'ACTIVE' ? 'published' : 'draft';
  }

  public get options(): ReadonlyArray<QuestionOption> | undefined {
    if (this._content instanceof SingleChoiceContent || this._content instanceof MultipleChoiceContent) {
      return this._content.options;
    }
    return undefined;
  }

  public get correctOptionId(): string | undefined {
    if (this._content instanceof SingleChoiceContent) {
      return this._content.correctOptionId;
    }
    return undefined;
  }

  public get correctOptionIds(): ReadonlyArray<string> | undefined {
    if (this._content instanceof MultipleChoiceContent) {
      return this._content.correctOptionIds;
    }
    return undefined;
  }

  public get trueFalseValue(): boolean | undefined {
    if (this._content instanceof TrueFalseContent && this._content.items.length === 1) {
      return this._content.items[0].isTrue;
    }
    return undefined;
  }

  public isEligibleForSimulation(): boolean {
    return this._status === 'ACTIVE' && this._lifecycle.isActive();
  }

  /**
   * Invariant Q-10: Questões Trashed não aceitam edição, aprovação nem classificação.
   */
  private assertNotTrashed(operation: string): void {
    if (!this._lifecycle.isActive()) {
      throw new InvariantViolationException(
        'Q-10',
        `Cannot ${operation}: question "${this.id}" is in trashed lifecycle state.`
      );
    }
  }

  /**
   * Status State Machine (Q-06):
   * DRAFT -> ACTIVE
   */
  public activate(
    classifications: ReadonlyArray<ThematicClassification>,
    nextSync: SyncMetadata
  ): void {
    this.assertNotTrashed('activate or publish');
    if (this._status !== 'DRAFT') {
      throw new InvariantViolationException(
        'Q-06',
        `Invalid question status transition from ${this._status} to ACTIVE`
      );
    }
    if (!classifications || classifications.length === 0) {
      throw new InvariantViolationException(
        'Q-06',
        'Published question must have at least 1 thematic classification.'
      );
    }
    if (!classifications.some((c) => c.isPrimary)) {
      throw new InvariantViolationException(
        'Q-03',
        'Active question must have at least 1 primary thematic classification'
      );
    }

    this._classifications = [...classifications];
    this._status = 'ACTIVE';
    this._syncMetadata = nextSync;

    const event: QuestionActivatedEvent = {
      eventId: `evt-q-activated-${this.id}-${Date.now()}`,
      eventName: 'QuestionActivated',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      version: this._version,
    };
    this.addDomainEvent(event);
  }

  public publish(classifications: ReadonlyArray<ThematicClassification>, nextSync: SyncMetadata): void {
    this.activate(classifications, nextSync);
  }

  /**
   * UC-07: Approve a DRAFT question directly (supports RF-05 unclassified questions).
   */
  public approve(nextSync: SyncMetadata): void {
    this.assertNotTrashed('approve');
    if (this._status !== 'DRAFT') {
      throw new InvariantViolationException(
        'Q-03',
        `Only DRAFT questions can be approved (current status: ${this._status}).`
      );
    }
    this._status = 'ACTIVE';
    this._syncMetadata = nextSync;

    const event: QuestionActivatedEvent = {
      eventId: `evt-q-activated-${this.id}-${Date.now()}`,
      eventName: 'QuestionActivated',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      version: this._version,
    };
    this.addDomainEvent(event);
  }

  /**
   * Status State Machine (Q-06):
   * ACTIVE -> OUTDATED
   */
  public markOutdated(reason: string, nextSync: SyncMetadata): void {
    this.assertNotTrashed('mark outdated');
    if (this._status !== 'ACTIVE') {
      throw new InvariantViolationException(
        'Q-06',
        `Invalid question status transition from ${this._status} to OUTDATED`
      );
    }

    const previousStatus = this._status;
    this._status = 'OUTDATED';
    this._syncMetadata = nextSync;

    const event: QuestionStatusChangedEvent = {
      eventId: `evt-q-status-${this.id}-${Date.now()}`,
      eventName: 'QuestionStatusChanged',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      previousStatus,
      newStatus: 'OUTDATED',
      reason,
    };
    this.addDomainEvent(event);
  }

  /**
   * Status State Machine (Q-06):
   * ACTIVE -> CANCELLED, OUTDATED -> CANCELLED
   */
  public cancel(reason: string, nextSync: SyncMetadata): void {
    this.assertNotTrashed('cancel');
    if (this._status !== 'ACTIVE' && this._status !== 'OUTDATED') {
      throw new InvariantViolationException(
        'Q-06',
        `Invalid question status transition from ${this._status} to CANCELLED`
      );
    }

    const previousStatus = this._status;
    this._status = 'CANCELLED';
    this._syncMetadata = nextSync;

    const event: QuestionStatusChangedEvent = {
      eventId: `evt-q-status-${this.id}-${Date.now()}`,
      eventName: 'QuestionStatusChanged',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      previousStatus,
      newStatus: 'CANCELLED',
      reason,
    };
    this.addDomainEvent(event);
  }

  /**
   * Content update with monotonic version bump (Q-07)
   */
  public updateContent(newContent: QuestionContent, nextSync: SyncMetadata): void {
    this.assertNotTrashed('update content');
    newContent.validate();
    const previousVersion = this._version;
    this._version += 1;
    this._content = newContent;
    this._syncMetadata = nextSync;

    const event: QuestionContentEditedEvent = {
      eventId: `evt-q-edited-${this.id}-${Date.now()}`,
      eventName: 'QuestionContentEdited',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      previousVersion,
      newVersion: this._version,
    };
    this.addDomainEvent(event);
  }

  /**
   * Statement update with monotonic version bump (Q-07)
   */
  public updateStatement(newStatement: string, nextSync: SyncMetadata): void {
    this.assertNotTrashed('update statement');
    const valid = Question.assertValidStatement(newStatement);
    const previousVersion = this._version;
    this._version += 1;
    this._statement = valid;
    this._syncMetadata = nextSync;

    const event: QuestionContentEditedEvent = {
      eventId: `evt-q-edited-${this.id}-${Date.now()}`,
      eventName: 'QuestionContentEdited',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
      previousVersion,
      newVersion: this._version,
    };
    this.addDomainEvent(event);
  }

  public updateExplanation(explanation: string, nextSync: SyncMetadata): void {
    this.assertNotTrashed('update explanation');
    this._explanation = explanation.trim();
    this._syncMetadata = nextSync;
  }

  public updateBibliography(bibliography: Bibliography | null, nextSync: SyncMetadata): void {
    this.assertNotTrashed('update bibliography');
    this._bibliography = bibliography;
    this._syncMetadata = nextSync;
  }

  public updateDifficulty(
    difficulty: DifficultyLevelType | DifficultyLevelVo | string,
    nextSync: SyncMetadata,
    source?: DifficultySource
  ): void {
    this.assertNotTrashed('update difficulty');
    this._difficulty =
      difficulty instanceof DifficultyLevelVo
        ? difficulty
        : DifficultyLevelVo.from(difficulty);
    if (source !== undefined) {
      this._difficultySource = source;
    }
    this._syncMetadata = nextSync;
  }

  /**
   * Invariant Q-04 (D-03): reject() is only accepted for Active Draft questions,
   * moves the question to trash keeping DRAFT status, and emits QuestionRejected.
   */
  public reject(batchId: string, nextSync?: SyncMetadata, deletedAt?: string): void {
    this.assertNotTrashed('reject');
    if (this._status !== 'DRAFT') {
      throw new InvariantViolationException(
        'Q-04',
        `Only DRAFT questions can be rejected (current status: ${this._status}).`
      );
    }
    const at = deletedAt ?? new Date().toISOString();
    this._lifecycle = this._lifecycle.moveToTrash(at, batchId);
    if (nextSync) {
      this._syncMetadata = nextSync;
    }

    const event: QuestionRejectedEvent = {
      eventId: `evt-q-rejected-${this.id}-${Date.now()}`,
      eventName: 'QuestionRejected',
      aggregateId: this.id,
      occurredAt: at,
      trashBatchId: batchId,
      deletedAt: at,
    };
    this.addDomainEvent(event);
  }

  /**
   * UC-09: Reclassify question thematic classifications (Q-03, Q-06, Q-10).
   * Does NOT mutate any existing QuestionSnapshot (Guardrail 4).
   */
  public reclassify(
    classifications: ReadonlyArray<ThematicClassification>,
    nextSync: SyncMetadata
  ): void {
    this.assertNotTrashed('reclassify');

    const primaryCount = classifications.filter((c) => c.isPrimary).length;
    if (primaryCount > 1) {
      throw new InvariantViolationException(
        'Q-03',
        'Question cannot have more than 1 primary thematic classification.'
      );
    }

    const seenKeys = new Set<string>();
    for (const c of classifications) {
      const key = `${c.disciplineId}::${c.subjectId ?? ''}::${c.subtopicId ?? ''}`;
      if (seenKeys.has(key)) {
        throw new InvariantViolationException(
          'Q-03',
          `Duplicate thematic classification for discipline "${c.disciplineId}".`
        );
      }
      seenKeys.add(key);
    }

    if (this._status === 'ACTIVE') {
      if (classifications.length === 0) {
        throw new InvariantViolationException(
          'Q-06',
          'Active question must have at least 1 thematic classification.'
        );
      }
      if (primaryCount === 0) {
        throw new InvariantViolationException(
          'Q-03',
          'Active question must have at least 1 primary thematic classification.'
        );
      }
    }

    this._classifications = [...classifications];
    this._syncMetadata = nextSync;
  }

  public moveToTrash(deletedAt: string, batchId: string, nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.moveToTrash(deletedAt, batchId);
    this._syncMetadata = nextSync;

    const event: QuestionTrashedEvent = {
      eventId: `evt-q-trashed-${this.id}-${Date.now()}`,
      eventName: 'QuestionTrashed',
      aggregateId: this.id,
      occurredAt: deletedAt,
      trashBatchId: batchId,
      deletedAt,
    };
    this.addDomainEvent(event);
  }

  public restoreFromTrash(nextSync: SyncMetadata): void {
    this._lifecycle = this._lifecycle.restore();
    this._syncMetadata = nextSync;

    const event: QuestionRestoredEvent = {
      eventId: `evt-q-restored-${this.id}-${Date.now()}`,
      eventName: 'QuestionRestored',
      aggregateId: this.id,
      occurredAt: new Date().toISOString(),
    };
    this.addDomainEvent(event);
  }

  /**
   * Produces an immutable, deeply frozen QuestionSnapshot (Guardrail 4)
   */
  public toSnapshot(snapshotOptions?: { readonly optionSeed?: string }): QuestionSnapshot {
    let options: QuestionOption[] | undefined;
    let optionOrder: string[] | undefined;
    let shuffleLocked: boolean | undefined;
    let correctOptionId: string | undefined;
    let correctOptionIds: string[] | undefined;
    let trueFalseValue: boolean | undefined;
    let assertionReasoning:
      | { assertion: string; reason: string; relationType: string }
      | undefined;
    let openEndedRubric:
      | { expectedKeywords: ReadonlyArray<string>; maxScore: number }
      | undefined;

    if (this._content instanceof SingleChoiceContent) {
      shuffleLocked = this._content.shuffleLocked || undefined;
      const baseOptions = this._content.options.map((o) => ({ ...o }));
      if (snapshotOptions?.optionSeed && !this._content.shuffleLocked) {
        const pinnedIds = new Set(baseOptions.filter((o) => o.pinned).map((o) => o.id));
        optionOrder = shuffleOptions(
          baseOptions.map((o) => o.id),
          pinnedIds,
          snapshotOptions.optionSeed
        );
        options = orderOptionsByIds(baseOptions, optionOrder);
      } else {
        options = baseOptions;
      }
      correctOptionId = this._content.correctOptionId;
    } else if (this._content instanceof MultipleChoiceContent) {
      shuffleLocked = this._content.shuffleLocked || undefined;
      const baseOptions = this._content.options.map((o) => ({ ...o }));
      if (snapshotOptions?.optionSeed && !this._content.shuffleLocked) {
        const pinnedIds = new Set(baseOptions.filter((o) => o.pinned).map((o) => o.id));
        optionOrder = shuffleOptions(
          baseOptions.map((o) => o.id),
          pinnedIds,
          snapshotOptions.optionSeed
        );
        options = orderOptionsByIds(baseOptions, optionOrder);
      } else {
        options = baseOptions;
      }
      correctOptionIds = [...this._content.correctOptionIds];
    } else if (this._content instanceof TrueFalseContent) {
      if (this._content.items.length === 1) {
        trueFalseValue = this._content.items[0].isTrue;
      }
    } else if (this._content instanceof AssertionReasoningContent) {
      assertionReasoning = {
        assertion: this._content.assertion,
        reason: this._content.reason,
        relationType: this._content.relationType,
      };
    } else if (this._content instanceof OpenEndedContent) {
      openEndedRubric = {
        expectedKeywords: [...this._content.gradingRubric.expectedKeywords],
        maxScore: this._content.gradingRubric.maxScore,
      };
    }

    return QuestionSnapshot.create({
      questionId: this.id,
      version: this._version,
      questionType: this._content.questionType,
      statement: this._statement,
      statementFormat: this._statementFormat,
      difficulty: this._difficulty.level,
      explanation: this._explanation,
      options,
      optionOrder,
      shuffleLocked,
      correctOptionId,
      correctOptionIds,
      trueFalseValue,
      assertionReasoning,
      openEndedRubric,
      contentData: this._content.toSnapshotData(),
      classifications: this._classifications.map((c) => ({
        disciplineId: c.disciplineId,
        subjectId: c.subjectId,
        subtopicId: c.subtopicId,
        isPrimary: c.isPrimary,
      })),
      capturedAt: new Date().toISOString(),
    });
  }
}
