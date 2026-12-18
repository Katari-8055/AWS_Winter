/**
 * Claim delivery lifecycle (AGENTS.md rule 6, Phase 3 section B).
 *
 *   CLAIMED > PICKED_UP > IN_TRANSIT > DELIVERED (+proof) > CONFIRMED
 *
 * Every write is CONDITIONAL on the status we believe we are leaving, so a double
 * click cannot apply a transition twice and two actors cannot both "win" one.
 * Repeating a transition that already landed is a 200 with the current state,
 * not an error: the second tap of an impatient thumb is not a failure.
 *
 * Stock moves only at PICKED_UP (reserved -qty). DELIVERED and CONFIRMED move no
 * stock at all (AGENTS.md rule 7), so they write no ledger row.
 */

import type { Clock } from '../ports/clock.js';
import {
  ConditionFailedError,
  TransactionConflictError,
  type Db,
  type TransactOp,
} from '../ports/db.js';
import type { IdGen } from '../ports/id-gen.js';
import type { Storage } from '../ports/storage.js';
import { writeActivity } from './activity.js';
import { DomainError } from './errors.js';
import * as k from './keys.js';
import { assertProofSize, isProofKeyForClaim } from './proof.js';
import {
  ledgerRowToRow,
  rowToCatalogItem,
  rowToClaim,
  rowToOrg,
  rowToRequest,
  rowToUser,
} from './rows.js';
import { countOf } from './text.js';
import {
  assertOwnership,
  assertRole,
  ruleFor,
  type Actor,
  type OwnershipFacts,
} from './transitions.js';
import type { Claim, ClaimStatus, Request } from './types.js';

/** A busy item, not a business answer: the same transaction may well succeed. */
export const MAX_LIFECYCLE_RETRIES = 3;
const RETRY_BASE_MS = 20;

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface LifecycleDeps {
  db: Db;
  clock: Clock;
  idGen: IdGen;
  /** Only DELIVERED needs it, but a partially wired app is worse than an explicit dep. */
  storage: Storage;
  /** Injectable so a retry test does not actually wait. */
  sleep?: (ms: number) => Promise<void>;
}

export interface AdvanceClaimInput {
  claimId: string;
  to: ClaimStatus;
  actor: Actor;
  /** Required for DELIVERED; ignored elsewhere. */
  proofKey?: string;
}

export interface AdvanceClaimOutcome {
  claim: Claim;
  request: Request;
  /** True when the claim was already in the target state: respond 200, change nothing. */
  replay: boolean;
}

/** Names for the activity feed. Missing rows degrade to ids rather than failing. */
async function loadNames(
  db: Db,
  claim: Claim,
  request: Request,
): Promise<{ volunteerName: string; shelterName: string; centreName: string; itemName: string }> {
  const rows = await db.batchGet([
    k.userKey(claim.volunteerId),
    k.orgKey(request.shelterId),
    k.orgKey(claim.centreId),
    k.catalogItemKey(claim.itemId),
  ]);

  let volunteerName = claim.volunteerId;
  let shelterName = request.shelterId;
  let centreName = claim.centreId;
  let itemName = claim.itemId;

  for (const row of rows) {
    const entity = (row as { entity?: string }).entity;
    if (entity === 'USER') volunteerName = rowToUser(row).name;
    else if (entity === 'ITEM') itemName = rowToCatalogItem(row).nameEn.toLowerCase();
    else if (entity === 'ORG') {
      const org = rowToOrg(row);
      if (org.orgId === request.shelterId) shelterName = org.name;
      if (org.orgId === claim.centreId) centreName = org.name;
    }
  }

  return { volunteerName, shelterName, centreName, itemName };
}

/** Reads the claim and its request together; both are needed for every rule. */
async function loadClaimAndRequest(
  db: Db,
  claimId: string,
): Promise<{ claim: Claim; request: Request }> {
  const claimRow = await db.get(k.claimKey(claimId));
  if (!claimRow) {
    throw new DomainError('CLAIM_NOT_FOUND', 'No such claim.', { claimId });
  }
  const claim = rowToClaim(claimRow);

  const requestRow = await db.get(k.requestKey(claim.requestId));
  if (!requestRow) {
    throw new DomainError('REQUEST_NOT_FOUND', 'That request no longer exists.', {
      requestId: claim.requestId,
    });
  }
  return { claim, request: rowToRequest(requestRow) };
}

