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
  | 'LAB_NOT_SEEDED'
  /** No sign-up for this user. */
  | 'REGISTRATION_NOT_FOUND'
  /** A sign-up is already waiting, or was already approved. */
  | 'REGISTRATION_EXISTS'
  /** An admin already approved or rejected this sign-up. */
  | 'REGISTRATION_DECIDED'
  /** The account already has a role; signing up again is not a way to change it. */
  | 'ALREADY_HAS_ROLE'
  /** The token does not carry a verified email (sign-up needs one). */
  | 'EMAIL_NOT_VERIFIED'
  /** Approved in the table, but the identity provider refused the role grant. */
  | 'DIRECTORY_FAILED';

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
