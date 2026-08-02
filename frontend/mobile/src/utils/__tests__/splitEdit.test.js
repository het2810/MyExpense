/**
 * docs/decisions/0028-split-expense-edit-delete-feeds-and-balance-copy.md
 * §4.2/§4.3 (deltas, using the ADR's worked examples), §5.2 (personal
 * transaction follow), §6.2 (update body), §11.4/§11.5 (permission, prefill).
 */
import {
  applySplitEditToPersonalTransaction,
  buildEditRoster,
  buildSplitConfigFromSplitExpense,
  buildSplitExpenseUpdateRequest,
  canEditSplitExpense,
  computeSplitBalanceDeltas,
  findLinkedTransaction,
  projectSplitExpenseEdit,
} from '../splitEdit';

const HET = 'het-id';
const RAJ = 'raj-id';
const AMIT = 'amit-id';
const identity = { userId: HET, fullName: 'Het Shah', initials: 'HS' };

const group = {
  id: 'g1',
  name: 'Trip',
  members: [
    { userId: HET, invitedContactId: null, name: 'Het Shah' },
    { userId: RAJ, invitedContactId: null, name: 'Raj Mehta' },
    { userId: AMIT, invitedContactId: null, name: 'Amit Kumar' },
  ],
};

function groupDinner() {
  return {
    id: 's1',
    splitMode: 'group',
    groupId: 'g1',
    title: 'Dinner',
    amount: 900,
    splitDate: '2026-11-04',
    splitMethod: 'equally',
    categoryId: 'cat-food',
    categoryName: 'Food',
    categoryGlyph: 'F',
    createdByUserId: HET,
    payers: [{ payerUserId: HET, payerContactId: null, name: 'Het Shah', amount: 900 }],
    participants: [
      { participantUserId: HET, participantContactId: null, amount: 300 },
      { participantUserId: RAJ, participantContactId: null, amount: 300 },
      { participantUserId: AMIT, participantContactId: null, amount: 300 },
    ],
    counterparts: [],
  };
}

function individualDinner() {
  return {
    id: 's2',
    splitMode: 'individual',
    title: 'Dinner',
    amount: 900,
    splitDate: '2026-11-04',
    splitMethod: 'percentage',
    categoryId: 'cat-food',
    createdByUserId: HET,
    createdByName: 'Het Shah',
    payers: [{ payerUserId: RAJ, payerContactId: null, name: 'Raj Mehta', amount: 900 }],
    participants: [
      { participantUserId: HET, participantContactId: null, amount: 300 },
      { participantUserId: RAJ, participantContactId: null, amount: 300 },
      { participantUserId: null, participantContactId: 'c-amit', amount: 300 },
    ],
    counterparts: [
      { individualBalanceId: 'p-raj', counterpartUserId: RAJ, counterpartContactId: null, name: 'Raj Mehta', netAmount: 600 },
      { individualBalanceId: 'p-amit', counterpartUserId: null, counterpartContactId: 'c-amit', name: 'Amit Kumar', netAmount: -300 },
    ],
  };
}

describe('canEditSplitExpense (§11.4, Project Owner 2026-11-29)', () => {
  it('anyone involved may edit a live split; a tombstone, nobody', () => {
    expect(canEditSplitExpense(groupDinner())).toBe(true);
    expect(canEditSplitExpense(individualDinner())).toBe(true);
    expect(canEditSplitExpense({ ...individualDinner(), deletedAt: 'x' })).toBe(false);
    expect(canEditSplitExpense({ ...groupDinner(), deletedAt: 'x' })).toBe(false);
    expect(canEditSplitExpense(null)).toBe(false);
  });
});

describe('buildEditRoster for a counterpart editing an individual split', () => {
  const rajIdentity = { userId: RAJ, fullName: 'Raj Mehta', initials: 'RM' };

  it('is the viewer, the creator by user id, and the other counterparts', () => {
    const roster = buildEditRoster({ splitExpense: individualDinner(), identity: rajIdentity });
    expect(roster.map((entry) => entry.participantId)).toEqual(['self', `user:${HET}`, 'contact:c-amit']);
    expect(roster[1]).toMatchObject({ participantUserId: HET, participantContactId: null, name: 'Het Shah' });
  });

  it("sends identities the server normalises against the creator's audience", () => {
    const split = individualDinner();
    const roster = buildEditRoster({ splitExpense: split, identity: rajIdentity });
    const splitConfig = buildSplitConfigFromSplitExpense(split, RAJ, roster);
    const body = buildSplitExpenseUpdateRequest(
      { title: 'Dinner', categoryId: 'cat-food', splitDate: '2026-11-04', amount: 900, splitConfig, participants: roster },
      split,
    );
    const ids = body.participants.map((entry) => [entry.participantUserId ?? null, entry.participantContactId ?? null]);
    expect(ids).toEqual(expect.arrayContaining([[RAJ, null], [HET, null], [null, 'c-amit']]));
  });
});

