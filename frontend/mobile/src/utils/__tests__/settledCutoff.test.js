import { findSettledCutoffIndex } from '../splitFeed';

const HET = 'het-id';
const RAJ = 'raj-id';
const target = { individualBalanceId: 'p1' };

/** A group split of `amount` paid by `payerId`, shared equally by Het and Raj. */
function split(id, amount, payerId, overrides = {}) {
  return {
    itemType: 'split_expense',
    id,
    splitExpense: {
      id,
      groupId: 'g1',
      amount,
      payers: [{ payerUserId: payerId, amount }],
      participants: [
        { participantUserId: HET, amount: amount / 2 },
        { participantUserId: RAJ, amount: amount / 2 },
      ],
      ...overrides,
    },
  };
}

function settlement(id, payerId, payeeId, amount, overrides = {}) {
  return {
    itemType: 'settlement',
    id,
    settlement: {
      id,
      groupId: 'g1',
      payer: { userId: payerId, name: payerId },
      payee: { userId: payeeId, name: payeeId },
      amount,
      ...overrides,
    },
  };
}

describe('findSettledCutoffIndex', () => {
  it('collapses the settlement that zeroed the balance and everything older', () => {
    // Newest first: Het lent 50 after Raj paid back 30 for an older 60 bill.
    const items = [
      split('s3', 100, HET),
      settlement('st1', RAJ, HET, 30),
      split('s1', 60, HET),
    ];
    expect(findSettledCutoffIndex(items, target, HET, 50)).toBe(1);
  });

  it('collapses everything when the viewer is settled up now', () => {
    const items = [settlement('st1', RAJ, HET, 30), split('s1', 60, HET)];
    expect(findSettledCutoffIndex(items, target, HET, 0)).toBe(0);
  });

  it('collapses nothing when the balance was never zero in the loaded items', () => {
    const items = [split('s2', 100, HET), split('s1', 60, HET)];
    expect(findSettledCutoffIndex(items, target, HET, 80)).toBe(-1);
  });

  it('ignores tombstones, which move no balance', () => {
    const items = [
      split('s3', 100, HET),
      split('s2', 40, RAJ, { deletedAt: '2026-11-20T10:00:00Z' }),
      split('s1', 60, HET),
    ];
    expect(findSettledCutoffIndex(items, target, HET, 80)).toBe(-1);
    expect(findSettledCutoffIndex(items, target, HET, 50)).toBe(1);
  });

  it('stops at a legacy settlement, whose direction is unknown', () => {
    const items = [split('s2', 100, HET), settlement('st1', null, null, 30, { payer: null }), split('s1', 60, HET)];
    expect(findSettledCutoffIndex(items, target, HET, 20)).toBe(-1);
  });

  it('never collapses a group feed', () => {
    const items = [settlement('st1', RAJ, HET, 30), split('s1', 60, HET)];
    expect(findSettledCutoffIndex(items, { groupId: 'g1' }, HET, 0)).toBe(-1);
  });

  it('collapses nothing without a known balance or viewer', () => {
    const items = [split('s1', 60, HET)];
    expect(findSettledCutoffIndex(items, target, HET, null)).toBe(-1);
    expect(findSettledCutoffIndex(items, target, null, 0)).toBe(-1);
  });
});
