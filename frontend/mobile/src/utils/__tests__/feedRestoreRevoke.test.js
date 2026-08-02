import {
  buildFeedRowCopy,
  canRestoreSettlement,
  isFeedItemRestorable,
  isFeedItemRevocable,
  isFeedItemTappable,
} from '../splitFeed';

const HET = 'het-id';
const RAJ = 'raj-id';
const target = { groupId: 'g1' };

function settlementItem(overrides = {}) {
  return {
    itemType: 'settlement',
    id: 'st1',
    settlement: {
      id: 'st1',
      groupId: 'g1',
      payer: { userId: RAJ, contactId: null, name: 'Raj Mehta' },
      payee: { userId: HET, contactId: null, name: 'Het Shah' },
      amount: 500,
      ...overrides,
    },
  };
}

function splitItem(overrides = {}) {
  return {
    itemType: 'split_expense',
    id: 's1',
    splitExpense: {
      id: 's1',
      splitMode: 'group',
      groupId: 'g1',
      title: 'Dinner',
      amount: 900,
      payers: [],
      participants: [],
      ...overrides,
    },
  };
}

describe('revoked settlements (ADR 0031 §4)', () => {
  it('reads as a tombstone naming who revoked it, and is restorable not revocable', () => {
    const item = settlementItem({ deletedAt: '2026-11-29T10:00:00Z', deletedByUserId: RAJ, deletedByName: 'Raj Mehta' });
    const copy = buildFeedRowCopy(item, target, HET);
    expect(copy.subtitle).toBe('Raj M. revoked the settlement');
    expect(copy.statusText).toBe('revoked');
    expect(copy.restoredMarker).toBeNull();
    expect(isFeedItemRestorable(item)).toBe(true);
    expect(isFeedItemRevocable(item)).toBe(false);
  });

  it('a live settlement is revocable', () => {
    expect(isFeedItemRevocable(settlementItem())).toBe(true);
    expect(isFeedItemRestorable(settlementItem())).toBe(false);
  });
});

describe('restored marker (ADR 0031 §5)', () => {
  it('shows "Transaction restored by you" above a live restored split', () => {
    const copy = buildFeedRowCopy(splitItem({ restoredAt: 'x', restoredByUserId: HET, restoredByName: 'Het Shah' }), target, HET);
    expect(copy.restoredMarker).toBe('Transaction restored by you');
  });

  it('names the restorer of a settlement', () => {
    const copy = buildFeedRowCopy(settlementItem({ restoredAt: 'x', restoredByUserId: RAJ, restoredByName: 'Raj Mehta' }), target, HET);
    expect(copy.restoredMarker).toBe('Settlement restored by Raj M.');
  });

  it('hides the marker once the item is deleted again', () => {
    const item = splitItem({ restoredAt: 'x', restoredByUserId: HET, deletedAt: 'y', deletedByUserId: HET });
    expect(buildFeedRowCopy(item, target, HET).restoredMarker).toBeNull();
    expect(isFeedItemTappable(item)).toBe(false);
    expect(isFeedItemRestorable(item)).toBe(true);
  });
});

describe('canRestoreSettlement (ADR 0031 §4 bound)', () => {
  const revoked = {
    id: 'st1',
    individualBalanceId: 'p1',
    deletedAt: 'x',
    payer: { userId: HET, contactId: null, name: 'Het Shah' },
    payee: { userId: RAJ, contactId: null, name: 'Raj Mehta' },
    amount: 12500,
  };

  it('allows a restore while the payer still owes at least the amount', () => {
    expect(canRestoreSettlement(revoked, { me: HET, pairBalance: -12500 })).toBe(true);
    expect(canRestoreSettlement(revoked, { me: RAJ, pairBalance: 12500 })).toBe(true);
  });

  it('refuses once a newer settlement already paid the debt (the double-pay bug)', () => {
    expect(canRestoreSettlement(revoked, { me: HET, pairBalance: 0 })).toBe(false);
    expect(canRestoreSettlement(revoked, { me: HET, pairBalance: -100 })).toBe(false);
    expect(canRestoreSettlement(revoked, { me: RAJ, pairBalance: -12500 })).toBe(false);
  });

  it('group: both payer and payee positions must cover the amount', () => {
    const group = { ...revoked, individualBalanceId: null, groupId: 'g1', amount: 300 };
    const members = (payer, payee) => [
      { userId: HET, invitedContactId: null, balance: payer },
      { userId: RAJ, invitedContactId: null, balance: payee },
    ];
    expect(canRestoreSettlement(group, { me: HET, groupMembers: members(-300, 300) })).toBe(true);
    expect(canRestoreSettlement(group, { me: HET, groupMembers: members(0, 0) })).toBe(false);
  });
});
