import { ulid } from 'ulid';
import type { IdGen } from '../../ports/id-gen.js';

export const ulidIdGen: IdGen = { next: () => ulid() };

/** Deterministic ids for tests: seq-000001, seq-000002, ... */
export class SequentialIdGen implements IdGen {
  private n = 0;
  constructor(private readonly prefix = 'seq') {}
  next(): string {
    this.n += 1;
    return `${this.prefix}-${String(this.n).padStart(6, '0')}`;
  }
}
