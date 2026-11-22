import { InvariantViolationException } from '../shared/DomainException';
import { QuestionType } from './QuestionSnapshot';

export interface QuestionOption {
  readonly id: string;
  readonly text: string;
  readonly explanation?: string;
  readonly pinned?: boolean;
}

export interface TrueFalseItem {
  readonly id: string;
  readonly statement: string;
  readonly isTrue: boolean;
  readonly explanation?: string;
}

export type AssertionReasonRelation =
  | 'BOTH_TRUE_REASON_EXPLAINS'
  | 'BOTH_TRUE_REASON_DOES_NOT_EXPLAIN'
  | 'ASSERTION_TRUE_REASON_FALSE'
  | 'ASSERTION_FALSE_REASON_TRUE'
  | 'BOTH_FALSE';

export interface GradingCriterion {
  readonly criterion: string;
  readonly maxPoints: number;
  readonly description?: string;
}

export interface GradingRubric {
  readonly expectedKeywords: ReadonlyArray<string>;
  readonly maxScore: number;
  readonly criteria?: ReadonlyArray<GradingCriterion>;
}

export interface EvaluationResult {
  readonly isCorrect: boolean;
  readonly earnedScoreRatio: number;
  readonly feedback?: string;
  readonly detailedResults?: Readonly<Record<string, boolean>>;
  readonly requiresManualGrading?: boolean;
}

function computeHash(data: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < data.length; i++) {
    const ch = data.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
  return hex;
}

export abstract class QuestionContent {
  public abstract readonly questionType: QuestionType;

  public abstract validate(): void;

  public abstract evaluate(submittedAnswer: unknown): EvaluationResult;

  public abstract toSnapshotData(): Record<string, unknown>;

  public abstract computeExactFingerprint(): string;
}

export class SingleChoiceContent extends QuestionContent {
  public readonly questionType: QuestionType = 'single_choice';
  public readonly options: ReadonlyArray<QuestionOption>;
  public readonly correctOptionId: string;
  public readonly shuffleLocked: boolean;

  constructor(
    options: ReadonlyArray<QuestionOption>,
    correctOptionId: string,
    shuffleLocked: boolean = false
  ) {
    super();
    this.options = options.map((o) => ({
      id: o.id?.trim() ?? '',
      text: o.text?.trim() ?? '',
      explanation: o.explanation?.trim(),
      ...(o.pinned ? { pinned: true } : {}),
    }));
    this.correctOptionId = correctOptionId?.trim() ?? '';
    this.shuffleLocked = Boolean(shuffleLocked);
    this.validate();
  }

  public validate(): void {
    // Invariant Q-11: At least 2 options, unique non-empty IDs and texts
    if (!this.options || this.options.length < 2) {
      throw new InvariantViolationException(
        'Q-11',
        'Options must contain at least 2 items with unique non-empty IDs and texts'
      );
    }

    const seenIds = new Set<string>();
    for (const opt of this.options) {
      if (!opt.id || opt.id.length === 0) {
        throw new InvariantViolationException('Q-11', 'Option ID cannot be empty');
      }
      if (seenIds.has(opt.id)) {
        throw new InvariantViolationException('Q-11', `Duplicate option ID: "${opt.id}"`);
      }
      seenIds.add(opt.id);

      if (!opt.text || opt.text.length === 0) {
        throw new InvariantViolationException('Q-11', `Option "${opt.id}" has empty text`);
      }
    }

    // Invariant Q-09: Exactly 1 valid correct option matching an existing option id
    if (!this.correctOptionId || !seenIds.has(this.correctOptionId)) {
      throw new InvariantViolationException(
        'Q-09',
        `Single choice content requires exactly 1 correct option matching an existing option id. Given: "${this.correctOptionId}"`
      );
    }
  }

  public evaluate(submittedAnswer: unknown): EvaluationResult {
    const submittedId = typeof submittedAnswer === 'string' ? submittedAnswer.trim() : '';
    const isCorrect = submittedId === this.correctOptionId;
    return {
      isCorrect,
      earnedScoreRatio: isCorrect ? 1.0 : 0.0,
      feedback: isCorrect ? 'Resposta correta!' : 'Resposta incorreta.',
    };
  }

  public toSnapshotData(): Record<string, unknown> {
    return {
      options: this.options.map((o) => ({
        id: o.id,
        text: o.text,
        explanation: o.explanation,
        ...(o.pinned ? { pinned: true } : {}),
      })),
      correctOptionId: this.correctOptionId,
      ...(this.shuffleLocked ? { shuffleLocked: true } : {}),
    };
  }

