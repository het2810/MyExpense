/**
 * docs/decisions/0029-custom-payment-methods.md §7.1/§7.4 — pure payment
 * helpers and the request builders' payment rules.
 */
import {
  getPaymentLabel,
  getReferencedMethodIds,
  getMethodStatus,
  sumPaise,
  validatePaymentMethodName,
  applyPaymentMethodRenameToTransaction,
} from '../paymentMethods';
import {
  buildTransactionCreateRequest,
  buildTransactionUpdateRequest,
} from '../transactionRequests';

const cashAlloc = { paymentMode: 'cash', paymentMethodId: null, paymentMethodName: null, amount: 100 };
const cardAlloc = { paymentMode: 'custom', paymentMethodId: 'pm-card', paymentMethodName: 'Card', amount: 150 };

describe('labels', () => {
  it('reads Cash / Account / name / Multiple, and Cash when absent', () => {
    expect(getPaymentLabel({ paymentMode: 'cash' })).toBe('Cash');
    expect(getPaymentLabel({ paymentMode: 'online' })).toBe('Account');
    expect(getPaymentLabel({ paymentMode: 'custom', paymentMethodName: 'Card' })).toBe('Card');
    expect(getPaymentLabel({ paymentMode: 'multiple' })).toBe('Multiple');
    expect(getPaymentLabel({ paymentMode: null })).toBe('Cash');
  });
});

describe('getReferencedMethodIds (§5.4 S)', () => {
  it('custom -> its id; multiple -> custom allocation ids; built-ins -> none', () => {
    expect(getReferencedMethodIds({ paymentMode: 'custom', paymentMethodId: 'pm-1' })).toEqual(['pm-1']);
    expect(
      getReferencedMethodIds({ paymentMode: 'multiple', paymentAllocations: [cashAlloc, cardAlloc] }),
    ).toEqual(['pm-card']);
    expect(getReferencedMethodIds({ paymentMode: 'online' })).toEqual([]);
    expect(getReferencedMethodIds(null)).toEqual([]);
  });
});

describe('getMethodStatus', () => {
  const list = [
    { id: 'a', locked: false },
    { id: 'b', locked: true },
  ];
  it('available / locked / deleted, and never deleted while the list is unknown', () => {
    expect(getMethodStatus('a', list)).toBe('available');
    expect(getMethodStatus('b', list)).toBe('locked');
    expect(getMethodStatus('z', list)).toBe('deleted');
    expect(getMethodStatus('z', null)).toBe('available');
  });
});

describe('sumPaise', () => {
  it('is paise-exact', () => {
    expect(sumPaise([33.33, 66.67])).toBe(10000);
    expect(sumPaise(['0.1', '0.2'])).toBe(30);
  });
});

describe('validatePaymentMethodName', () => {
  const list = [{ id: 'pm-1', name: 'Card' }];
  it('trims and enforces length, reserved names and live duplicates', () => {
    expect(validatePaymentMethodName('  Wallet ', list)).toEqual({ name: 'Wallet', error: null });
    expect(validatePaymentMethodName('   ', list).error).toBeTruthy();
    expect(validatePaymentMethodName('x'.repeat(31), list).error).toBeTruthy();
    expect(validatePaymentMethodName('ACCOUNT', list).error).toBeTruthy();
    expect(validatePaymentMethodName('card', list).error).toBeTruthy();
    expect(validatePaymentMethodName('CARD', list, 'pm-1').error).toBeNull();
    expect(validatePaymentMethodName('Online', list).error).toBeNull();
  });
});

describe('applyPaymentMethodRenameToTransaction', () => {
  it('patches the row and its allocations, and keeps untouched rows identical', () => {
    const multiple = { id: 't', paymentMode: 'multiple', paymentAllocations: [cashAlloc, cardAlloc] };
    const renamed = applyPaymentMethodRenameToTransaction(multiple, 'pm-card', 'Visa');
    expect(renamed.paymentAllocations[1].paymentMethodName).toBe('Visa');
    const untouched = { id: 'u', paymentMode: 'cash', paymentAllocations: [] };
    expect(applyPaymentMethodRenameToTransaction(untouched, 'pm-card', 'Visa')).toBe(untouched);
  });
});