describe('prefill (§11.5)', () => {
  it('group: roster from the group, equally reopens on Equally', () => {
    const roster = buildEditRoster({ splitExpense: groupDinner(), group, identity });
    const config = buildSplitConfigFromSplitExpense(groupDinner(), HET, roster);
    expect(config.method).toBe('equally');
    expect(config.paidById).toBe('self');
    expect(config.payers).toBeNull();
    expect(config.participantAmounts.map((entry) => [entry.participantId, entry.amount])).toEqual([
      ['self', 300],
      [`user:${RAJ}`, 300],
      [`user:${AMIT}`, 300],
    ]);
  });

  it('individual: roster from counterparts, percentage reopens on Unequally', () => {
    const roster = buildEditRoster({ splitExpense: individualDinner(), identity });
    expect(roster.map((entry) => entry.participantId)).toEqual(['self', `user:${RAJ}`, 'contact:c-amit']);
    const config = buildSplitConfigFromSplitExpense(individualDinner(), HET, roster);
    expect(config.method).toBe('unequally');
    expect(config.paidById).toBe(`user:${RAJ}`);
  });

  it('multi-payer reopens with the payer list', () => {
    const split = {
      ...groupDinner(),
      payers: [
        { payerUserId: HET, amount: 600 },
        { payerUserId: RAJ, amount: 300 },
      ],
    };
    const roster = buildEditRoster({ splitExpense: split, group, identity });
    const config = buildSplitConfigFromSplitExpense(split, HET, roster);
    expect(config.paidById).toBeNull();
    expect(config.payers).toEqual([
      { participantId: 'self', amount: 600 },
      { participantId: `user:${RAJ}`, amount: 300 },
    ]);
  });
});

describe('buildSplitExpenseUpdateRequest (§6.2)', () => {
  it('sends only editable fields and omits an unchanged category', () => {
    const split = individualDinner();
    const roster = buildEditRoster({ splitExpense: split, identity });
    const splitConfig = buildSplitConfigFromSplitExpense(split, HET, roster);
    const body = buildSplitExpenseUpdateRequest(
      { title: 'Dinner 2', categoryId: 'cat-food', splitDate: '2026-11-05', amount: 900, splitConfig, participants: roster },
      split,
    );
    expect(Object.keys(body).sort()).toEqual(
      ['amount', 'paidByContactId', 'paidByUserId', 'participants', 'splitDate', 'splitMethod', 'title'].sort(),
    );
    expect(body.paidByUserId).toBe(RAJ);
    expect(body.participants).toEqual([
      { participantUserId: HET, participantContactId: null, amount: 300 },
      { participantUserId: RAJ, participantContactId: null, amount: 300 },
      { participantUserId: null, participantContactId: 'c-amit', amount: 300 },
    ]);
  });

  it('keeps a changed category', () => {
    const split = groupDinner();
    const roster = buildEditRoster({ splitExpense: split, group, identity });
    const splitConfig = buildSplitConfigFromSplitExpense(split, HET, roster);
    const body = buildSplitExpenseUpdateRequest(
      { title: 'Dinner', categoryId: 'cat-new', splitDate: '2026-11-04', amount: 900, splitConfig, participants: roster },
      split,
    );
    expect(body.categoryId).toBe('cat-new');
    expect(body).not.toHaveProperty('groupId');
    expect(body).not.toHaveProperty('splitMode');
    expect(body).not.toHaveProperty('addToPersonalExpenses');
  });
});