  public computeExactFingerprint(): string {
    const raw = `single_choice|${this.options.map((o) => `${o.id}:${o.text}`).join(';')}|${this.correctOptionId}`;
    return computeHash(raw);
  }
}

export class MultipleChoiceContent extends QuestionContent {
  public readonly questionType: QuestionType = 'multiple_choice';
  public readonly options: ReadonlyArray<QuestionOption>;
  public readonly correctOptionIds: ReadonlyArray<string>;
  public readonly shuffleLocked: boolean;

  constructor(
    options: ReadonlyArray<QuestionOption>,
    correctOptionIds: ReadonlyArray<string>,
    shuffleLocked: boolean = false
  ) {
    super();
    this.options = options.map((o) => ({
      id: o.id?.trim() ?? '',
      text: o.text?.trim() ?? '',
      explanation: o.explanation?.trim(),
      ...(o.pinned ? { pinned: true } : {}),
    }));
    this.correctOptionIds = correctOptionIds.map((id) => id?.trim() ?? '');
    this.shuffleLocked = Boolean(shuffleLocked);
    this.validate();
  }

  public validate(): void {
    // Invariant Q-11: At least 2 options, unique non-empty IDs and texts
    if (!this.options || this.options.length < 2) {
      throw new InvariantViolationException(
        'Q-11',
        'Options must contain at least 2 items with unique non-empty IDs and texts'
      );
    }

    const seenIds = new Set<string>();
    for (const opt of this.options) {
      if (!opt.id || opt.id.length === 0) {
        throw new InvariantViolationException('Q-11', 'Option ID cannot be empty');
      }
      if (seenIds.has(opt.id)) {
        throw new InvariantViolationException('Q-11', `Duplicate option ID: "${opt.id}"`);
      }
      seenIds.add(opt.id);

      if (!opt.text || opt.text.length === 0) {
        throw new InvariantViolationException('Q-11', `Option "${opt.id}" has empty text`);
      }
    }

    // Invariant Q-10: At least 1 correct option, all existing in options without duplicates
    if (!this.correctOptionIds || this.correctOptionIds.length === 0) {
      throw new InvariantViolationException(
        'Q-10',
        'Multiple choice content requires at least 1 correct option'
      );
    }

    const seenCorrect = new Set<string>();
    for (const correctId of this.correctOptionIds) {
      if (!correctId || !seenIds.has(correctId)) {
        throw new InvariantViolationException(
          'Q-10',
          `Correct option ID "${correctId}" does not exist in options`
        );
      }
      if (seenCorrect.has(correctId)) {
        throw new InvariantViolationException(
          'Q-10',
          `Duplicate correct option ID in list: "${correctId}"`
        );
      }
      seenCorrect.add(correctId);
    }
  }

  public evaluate(submittedAnswer: unknown): EvaluationResult {
    const submittedIds = Array.isArray(submittedAnswer)
      ? (submittedAnswer as string[])
          .map((s) => String(s).trim())
          .filter((s) => s.length > 0)
      : [];

    const validOptionIds = new Set(this.options.map((o) => o.id));
    const correctSet = new Set(this.correctOptionIds);
    const submittedSet = new Set(submittedIds);

    // Identify unrecognized/bogus option IDs submitted
    const unrecognizedIds = [...submittedSet].filter((id) => !validOptionIds.has(id));

    let matchCount = 0;
    const detailed: Record<string, boolean> = {};

    for (const opt of this.options) {
      const isExpected = correctSet.has(opt.id);
      const isMarked = submittedSet.has(opt.id);
      const isItemCorrect = isExpected === isMarked;
      detailed[opt.id] = isItemCorrect;
      if (isItemCorrect) matchCount++;
    }

    // Unrecognized options are recorded as false and penalize total options evaluated
    for (const bogusId of unrecognizedIds) {
      detailed[bogusId] = false;
    }

    const totalEvaluated = this.options.length + unrecognizedIds.length;
    const isCompletelyCorrect =
      unrecognizedIds.length === 0 &&
      submittedSet.size === correctSet.size &&
      [...submittedSet].every((id) => correctSet.has(id));

    const earnedRatio = totalEvaluated > 0 ? matchCount / totalEvaluated : 0;

    return {
      isCorrect: isCompletelyCorrect,
      earnedScoreRatio: isCompletelyCorrect ? 1.0 : earnedRatio,
      detailedResults: detailed,
      feedback: isCompletelyCorrect
        ? 'Todas as opções corretas foram assinaladas!'
        : `Acerto parcial: ${matchCount} de ${totalEvaluated} opções avaliadas corretamente.`,
    };
  }