function factsOf(claim: Claim, request: Request): OwnershipFacts {
  return {
    centreId: claim.centreId,
    volunteerId: claim.volunteerId,
    shelterId: request.shelterId,
  };
}

/**
 * The proof photo must be one issued for THIS claim and must actually be there,
 * small enough and an image. `head` is the only I/O; the rest is a string check.
 */
async function assertProof(
  storage: Storage,
  claimId: string,
  proofKey: string | undefined,
): Promise<string> {
  if (!proofKey) {
    throw new DomainError('PROOF_REQUIRED', 'A proof photo is required to mark a delivery done.', {
      claimId,
    });
  }
  if (!isProofKeyForClaim(proofKey, claimId)) {
    throw new DomainError('PROOF_INVALID', 'That photo was not uploaded for this delivery.', {
      claimId,
      proofKey,
    });
  }

  const head = await storage.head(proofKey);
  if (!head) {
    throw new DomainError('PROOF_INVALID', 'The proof photo was not uploaded.', {
      claimId,
      proofKey,
    });
  }
  assertProofSize(head.size);
  if (head.contentType !== 'image/jpeg' && head.contentType !== 'image/png') {
    throw new DomainError('PROOF_INVALID', 'A proof photo must be a JPEG or a PNG.', {
      claimId,
      proofKey,
      contentType: head.contentType,
    });
  }
  return proofKey;
}

/** The ops for one transition. Named per target so the stock rules stay visible. */
function opsFor(
  to: ClaimStatus,
  claim: Claim,
  ledgerId: string,
  ts: string,
  proofKey?: string,
): TransactOp[] {
  switch (to) {
    case 'PICKED_UP':
      // Rule 7: the goods leave the centre, so `reserved` drops. `available` was
      // already reduced when the claim was made and must NOT move again.
      return [
        {
          kind: 'update',
          key: k.claimKey(claim.claimId),
          mutation: {
            set: { status: 'PICKED_UP' },
            // GSI3 is sparse: only CLAIMED rows carry it, or the expiry sweep
            // would pick up a claim that is already on a bicycle.
            remove: [...k.CLAIM_GSI3_ATTRS],
          },
          condition: { op: 'eq', path: 'status', value: 'CLAIMED' },
        },
        {
          kind: 'update',
          key: k.stockKey(claim.centreId, claim.itemId),
          mutation: { add: { reserved: -claim.qty } },
          condition: { op: 'gte', path: 'reserved', value: claim.qty },
        },
        {
          kind: 'put',
          item: ledgerRowToRow({
            ledgerId,
            centreId: claim.centreId,
            itemId: claim.itemId,
            deltaAvailable: 0,
            deltaReserved: -claim.qty,
            reason: 'PICKUP',
            refId: claim.claimId,
            ts,
          }),
        },
      ];

    case 'IN_TRANSIT':
      return [
        {
          kind: 'update',
          key: k.claimKey(claim.claimId),
          mutation: { set: { status: 'IN_TRANSIT' } },
          condition: { op: 'eq', path: 'status', value: 'PICKED_UP' },
        },
      ];

    case 'DELIVERED':
      // No stock movement: the units left `reserved` at pickup and the shelter
      // has them now. Only the proof trail changes.
      return [
        {
          kind: 'update',
          key: k.claimKey(claim.claimId),
          mutation: { set: { status: 'DELIVERED', proofKey, deliveredAt: ts } },
          condition: { op: 'eq', path: 'status', value: 'IN_TRANSIT' },
        },
      ];

    case 'CONFIRMED':
      // ONE transaction: the claim, the request's confirmed total and the public
      // KPI move together or not at all.
      return [
        {
          kind: 'update',
          key: k.claimKey(claim.claimId),
          mutation: { set: { status: 'CONFIRMED', confirmedAt: ts } },
          condition: { op: 'eq', path: 'status', value: 'DELIVERED' },
        },
        {
          kind: 'update',
          key: k.requestKey(claim.requestId),
          mutation: { add: { confirmedQty: claim.qty } },
        },
        {
          kind: 'update',
          key: k.statsKey(),
          mutation: { add: { itemsDelivered: claim.qty } },
        },
      ];

    default:
      throw new DomainError('INVALID_TRANSITION', `Cannot move a claim to ${to}.`, { to });
  }
}

