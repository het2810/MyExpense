/**
 * Outbox migrator v1 -> v2 —
 * docs/decisions/0029-custom-payment-methods.md §6.2.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { migrateOpV1ToV2 } from '../operations/transactions';
import { recoverOutbox, loadOutbox, getOps, clearOutboxMemory } from '../outbox';
import { storageKeys, OUTBOX_SCHEMA_VERSION } from '../config';

function v1Op(overrides = {}) {
  return {
    v: 1,
    opId: 'op-1',
    type: 'transaction.create',
    entityType: 'transaction',
    entityId: 't-1',
    status: 'pending',
    attempts: 0,
    createdAt: '2026-11-11T10:00:00.000Z',
    ...overrides,
  };
}

beforeEach(async () => {
  await AsyncStorage.clear();
  clearOutboxMemory();
});

describe('migrateOpV1ToV2', () => {
  it('both portions > 0 -> multiple with two allocations, in body and preview row', () => {
    const op = v1Op({
      body: { id: 't-1', amount: 250, paymentMode: 'both', cashAmount: 100, onlineAmount: 150 },
      preview: { label: 'x', row: { id: 't-1', amount: 250, paymentMode: 'both', cashAmount: 100, onlineAmount: 150 } },
    });
    const migrated = migrateOpV1ToV2(op);
    expect(migrated.v).toBe(2);
    expect(migrated.opId).toBe('op-1');
    expect(migrated.body).toEqual({
      id: 't-1',
      amount: 250,
      paymentMode: 'multiple',
      paymentAllocations: [
        { paymentMode: 'cash', amount: 100 },
        { paymentMode: 'online', amount: 150 },
      ],
    });
    expect(migrated.preview.row).toMatchObject({
      paymentMode: 'multiple',
      paymentMethodId: null,
      paymentMethodName: null,
    });
    expect(migrated.preview.row).not.toHaveProperty('cashAmount');
    expect(migrated.preview.row.paymentAllocations).toHaveLength(2);
  });

  it('one portion 0 -> the other single mode', () => {
    const cashZero = migrateOpV1ToV2(v1Op({ body: { paymentMode: 'both', cashAmount: 0, onlineAmount: 250 } }));
    expect(cashZero.body).toEqual({ paymentMode: 'online' });
    const onlineZero = migrateOpV1ToV2(v1Op({ body: { paymentMode: 'both', cashAmount: 250, onlineAmount: 0 } }));
    expect(onlineZero.body).toEqual({ paymentMode: 'cash' });
  });

  it('an update body with portions but no paymentMode is migrated too, mode made explicit', () => {
    const op = v1Op({
      type: 'transaction.update',
      body: { version: 2, amount: 300, cashAmount: 100, onlineAmount: 200 },
      preview: { label: 'x', patch: { version: 2, amount: 300, cashAmount: 100, onlineAmount: 200 } },
    });
    const migrated = migrateOpV1ToV2(op);
    expect(migrated.body).toEqual({
      version: 2,
      amount: 300,
      paymentMode: 'multiple',
      paymentAllocations: [
        { paymentMode: 'cash', amount: 100 },
        { paymentMode: 'online', amount: 200 },
      ],
    });
    expect(migrated.preview.patch.paymentMode).toBe('multiple');
  });

  it('a cash create keeps its body; the dead null portions leave the preview row', () => {
    const op = v1Op({
      body: { id: 't-1', paymentMode: 'cash' },
      preview: { label: 'x', row: { id: 't-1', paymentMode: 'cash', cashAmount: null, onlineAmount: null } },
    });
    const migrated = migrateOpV1ToV2(op);
    expect(migrated.body).toEqual({ id: 't-1', paymentMode: 'cash' });
    expect(migrated.preview.row).toEqual({
      id: 't-1',
      paymentMode: 'cash',
      paymentAllocations: [],
      paymentMethodId: null,
      paymentMethodName: null,
    });
  });

  it('other op types pass through with only v changed', () => {
    const op = v1Op({ type: 'category.create', body: { name: 'Food' } });
    expect(migrateOpV1ToV2(op)).toEqual({ ...op, v: 2 });
  });
});

describe('outbox load migrates and persists v1 ops', () => {
  it('recoverOutbox reports migrated ops', () => {
    const result = recoverOutbox(['op-1'], {
      'op-1': v1Op({ body: { paymentMode: 'both', cashAmount: 1, onlineAmount: 2 } }),
    });
    expect(result.migratedOpIds).toEqual(['op-1']);
    expect(result.opsById['op-1'].v).toBe(OUTBOX_SCHEMA_VERSION);
    expect(result.opsById['op-1'].body.paymentMode).toBe('multiple');
  });

  it('loadOutbox writes the migrated op back before use, keeping the opId', async () => {
    const userId = 'user-1';
    const op = v1Op({ body: { paymentMode: 'both', cashAmount: 0, onlineAmount: 50 } });
    await AsyncStorage.setItem(storageKeys.outboxIndex(userId), JSON.stringify(['op-1']));
    await AsyncStorage.setItem(storageKeys.outboxOp(userId, 'op-1'), JSON.stringify(op));

    await loadOutbox(userId);

    expect(getOps()[0]).toMatchObject({ opId: 'op-1', v: 2, body: { paymentMode: 'online' } });
    const stored = JSON.parse(await AsyncStorage.getItem(storageKeys.outboxOp(userId, 'op-1')));
    expect(stored.v).toBe(2);
    expect(stored.body).toEqual({ paymentMode: 'online' });
  });
});
