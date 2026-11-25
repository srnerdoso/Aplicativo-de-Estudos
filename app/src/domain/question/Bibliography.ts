import { InvariantViolationException } from '../shared/DomainException';
import { ValueObject } from '../shared/ValueObject';

export interface BibliographyProps {
  readonly reference: string;
  readonly page?: string;
}

/**
 * RF-13: Bibliography metadata for a Question.
 * `reference` must be non-empty; `page` only exists when `reference` is present.
 */
export class Bibliography extends ValueObject<BibliographyProps> {
  constructor(props: BibliographyProps) {
    const trimmedRef = props.reference ? props.reference.trim() : '';
    if (!trimmedRef) {
      throw new InvariantViolationException(
        'Q-01',
        'Bibliography reference cannot be empty.'
      );
    }

    const trimmedPage =
      props.page !== undefined && props.page !== null && props.page.trim().length > 0
        ? props.page.trim()
        : undefined;

    super({
      reference: trimmedRef,
      ...(trimmedPage !== undefined ? { page: trimmedPage } : {}),
    });
  }

  public get reference(): string {
    return this.props.reference;
  }

  public get page(): string | undefined {
    return this.props.page;
  }

  public toJSON(): BibliographyProps {
    return this.props.page !== undefined
      ? { reference: this.props.reference, page: this.props.page }
      : { reference: this.props.reference };
  }
}