describe('computeSplitBalanceDeltas (ADR 0028 §4.2/§4.3 worked examples)', () => {
  it('group edit: Het -100, Raj +200, Amit -100', () => {
    const before = groupDinner();
    const after = {
      ...before,
      amount: 1200,
      payers: [
        { payerUserId: HET, amount: 900 },
        { payerUserId: RAJ, amount: 300 },
      ],
      participants: [
        { participantUserId: HET, amount: 400 },
        { participantUserId: RAJ, amount: 400 },
        { participantUserId: AMIT, amount: 400 },
      ],
    };
    const deltas = computeSplitBalanceDeltas(before, after, HET);
    expect(deltas.memberDeltas).toEqual({ [`u:${HET}`]: -100, [`u:${RAJ}`]: 200, [`u:${AMIT}`]: -100 });
    expect(deltas.groupDelta).toBe(-100);
  });

  it('group delete: Het -600, Raj +300, Amit +300', () => {
    const deltas = computeSplitBalanceDeltas(groupDinner(), null, HET);
    expect(deltas.memberDeltas).toEqual({ [`u:${HET}`]: -600, [`u:${RAJ}`]: 300, [`u:${AMIT}`]: 300 });
  });

  it('individual edit to "Het paid all": Het<->Raj moves by +900 for Het, Het<->Amit by 0', () => {
    const before = individualDinner();
    const roster = buildEditRoster({ splitExpense: before, identity });
    const after = projectSplitExpenseEdit(
      before,
      {
        title: 'Dinner',
        splitDate: '2026-11-04',
        amount: 900,
        splitMethod: 'equally',
        paidByUserId: HET,
        paidByContactId: null,
        participants: before.participants,
      },
      roster,
    );
    expect(after.counterparts.map((entry) => entry.netAmount)).toEqual([-300, -300]);
    // Before: Het owes Raj 600 (-600 for Het). After: Raj owes Het 300 (+300).
    expect(computeSplitBalanceDeltas(before, after, HET).pairDeltas).toEqual([
      { individualBalanceId: 'p-raj', delta: 900 },
    ]);
  });

  it('individual delete returns both pairs to their pre-split values', () => {
    expect(computeSplitBalanceDeltas(individualDinner(), null, HET).pairDeltas).toEqual([
      { individualBalanceId: 'p-raj', delta: 600 },
      { individualBalanceId: 'p-amit', delta: -300 },
    ]);
  });
});

describe('applySplitEditToPersonalTransaction (§5.2/§5.3)', () => {
  const transaction = {
    id: 't1',
    title: 'Dinner',
    txnDate: '2026-11-04',
    categoryId: 'cat-food',
    amount: 300,
    paymentMode: null,
  };

  it('follows every field that still equals the old split', () => {
    const after = { ...groupDinner(), title: 'Supper', splitDate: '2026-11-05', participants: [{ participantUserId: HET, amount: 400 }] };
    const { transaction: next, isRemoved } = applySplitEditToPersonalTransaction(transaction, groupDinner(), after);
    expect(isRemoved).toBe(false);
    expect(next).toMatchObject({ title: 'Supper', txnDate: '2026-11-05', amount: 400 });
  });

  it('leaves diverged fields and a "multiple" amount alone (ADR 0029 §6.5)', () => {
    const edited = {
      ...transaction,
      title: 'My dinner',
      paymentMode: 'multiple',
      paymentAllocations: [
        { paymentMode: 'cash', paymentMethodId: null, paymentMethodName: null, amount: 100 },
        { paymentMode: 'online', paymentMethodId: null, paymentMethodName: null, amount: 200 },
      ],
    };
    const after = { ...groupDinner(), title: 'Supper', participants: [{ participantUserId: HET, amount: 400 }] };
    const { transaction: next } = applySplitEditToPersonalTransaction(edited, groupDinner(), after);
    expect(next.title).toBe('My dinner');
    expect(next.amount).toBe(300);
  });

  it('a single custom-method row still follows the amount', () => {
    const custom = { ...transaction, paymentMode: 'custom', paymentMethodId: 'pm-1', paymentMethodName: 'Card' };
    const after = { ...groupDinner(), participants: [{ participantUserId: HET, amount: 400 }] };
    expect(applySplitEditToPersonalTransaction(custom, groupDinner(), after).transaction.amount).toBe(400);
  });

  it('a share that drops to zero removes the row; a delete always does', () => {
    const after = { ...groupDinner(), participants: [{ participantUserId: RAJ, amount: 900 }] };
    expect(applySplitEditToPersonalTransaction(transaction, groupDinner(), after).isRemoved).toBe(true);
    expect(applySplitEditToPersonalTransaction(transaction, groupDinner(), null).isRemoved).toBe(true);
  });
});

/**
 * docs/decisions/0030-auto-add-split-shares-setting.md §5.2/§11.2 — the follow
 * generalised from "the creator's row" to "a linked row and its owner".
 */