describe('create builder (§5.2)', () => {
  const base = { title: 'T', txnDate: '2026-11-22', txnTime: '10:00', amount: 250, type: 'expense', scope: 'personal', categoryId: 'c' };
  it('sends paymentMethodId iff custom and allocations iff multiple, never the old portions', () => {
    const custom = buildTransactionCreateRequest({ ...base, paymentMode: 'custom', paymentMethodId: 'pm-card', paymentMethodName: 'Card' });
    expect(custom).toMatchObject({ paymentMode: 'custom', paymentMethodId: 'pm-card' });
    expect(custom).not.toHaveProperty('paymentAllocations');
    expect(custom).not.toHaveProperty('paymentMethodName');

    const multiple = buildTransactionCreateRequest({ ...base, paymentMode: 'multiple', paymentAllocations: [cashAlloc, cardAlloc] });
    expect(multiple.paymentAllocations).toEqual([
      { paymentMode: 'cash', amount: 100 },
      { paymentMode: 'custom', paymentMethodId: 'pm-card', amount: 150 },
    ]);
    expect(multiple).not.toHaveProperty('paymentMethodId');
    expect(multiple).not.toHaveProperty('cashAmount');
    expect(multiple).not.toHaveProperty('onlineAmount');
  });
});

describe('update builder diffs (§7.4)', () => {
  const current = {
    version: 3,
    title: 'T',
    txnDate: '2026-11-22',
    amount: 250,
    type: 'expense',
    scope: 'personal',
    categoryId: 'c',
    groupId: null,
    notes: null,
    receiptPublicId: null,
    paymentMode: 'multiple',
    paymentMethodId: null,
    paymentMethodName: null,
    paymentAllocations: [cardAlloc, cashAlloc],
  };

  it('no payment intent (setting off) names no payment field', () => {
    const { body, hasChanges } = buildTransactionUpdateRequest(current, { ...current, paymentMode: undefined, title: 'New' });
    expect(hasChanges).toBe(true);
    expect(body).toEqual({ version: 3, title: 'New' });
  });

  it('an unchanged allocation set in a different order sends nothing', () => {
    const { hasChanges } = buildTransactionUpdateRequest(current, { ...current, paymentAllocations: [cashAlloc, cardAlloc] });
    expect(hasChanges).toBe(false);
  });

  it('changing amount on a multiple row sends amount and allocations together', () => {
    const allocations = [{ ...cashAlloc, amount: 150 }, cardAlloc];
    const { body } = buildTransactionUpdateRequest(current, { ...current, amount: 300, paymentAllocations: allocations });
    expect(body).toEqual({
      version: 3,
      amount: 300,
      paymentAllocations: [
        { paymentMode: 'cash', amount: 150 },
        { paymentMode: 'custom', paymentMethodId: 'pm-card', amount: 150 },
      ],
    });
  });

  it('leaving multiple for cash sends only the mode', () => {
    const { body } = buildTransactionUpdateRequest(current, { ...current, paymentMode: 'cash', paymentAllocations: [] });
    expect(body).toEqual({ version: 3, paymentMode: 'cash' });
  });

  it('moving to custom sends the mode and the method; changing the method sends the id only', () => {
    const cash = { ...current, paymentMode: 'cash', paymentAllocations: [] };
    expect(
      buildTransactionUpdateRequest(cash, { ...cash, paymentMode: 'custom', paymentMethodId: 'pm-card' }).body,
    ).toEqual({ version: 3, paymentMode: 'custom', paymentMethodId: 'pm-card' });

    const custom = { ...cash, paymentMode: 'custom', paymentMethodId: 'pm-card' };
    expect(
      buildTransactionUpdateRequest(custom, { ...custom, paymentMethodId: 'pm-wallet' }).body,
    ).toEqual({ version: 3, paymentMethodId: 'pm-wallet' });
  });
});
