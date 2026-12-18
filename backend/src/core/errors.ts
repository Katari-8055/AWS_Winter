/** Domain error codes. The HTTP layer maps these to statuses; core never names a status. */
export type DomainErrorCode =
  | 'INSUFFICIENT_STOCK'
  | 'REQUEST_FULL_OR_CANCELLED'
  | 'CLAIM_OWNED_BY_ANOTHER_VOLUNTEER'
  | 'TRANSACTION_CONFLICT'
  | 'REQUEST_NOT_FOUND'
  | 'CLAIM_NOT_FOUND'
  | 'CENTRE_NOT_FOUND'
  | 'SHELTER_NOT_FOUND'
  | 'STOCK_NOT_FOUND'
  | 'ITEM_NOT_FOUND'
  /** The claim is not in a state this transition can leave from. */
  | 'INVALID_TRANSITION'
  /** A shelter tried to need less than it has already received. */
  | 'BELOW_DELIVERED_QTY'
  /** The request is cancelled; it can no longer be edited. */
  | 'REQUEST_CANCELLED'
  /** DELIVERED without a proof photo. */
  | 'PROOF_REQUIRED'
  /** The proof key is not one issued for this claim, or the file is missing/too big/wrong type. */
  | 'PROOF_INVALID'
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  /** The Proof Lab fixtures (or its lab volunteer) are not in the table. */
  | 'LAB_NOT_SEEDED';

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

/** True when the claim lost a race rather than hitting a validation problem. */
export function isConflictCode(code: DomainErrorCode): boolean {
  return (
    code === 'INSUFFICIENT_STOCK' ||
    code === 'REQUEST_FULL_OR_CANCELLED' ||
    code === 'CLAIM_OWNED_BY_ANOTHER_VOLUNTEER' ||
    code === 'TRANSACTION_CONFLICT'
  );
}
