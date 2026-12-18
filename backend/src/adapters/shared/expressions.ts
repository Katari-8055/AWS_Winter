/**
 * Compiles the Db port's closed condition/mutation types into DynamoDB expressions.
 *
 * Every attribute name goes through a placeholder, so reserved words such as
 * `status`, `name` and `ttl` are safe without a special case.
 */

import type { Condition, Mutation } from '../../ports/db.js';

export class ExpressionBuilder {
  readonly names: Record<string, string> = {};
  readonly values: Record<string, unknown> = {};
  private n = 0;

  name(path: string): string {
    const placeholder = `#n${this.n++}`;
    this.names[placeholder] = path;
    return placeholder;
  }

  value(v: unknown): string {
    const placeholder = `:v${this.n++}`;
    this.values[placeholder] = v;
    return placeholder;
  }

  condition(c: Condition): string {
    switch (c.op) {
      case 'attributeNotExists':
        return `attribute_not_exists(${this.name(c.path)})`;
      case 'attributeExists':
        return `attribute_exists(${this.name(c.path)})`;
      case 'eq':
        return `${this.name(c.path)} = ${this.value(c.value)}`;
      case 'ne':
        return `${this.name(c.path)} <> ${this.value(c.value)}`;
      case 'gte':
        return `${this.name(c.path)} >= ${this.value(c.value)}`;
      case 'lte':
        return `${this.name(c.path)} <= ${this.value(c.value)}`;
      case 'lt':
        return `${this.name(c.path)} < ${this.value(c.value)}`;
      case 'gt':
        return `${this.name(c.path)} > ${this.value(c.value)}`;
      case 'and':
        return `(${c.conditions.map((x) => this.condition(x)).join(' AND ')})`;
      case 'or':
        return `(${c.conditions.map((x) => this.condition(x)).join(' OR ')})`;
    }
  }

  /** Builds SET / ADD / REMOVE clauses. Never SET and ADD the same attribute. */
  update(m: Mutation): string {
    const clauses: string[] = [];

    const setEntries = Object.entries(m.set ?? {});
    if (setEntries.length > 0) {
      clauses.push(
        'SET ' + setEntries.map(([k, v]) => `${this.name(k)} = ${this.value(v)}`).join(', '),
      );
    }

    const addEntries = Object.entries(m.add ?? {});
    if (addEntries.length > 0) {
      clauses.push(
        'ADD ' + addEntries.map(([k, v]) => `${this.name(k)} ${this.value(v)}`).join(', '),
      );
    }

    const removePaths = m.remove ?? [];
    if (removePaths.length > 0) {
      clauses.push('REMOVE ' + removePaths.map((k) => this.name(k)).join(', '));
    }

    if (clauses.length === 0) {
      throw new Error('update() needs at least one of set, add or remove');
    }
    return clauses.join(' ');
  }

  /** Only include the maps when non-empty; DynamoDB rejects empty ones. */
  attrNames(): Record<string, string> | undefined {
    return Object.keys(this.names).length > 0 ? this.names : undefined;
  }

  attrValues(): Record<string, unknown> | undefined {
    return Object.keys(this.values).length > 0 ? this.values : undefined;
  }
}
