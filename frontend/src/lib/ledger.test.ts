/**
 * The running balance.
 *
 * The test that matters is the last one: the balance this client computes from
 * the deltas must agree with the one the server computed from the same deltas.
 * Two independent readings of an immutable log should never disagree, and if
 * they do, one of them has a bug worth finding before a judge does.
 */

import { describe, expect, it } from 'vitest';
import { byItem, withRunningBalance } from './ledger.js';
import type { LedgerRow } from '../api/types.js';

function row(overrides: Partial<LedgerRow> & { ledgerId: string; ts: string }): LedgerRow {
  return {
    centreId: 'centre-north',
    itemId: 'BLANKET',
    deltaAvailable: 0,
    deltaReserved: 0,
    reason: 'ADJUSTMENT',
    refId: 'ref',
    ...overrides,
  };
}

describe('withRunningBalance', () => {
  it('walks the deltas oldest-first and returns newest-first', () => {
    const rows: LedgerRow[] = [
      row({
        ledgerId: 'l3',
        ts: '2026-12-16T12:00:00.000Z',
        deltaAvailable: -10,
        deltaReserved: 10,
        reason: 'CLAIMED',
      }),
      row({
        ledgerId: 'l2',
        ts: '2026-12-16T11:00:00.000Z',
        deltaAvailable: 20,
        reason: 'DONATION',
      }),
      row({
        ledgerId: 'l1',
        ts: '2026-12-16T10:00:00.000Z',
        deltaAvailable: 40,
        reason: 'DONATION',
      }),
    ];

    const entries = withRunningBalance(rows);

    expect(entries.map((e) => e.ledgerId)).toEqual(['l3', 'l2', 'l1']);
    expect(entries.map((e) => e.availableAfter)).toEqual([50, 60, 40]);
    expect(entries.map((e) => e.reservedAfter)).toEqual([10, 0, 0]);
  });

  it('follows a full claim, pickup and expiry cycle per AGENTS.md rule 7', () => {
    const entries = withRunningBalance([
      row({
        ledgerId: 'l1',
        ts: '2026-12-16T10:00:00.000Z',
        deltaAvailable: 60,
        reason: 'DONATION',
      }),
      // claim: available -q, reserved +q
      row({
        ledgerId: 'l2',
        ts: '2026-12-16T11:00:00.000Z',
        deltaAvailable: -20,
        deltaReserved: 20,
        reason: 'CLAIMED',
      }),
      // pickup: reserved -q, available unchanged
      row({ ledgerId: 'l3', ts: '2026-12-16T11:30:00.000Z', deltaReserved: -20, reason: 'PICKUP' }),
      // a second claim that then expires: available +q, reserved -q
      row({
        ledgerId: 'l4',
        ts: '2026-12-16T12:00:00.000Z',
        deltaAvailable: -5,
        deltaReserved: 5,
        reason: 'CLAIMED',
      }),
      row({
        ledgerId: 'l5',
        ts: '2026-12-16T12:15:00.000Z',
        deltaAvailable: 5,
        deltaReserved: -5,
        reason: 'EXPIRY',
      }),
    ]);

    const newest = entries[0];
    // 60 donated, 20 collected and gone, 5 claimed then returned.
    expect(newest?.availableAfter).toBe(40);
    // Nothing is spoken for any more.
    expect(newest?.reservedAfter).toBe(0);
  });

  it('breaks a timestamp tie with the ULID, so the order is the write order', () => {
    const entries = withRunningBalance([
      row({
        ledgerId: '01B',
        ts: '2026-12-16T10:00:00.000Z',
        deltaAvailable: -5,
        deltaReserved: 5,
      }),
      row({ ledgerId: '01A', ts: '2026-12-16T10:00:00.000Z', deltaAvailable: 10 }),
    ]);

    expect(entries.map((e) => e.ledgerId)).toEqual(['01B', '01A']);
    expect(entries.map((e) => e.availableAfter)).toEqual([5, 10]);
  });

  it('handles an empty ledger without inventing a row', () => {
    expect(withRunningBalance([])).toEqual([]);
  });

  it('keeps each item on its own balance', () => {
    const groups = byItem([
      row({
        ledgerId: 'b1',
        ts: '2026-12-16T10:00:00.000Z',
        deltaAvailable: 60,
        itemId: 'BLANKET',
      }),
      row({ ledgerId: 's1', ts: '2026-12-16T10:05:00.000Z', deltaAvailable: 12, itemId: 'SOCKS' }),
      row({
        ledgerId: 'b2',
        ts: '2026-12-16T11:00:00.000Z',
        deltaAvailable: -20,
        deltaReserved: 20,
        itemId: 'BLANKET',
      }),
    ]);

    expect([...groups.keys()].sort()).toEqual(['BLANKET', 'SOCKS']);
    expect(groups.get('BLANKET')?.[0]?.availableAfter).toBe(40);
    // A blanket claim must not move the sock balance.
    expect(groups.get('SOCKS')?.[0]?.availableAfter).toBe(12);
  });

  it('agrees with the server on a single-item ledger', () => {
    // Shaped like a real GET /centre/ledger page: newest first, each row
    // carrying the server's own runningAvailable.
    const serverRows: LedgerRow[] = [
      row({
        ledgerId: 'l4',
        ts: '2026-12-16T12:15:00.000Z',
        deltaAvailable: 5,
        deltaReserved: -5,
        reason: 'EXPIRY',
        runningAvailable: 45,
      }),
      row({
        ledgerId: 'l3',
        ts: '2026-12-16T12:00:00.000Z',
        deltaAvailable: -5,
        deltaReserved: 5,
        reason: 'CLAIMED',
        runningAvailable: 40,
      }),
      row({
        ledgerId: 'l2',
        ts: '2026-12-16T11:00:00.000Z',
        deltaAvailable: -15,
        deltaReserved: 15,
        reason: 'CLAIMED',
        runningAvailable: 45,
      }),
      row({
        ledgerId: 'l1',
        ts: '2026-12-16T10:00:00.000Z',
        deltaAvailable: 60,
        reason: 'DONATION',
        runningAvailable: 60,
      }),
    ];

    for (const entry of withRunningBalance(serverRows)) {
      expect(entry.availableAfter, `row ${entry.ledgerId}`).toBe(entry.runningAvailable);
    }
  });

  it('parts company with the server once two items share a ledger', () => {
    /*
     * Not a bug in this helper - a difference worth pinning down. The server
     * walks every row for the centre in one pass, so its figure adds socks to
     * blankets. Per item, which is the only reading that means anything, the
     * blanket balance is 40 while the server's last-row total is 52.
     */
    const mixed: LedgerRow[] = [
      row({
        ledgerId: 'b1',
        ts: '2026-12-16T10:00:00.000Z',
        deltaAvailable: 60,
        itemId: 'BLANKET',
        runningAvailable: 60,
      }),
      row({
        ledgerId: 's1',
        ts: '2026-12-16T10:05:00.000Z',
        deltaAvailable: 12,
        itemId: 'SOCKS',
        runningAvailable: 72,
      }),
      row({
        ledgerId: 'b2',
        ts: '2026-12-16T11:00:00.000Z',
        deltaAvailable: -20,
        deltaReserved: 20,
        itemId: 'BLANKET',
        runningAvailable: 52,
      }),
    ];

    const blankets = byItem(mixed).get('BLANKET');
    expect(blankets?.[0]?.availableAfter).toBe(40);
    expect(blankets?.[0]?.runningAvailable).toBe(52);
  });
});