  public toSnapshotData(): Record<string, unknown> {
    return {
      options: this.options.map((o) => ({
        id: o.id,
        text: o.text,
        explanation: o.explanation,
        ...(o.pinned ? { pinned: true } : {}),
      })),
      correctOptionIds: [...this.correctOptionIds],
      ...(this.shuffleLocked ? { shuffleLocked: true } : {}),
    };
  }

  public computeExactFingerprint(): string {
    const raw = `multiple_choice|${this.options.map((o) => `${o.id}:${o.text}`).join(';')}|${[...this.correctOptionIds].sort().join(',')}`;
    return computeHash(raw);
  }
}

export class TrueFalseContent extends QuestionContent {
  public readonly questionType: QuestionType = 'true_false';
  public readonly items: ReadonlyArray<TrueFalseItem>;

  constructor(items: ReadonlyArray<TrueFalseItem>) {
    super();
    this.items = items.map((i) => ({
      id: i.id?.trim() ?? '',
      statement: i.statement?.trim() ?? '',
      isTrue: Boolean(i.isTrue),
      explanation: i.explanation?.trim(),
    }));
    this.validate();
  }

  public validate(): void {
    // Invariant Q-02: At least 1 item with valid id and statement
    if (!this.items || this.items.length === 0) {
      throw new InvariantViolationException(
        'Q-02',
        'True/False question requires at least 1 item'
      );
    }

    const seenIds = new Set<string>();
    for (const item of this.items) {
      if (!item.id || item.id.length === 0) {
        throw new InvariantViolationException('Q-02', 'True/False item ID cannot be empty');
      }
      if (seenIds.has(item.id)) {
        throw new InvariantViolationException('Q-02', `Duplicate True/False item ID: "${item.id}"`);
      }
      seenIds.add(item.id);

      if (!item.statement || item.statement.length === 0) {
        throw new InvariantViolationException(
          'Q-02',
          `True/False item "${item.id}" has empty statement`
        );
      }
    }
  }

  public evaluate(submittedAnswer: unknown): EvaluationResult {
    // Single item and boolean answer
    if (this.items.length === 1 && typeof submittedAnswer === 'boolean') {
      const isCorrect = submittedAnswer === this.items[0].isTrue;
      return {
        isCorrect,
        earnedScoreRatio: isCorrect ? 1.0 : 0.0,
        feedback: isCorrect ? 'Resposta correta!' : 'Resposta incorreta.',
      };
    }

    // Multi-item dictionary or single item with object
    const answerMap: Record<string, boolean> =
      typeof submittedAnswer === 'object' && submittedAnswer !== null
        ? (submittedAnswer as Record<string, boolean>)
        : {};

    let correctCount = 0;
    const detailed: Record<string, boolean> = {};

    for (const item of this.items) {
      const userVal = answerMap[item.id];
      const isItemCorrect = userVal === item.isTrue;
      detailed[item.id] = isItemCorrect;
      if (isItemCorrect) correctCount++;
    }

    const total = this.items.length;
    const isCorrect = correctCount === total;
    const earnedScoreRatio = total > 0 ? correctCount / total : 0;

    return {
      isCorrect,
      earnedScoreRatio: isCorrect ? 1.0 : earnedScoreRatio,
      detailedResults: detailed,
      feedback: isCorrect
        ? 'Todos os itens foram avaliados corretamente!'
        : `${correctCount} de ${total} itens corretos.`,
    };
  }

  public toSnapshotData(): Record<string, unknown> {
    return {
      items: this.items.map((i) => ({
        id: i.id,
        statement: i.statement,
        isTrue: i.isTrue,
        explanation: i.explanation,
      })),
      trueFalseValue: this.items.length === 1 ? this.items[0].isTrue : undefined,
    };
  }

  public computeExactFingerprint(): string {
    const raw = `true_false|${this.items.map((i) => `${i.id}:${i.statement}:${i.isTrue}`).join(';')}`;
    return computeHash(raw);
  }
}

export class AssertionReasoningContent extends QuestionContent {
  public readonly questionType: QuestionType = 'assertion_reasoning';
  public readonly assertion: string;
  public readonly reason: string;
  public readonly relationType: AssertionReasonRelation;

  constructor(assertion: string, reason: string, relationType: AssertionReasonRelation) {
    super();
    this.assertion = assertion?.trim() ?? '';
    this.reason = reason?.trim() ?? '';
    this.relationType = relationType;
    this.validate();
  }