function activityFor(
  to: ClaimStatus,
  names: { volunteerName: string; shelterName: string; centreName: string; itemName: string },
  qty: number,
): { text: string; type: 'DELIVERY' | 'CONFIRM' } | undefined {
  switch (to) {
    case 'PICKED_UP':
      return {
        text: `${names.volunteerName} collected ${countOf(qty, names.itemName)} from ${names.centreName}.`,
        type: 'DELIVERY',
      };
    case 'DELIVERED':
      return {
        text: `${names.volunteerName} delivered ${countOf(qty, names.itemName)} to ${names.shelterName}.`,
        type: 'DELIVERY',
      };
    case 'CONFIRMED':
      return {
        text: `${names.shelterName} confirmed ${countOf(qty, names.itemName)} received.`,
        type: 'CONFIRM',
      };
    default:
      return undefined;
  }
}

/**
 * The write was rejected. Re-read and answer with the truth: either the claim is
 * now where the caller wanted it (someone else, or their own double click, got
 * there first), or the transition is genuinely no longer valid.
 */
async function explainFailure(
  db: Db,
  input: AdvanceClaimInput,
  err: unknown,
): Promise<AdvanceClaimOutcome> {
  if (!(err instanceof ConditionFailedError) && !(err instanceof TransactionConflictError)) {
    throw err;
  }

  const fresh = await loadClaimAndRequest(db, input.claimId);
  if (fresh.claim.status === input.to) {
    return { ...fresh, replay: true };
  }
  throw new DomainError(
    'INVALID_TRANSITION',
    `That claim is ${fresh.claim.status} and can no longer be marked ${input.to}.`,
    { claimId: input.claimId, from: fresh.claim.status, to: input.to },
  );
}

/**
 * Moves one claim one step. Role, then ownership, then validity, then the write:
 * the order decides whether a stranger learns that a claim exists.
 */
export async function advanceClaim(
  deps: LifecycleDeps,
  input: AdvanceClaimInput,
): Promise<AdvanceClaimOutcome> {
  const { db, clock, idGen } = deps;

  const rule = ruleFor(input.to);
  if (!rule) {
    throw new DomainError(
      'INVALID_TRANSITION',
      `${input.to} is not a transition you can ask for.`,
      {
        to: input.to,
      },
    );
  }

  const { claim, request } = await loadClaimAndRequest(db, input.claimId);
  const facts = factsOf(claim, request);

  // Wrong role -> 403. Not the owner -> 404. Both BEFORE anything about state,
  // so an outsider learns nothing about where this claim has got to.
  assertRole(rule, input.actor);
  assertOwnership(rule, input.actor, facts, input.claimId);

  // Already there. Double click, slow network, retried fetch: all the same answer.
  // Note the first proof wins; a second photo does not overwrite the evidence.
  if (claim.status === input.to) {
    return { claim, request, replay: true };
  }

  if (claim.status !== rule.from) {
    throw new DomainError(
      'INVALID_TRANSITION',
      `A claim must be ${rule.from} before it can be ${input.to}; this one is ${claim.status}.`,
      { claimId: input.claimId, from: claim.status, to: input.to, expectedFrom: rule.from },
    );
  }

  const proofKey = rule.requiresProof
    ? await assertProof(deps.storage, input.claimId, input.proofKey)
    : undefined;

  const ts = clock.nowIso();
  const ledgerId = idGen.next();
  const ops = opsFor(input.to, claim, ledgerId, ts, proofKey);

  const sleep = deps.sleep ?? defaultSleep;

  for (let attempt = 0; ; attempt++) {
    try {
      await db.transactWrite(ops);
      break;
    } catch (err) {
      // The row was busy. The transaction is conditional on the status we read,
      // so replaying it is safe: it either lands or turns into the case below.
      if (err instanceof TransactionConflictError && attempt < MAX_LIFECYCLE_RETRIES) {
        await sleep(RETRY_BASE_MS * 2 ** attempt);
        continue;
      }
      // Always throws, or returns the replay outcome when someone else already
      // made this transition for us.
      return await explainFailure(db, input, err);
    }
  }

  const updated: Claim = {
    ...claim,
    status: input.to,
    ...(proofKey ? { proofKey, deliveredAt: ts } : {}),
    ...(input.to === 'CONFIRMED' ? { confirmedAt: ts } : {}),
  };
  const updatedRequest: Request =
    input.to === 'CONFIRMED'
      ? { ...request, confirmedQty: request.confirmedQty + claim.qty }
      : request;

  const names = await loadNames(db, claim, request);
  const entry = activityFor(input.to, names, claim.qty);
  if (entry) {
    await writeActivity(deps, entry.text, entry.type, claim.lab === true);
  }

  return { claim: updated, request: updatedRequest, replay: false };
}
