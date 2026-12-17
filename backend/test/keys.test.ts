import { describe, expect, it } from 'vitest';
import * as k from '../src/core/keys.js';

describe('key builders round-trip', () => {
  it('org', () => {
    const key = k.orgKey('centre-north');
    expect(key).toEqual({ PK: 'ORG#centre-north', SK: 'PROFILE' });
    expect(k.parseOrgKey(key)).toEqual({ orgId: 'centre-north' });
  });

  it('user, with an opaque Cognito-style id', () => {
    const sub = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
    const key = k.userKey(sub);
    expect(k.parseUserKey(key)).toEqual({ userId: sub });
  });

  it('catalog item', () => {
    const key = k.catalogItemKey('JACKET-L');
    expect(key).toEqual({ PK: 'CATALOG', SK: 'ITEM#JACKET-L' });
    expect(k.parseCatalogItemKey(key)).toEqual({ itemId: 'JACKET-L' });
  });

  it('stock', () => {
    const key = k.stockKey('centre-north', 'BLANKET');
    expect(key).toEqual({ PK: 'ORG#centre-north', SK: 'STOCK#BLANKET' });
    expect(k.parseStockKey(key)).toEqual({ centreId: 'centre-north', itemId: 'BLANKET' });
  });

  it('request', () => {
    const key = k.requestKey('req-a-blanket');
    expect(key).toEqual({ PK: 'REQ#req-a-blanket', SK: 'META' });
    expect(k.parseRequestKey(key)).toEqual({ reqId: 'req-a-blanket' });
  });

  it('claim', () => {
    const key = k.claimKey('claim-1');
    expect(key).toEqual({ PK: 'CLAIM#claim-1', SK: 'META' });
    expect(k.parseClaimKey(key)).toEqual({ claimId: 'claim-1' });
  });

  it('ledger, three segments in the sort key', () => {
    const ts = '2026-12-01T00:00:00.000Z';
    const key = k.ledgerKey('centre-north', ts, '01JABC');
    expect(key).toEqual({ PK: 'ORG#centre-north', SK: `LEDGER#${ts}#01JABC` });
    expect(k.parseLedgerKey(key)).toEqual({ centreId: 'centre-north', ts, ledgerId: '01JABC' });
  });

  it('notification', () => {
    const ts = '2026-12-16T10:00:00.000Z';
    const key = k.notifKey('vol-demo', ts, 'n1');
    expect(k.parseNotifKey(key)).toEqual({ userId: 'vol-demo', ts, notifId: 'n1' });
  });

  it('activity', () => {
    const ts = '2026-12-16T10:00:00.000Z';
    const key = k.activityKey(ts, 'a1');
    expect(key).toEqual({ PK: 'ACTIVITY', SK: `${ts}#a1` });
    expect(k.parseActivityKey(key)).toEqual({ ts, activityId: 'a1' });
  });

  it('area and stats', () => {
    expect(k.parseAreaKey(k.areaKey('Okhla'))).toEqual({ area: 'Okhla' });
    expect(k.statsKey()).toEqual({ PK: 'STATS', SK: 'GLOBAL' });
  });
});

describe('index key builders', () => {
  it('orgs are listable by type', () => {
    expect(k.orgGsi2('shelter', 'Okhla', 'shelter-a')).toEqual({
      GSI2PK: 'ORG_shelter',
      GSI2SK: 'Okhla#shelter-a',
    });
    expect(k.orgsOfTypePartition('centre')).toBe('ORG_centre');
  });

  it('stock is listable by item', () => {
    expect(k.stockGsi1('BLANKET', 'centre-north')).toEqual({
      GSI1PK: 'ITEM#BLANKET',
      GSI1SK: 'CENTRE#centre-north',
    });
  });

  it('requests index by shelter and globally', () => {
    const at = '2026-12-16T10:00:00.000Z';
    expect(k.requestGsi1('shelter-a', at, 'r1').GSI1PK).toBe('SHELTER#shelter-a');
    expect(k.requestGsi2(at, 'r1')).toEqual({ GSI2PK: 'REQ_ALL', GSI2SK: `${at}#r1` });
  });

  it('claims index by volunteer, request and centre', () => {
    const at = '2026-12-16T10:00:00.000Z';
    expect(k.claimGsi1('vol-demo', at, 'c1').GSI1PK).toBe('VOL#vol-demo');
    expect(k.claimGsi2('req-a', at, 'c1').GSI2PK).toBe('REQ#req-a');
    expect(k.claimGsi4('centre-north', at, 'c1').GSI4PK).toBe('CENTRE#centre-north');
  });

  it('the open-claim index is keyed by expiry so the sweep is a range query', () => {
    const expires = '2026-12-16T12:00:00.000Z';
    expect(k.claimGsi3Open(expires, 'c1')).toEqual({
      GSI3PK: 'OPEN_CLAIM',
      GSI3SK: `${expires}#c1`,
    });
  });

  it('ledger rows index by the claim they belong to', () => {
    const ts = '2026-12-16T10:00:00.000Z';
    expect(k.ledgerGsi4('claim-1', ts, 'l1').GSI4PK).toBe('REF#claim-1');
    expect(k.ledgerRefPartition('claim-1')).toBe('REF#claim-1');
  });
});

describe('key segments are validated', () => {
  it('rejects an id containing the delimiter, which would make keys ambiguous', () => {
    expect(() => k.orgKey('bad#id')).toThrow(k.KeyFormatError);
    expect(() => k.stockKey('centre', 'BLANKET#X')).toThrow(k.KeyFormatError);
  });

  it('rejects an empty id', () => {
    expect(() => k.userKey('')).toThrow(k.KeyFormatError);
  });

  it('rejects a key of the wrong shape when parsing', () => {
    expect(() => k.parseOrgKey({ PK: 'USER#x', SK: 'PROFILE' })).toThrow(k.KeyFormatError);
    expect(() => k.parseLedgerKey({ PK: 'ORG#c', SK: 'LEDGER#only-two' })).toThrow(
      k.KeyFormatError,
    );
  });
});