  public validate(): void {
    // Invariant Q-02
    if (!this.assertion || this.assertion.length === 0) {
      throw new InvariantViolationException('Q-02', 'Assertion proposition cannot be empty');
    }
    if (!this.reason || this.reason.length === 0) {
      throw new InvariantViolationException('Q-02', 'Reason proposition cannot be empty');
    }
    const validRelations: AssertionReasonRelation[] = [
      'BOTH_TRUE_REASON_EXPLAINS',
      'BOTH_TRUE_REASON_DOES_NOT_EXPLAIN',
      'ASSERTION_TRUE_REASON_FALSE',
      'ASSERTION_FALSE_REASON_TRUE',
      'BOTH_FALSE',
    ];
    if (!validRelations.includes(this.relationType)) {
      throw new InvariantViolationException(
        'Q-02',
        `Invalid AssertionReasonRelation: "${this.relationType}"`
      );
    }
  }

  public evaluate(submittedAnswer: unknown): EvaluationResult {
    const submitted = typeof submittedAnswer === 'string' ? submittedAnswer.trim() : '';
    const isCorrect = submitted === this.relationType;
    return {
      isCorrect,
      earnedScoreRatio: isCorrect ? 1.0 : 0.0,
      feedback: isCorrect ? 'Relação causal identificada corretamente!' : 'Relação causal incorreta.',
    };
  }

  public toSnapshotData(): Record<string, unknown> {
    return {
      assertion: this.assertion,
      reason: this.reason,
      relationType: this.relationType,
    };
  }

  public computeExactFingerprint(): string {
    const raw = `assertion_reasoning|${this.assertion}|${this.reason}|${this.relationType}`;
    return computeHash(raw);
  }
}

export class OpenEndedContent extends QuestionContent {
  public readonly questionType: QuestionType = 'open_ended';
  public readonly referenceAnswer: string;
  public readonly gradingRubric: GradingRubric;

  constructor(referenceAnswer: string, gradingRubric: GradingRubric) {
    super();
    this.referenceAnswer = referenceAnswer?.trim() ?? '';
    this.gradingRubric = {
      expectedKeywords: gradingRubric?.expectedKeywords
        ? gradingRubric.expectedKeywords.map((k) => k.trim())
        : [],
      maxScore: gradingRubric?.maxScore ?? 10,
      criteria: gradingRubric?.criteria ? gradingRubric.criteria.map((c) => ({ ...c })) : [],
    };
    this.validate();
  }

  public validate(): void {
    // Invariant Q-02
    if (!this.referenceAnswer || this.referenceAnswer.length === 0) {
      throw new InvariantViolationException('Q-02', 'Reference answer cannot be empty');
    }
    const hasKeywords = this.gradingRubric.expectedKeywords.length > 0;
    const hasCriteria = this.gradingRubric.criteria && this.gradingRubric.criteria.length > 0;
    if (!hasKeywords && !hasCriteria) {
      throw new InvariantViolationException(
        'Q-02',
        'Open-ended grading rubric must specify expectedKeywords or criteria'
      );
    }
    if (this.gradingRubric.maxScore <= 0) {
      throw new InvariantViolationException(
        'Q-02',
        'Open-ended grading rubric maxScore must be greater than 0'
      );
    }
  }

  public evaluate(submittedAnswer: unknown): EvaluationResult {
    const text = typeof submittedAnswer === 'string' ? submittedAnswer.trim().toLowerCase() : '';
    if (!text) {
      return {
        isCorrect: false,
        earnedScoreRatio: 0.0,
        feedback: 'Nenhuma resposta submetida.',
        requiresManualGrading: true,
      };
    }

    const keywords = this.gradingRubric.expectedKeywords;
    if (keywords.length === 0) {
      return {
        isCorrect: false,
        earnedScoreRatio: 0.0,
        feedback: 'Aguardando avaliação pedagógica.',
        requiresManualGrading: true,
      };
    }

    let matchCount = 0;
    for (const kw of keywords) {
      if (text.includes(kw.toLowerCase())) {
        matchCount++;
      }
    }

    const ratio = matchCount / keywords.length;
    return {
      isCorrect: ratio >= 0.7,
      earnedScoreRatio: Math.min(1.0, ratio),
      feedback: `Identificadas ${matchCount} de ${keywords.length} palavras-chave esperadas.`,
      requiresManualGrading: true,
    };
  }

  public toSnapshotData(): Record<string, unknown> {
    return {
      referenceAnswer: this.referenceAnswer,
      gradingRubric: {
        expectedKeywords: [...this.gradingRubric.expectedKeywords],
        maxScore: this.gradingRubric.maxScore,
        criteria: this.gradingRubric.criteria ? [...this.gradingRubric.criteria] : [],
      },
    };
  }

  public computeExactFingerprint(): string {
    const raw = `open_ended|${this.referenceAnswer}|${this.gradingRubric.expectedKeywords.join(',')}`;
    return computeHash(raw);
  }
}