describe('applySplitEditToPersonalTransaction with an owner (ADR 0030 §11.2)', () => {
  // Raj's auto-added share of Het's group split: Raj's own category, not Het's.
  const memberRow = {
    id: 't-raj',
    title: 'Dinner',
    txnDate: '2026-11-04',
    categoryId: 'raj-cat-food',
    categoryName: 'Food',
    amount: 300,
    paymentMode: 'cash',
    splitExpenseId: 's1',
  };
  const creatorRow = {
    id: 't1',
    title: 'Dinner',
    txnDate: '2026-11-04',
    categoryId: 'cat-food',
    categoryName: 'Food',
    amount: 300,
    paymentMode: 'cash',
    splitExpenseId: 's1',
  };

  function recategorisedEdit(participants) {
    return {
      ...groupDinner(),
      title: 'Supper',
      splitDate: '2026-11-05',
      categoryId: 'cat-travel',
      categoryName: 'Travel',
      categoryGlyph: 'T',
      participants,
    };
  }

  it("a member's row follows title, date and the member's own share", () => {
    const after = recategorisedEdit([
      { participantUserId: HET, amount: 200 },
      { participantUserId: RAJ, amount: 500 },
      { participantUserId: AMIT, amount: 200 },
    ]);
    const { transaction: next, isRemoved } = applySplitEditToPersonalTransaction(
      memberRow,
      groupDinner(),
      after,
      RAJ,
    );
    expect(isRemoved).toBe(false);
    expect(next).toMatchObject({ title: 'Supper', txnDate: '2026-11-05', amount: 500 });
  });

  it("a member's category never follows, even when it happens to equal the split's", () => {
    const after = recategorisedEdit(groupDinner().participants);
    const sameIdRow = { ...memberRow, categoryId: 'cat-food' };
    const { transaction: next } = applySplitEditToPersonalTransaction(sameIdRow, groupDinner(), after, RAJ);
    expect(next.categoryId).toBe('cat-food');
    expect(next.categoryName).toBe('Food');
    const { transaction: own } = applySplitEditToPersonalTransaction(memberRow, groupDinner(), after, RAJ);
    expect(own.categoryId).toBe('raj-cat-food');
  });

  it("a member's amount follows only while it equals the member's old share", () => {
    const after = recategorisedEdit([
      { participantUserId: HET, amount: 300 },
      { participantUserId: RAJ, amount: 450 },
      { participantUserId: AMIT, amount: 150 },
    ]);
    const edited = { ...memberRow, amount: 250 };
    expect(applySplitEditToPersonalTransaction(edited, groupDinner(), after, RAJ).transaction.amount).toBe(250);
  });

  it("a member's 'multiple' row never follows the amount", () => {
    const after = recategorisedEdit([
      { participantUserId: HET, amount: 300 },
      { participantUserId: RAJ, amount: 450 },
      { participantUserId: AMIT, amount: 150 },
    ]);
    const multiple = { ...memberRow, paymentMode: 'multiple' };
    expect(applySplitEditToPersonalTransaction(multiple, groupDinner(), after, RAJ).transaction.amount).toBe(300);
  });

  it("a member removed from the split (share 0) loses a following row; a delete removes it", () => {
    const after = recategorisedEdit([
      { participantUserId: HET, amount: 450 },
      { participantUserId: AMIT, amount: 450 },
    ]);
    expect(applySplitEditToPersonalTransaction(memberRow, groupDinner(), after, RAJ).isRemoved).toBe(true);
    expect(applySplitEditToPersonalTransaction(memberRow, groupDinner(), null, RAJ).isRemoved).toBe(true);
  });

  it("the creator's row is unchanged: share and category both follow", () => {
    const after = recategorisedEdit([
      { participantUserId: HET, amount: 400 },
      { participantUserId: RAJ, amount: 250 },
      { participantUserId: AMIT, amount: 250 },
    ]);
    const { transaction: next } = applySplitEditToPersonalTransaction(creatorRow, groupDinner(), after, HET);
    expect(next).toMatchObject({
      title: 'Supper',
      txnDate: '2026-11-05',
      amount: 400,
      categoryId: 'cat-travel',
      categoryName: 'Travel',
    });
  });

  it('omitting the owner means the creator (callers written before ADR 0030)', () => {
    const after = recategorisedEdit([
      { participantUserId: HET, amount: 400 },
      { participantUserId: RAJ, amount: 250 },
      { participantUserId: AMIT, amount: 250 },
    ]);
    expect(applySplitEditToPersonalTransaction(creatorRow, groupDinner(), after)).toEqual(
      applySplitEditToPersonalTransaction(creatorRow, groupDinner(), after, HET),
    );
  });
});

describe('findLinkedTransaction (ADR 0030 §11.2)', () => {
  const rows = [
    { id: 't0', splitExpenseId: null },
    { id: 't1', splitExpenseId: 's1' },
    { id: 't2', splitExpenseId: 's2' },
  ];

  it('returns the cached row linked to the split', () => {
    expect(findLinkedTransaction(rows, 's2')?.id).toBe('t2');
  });

  it('returns null when nothing is linked, or the inputs are missing', () => {
    expect(findLinkedTransaction(rows, 's9')).toBeNull();
    expect(findLinkedTransaction(rows, null)).toBeNull();
    expect(findLinkedTransaction(undefined, 's1')).toBeNull();
  });
});
