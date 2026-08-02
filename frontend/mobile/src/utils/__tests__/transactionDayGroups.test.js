import { groupTransactionsByDay } from '../transactionDayGroups';
import { computeSpentForPeriod, computeSpentByPaymentMethodForPeriod } from '../budgetPeriod';
import { toPaise } from '../currency';

const rows = [
  { id: 'a', txnDate: '2026-11-10', type: 'expense', amount: 100, paymentMode: 'cash' },
  { id: 'b', txnDate: '2026-11-10', type: 'income', amount: 1200, paymentMode: 'cash' },
  { id: 'c', txnDate: '2026-11-08', type: 'expense', amount: 50, paymentMode: 'online' },
  { id: 'd', txnDate: '2026-11-09', type: 'expense', amount: 250, paymentMode: 'cash', splitExpenseId: 's1' },
];

test('groups by day, newest first, with per-day totals', () => {
  const sections = groupTransactionsByDay(rows);
  expect(sections.map((s) => s.date)).toEqual(['2026-11-10', '2026-11-09', '2026-11-08']);
  expect(sections[0]).toMatchObject({ dayOfMonth: '10', weekday: 'Tue', monthYear: '11.2026', incomeTotal: 1200, expenseTotal: 100 });
  expect(sections[2]).toMatchObject({ weekday: 'Sun', isWeekend: true });
  expect(sections[0].data.map((r) => r.id)).toEqual(['a', 'b']);
});

test('split-linked rows count as Split, and methods sum to spent', () => {
  const period = { startDate: '2026-11-01', endDate: '2026-11-30' };
  const byMethod = computeSpentByPaymentMethodForPeriod(rows, period, []);
  expect(byMethod.rows).toEqual([
    { key: 'cash', label: 'Cash', amount: 100, status: 'available' },
    { key: 'online', label: 'Account', amount: 50, status: 'available' },
  ]);
  expect(byMethod.split).toBe(250);
  const totalPaise =
    byMethod.rows.reduce((sum, row) => sum + toPaise(row.amount), 0) + toPaise(byMethod.split);
  expect(totalPaise).toBe(toPaise(computeSpentForPeriod(rows, period)));
});

describe('computeSpentByPaymentMethodForPeriod (ADR 0029 §7.3)', () => {
  const period = { startDate: '2026-11-01', endDate: '2026-11-30' };
  const paymentMethods = [
    { id: 'pm-card', name: 'Card', locked: false },
    { id: 'pm-wallet', name: 'Wallet', locked: false },
    { id: 'pm-old', name: 'Old Card', locked: true },
    { id: 'pm-idle-locked', name: 'Idle', locked: true },
  ];
  const mixed = [
    { id: 'm1', txnDate: '2026-11-02', type: 'expense', amount: 100, paymentMode: 'multiple',
      paymentAllocations: [
        { paymentMode: 'cash', paymentMethodId: null, amount: 33.33 },
        { paymentMode: 'custom', paymentMethodId: 'pm-card', paymentMethodName: 'Card', amount: 66.67 },
      ] },
    { id: 'c1', txnDate: '2026-11-03', type: 'expense', amount: 40.1, paymentMode: 'custom',
      paymentMethodId: 'pm-gone', paymentMethodName: 'Gone Wallet' },
    { id: 'c2', txnDate: '2026-11-03', type: 'expense', amount: 0.2, paymentMode: 'custom',
      paymentMethodId: 'pm-old', paymentMethodName: 'Old Card' },
    { id: 'o1', txnDate: '2026-11-04', type: 'expense', amount: 0.1, paymentMode: 'online' },
    { id: 's1', txnDate: '2026-11-04', type: 'expense', amount: 12.5, paymentMode: 'cash', splitExpenseId: 'sp' },
    { id: 'x1', txnDate: '2026-11-05', type: 'expense', amount: 7 },
    { id: 'i1', txnDate: '2026-11-05', type: 'income', amount: 500, paymentMode: 'cash' },
    { id: 'out', txnDate: '2026-10-31', type: 'expense', amount: 999, paymentMode: 'cash' },
  ];

  it('rows (incl. a Multiple and a deleted method) plus Split sum exactly to spent', () => {
    const { rows: methodRows, split } = computeSpentByPaymentMethodForPeriod(mixed, period, paymentMethods);
    const sumPaise = methodRows.reduce((sum, row) => sum + toPaise(row.amount), 0) + toPaise(split);
    expect(sumPaise).toBe(toPaise(computeSpentForPeriod(mixed, period)));
    expect(computeSpentForPeriod(mixed, period)).toBe(159.9);
  });

  it('orders Cash, Account, available methods (even at 0), then locked/deleted with spend by label', () => {
    const { rows: methodRows } = computeSpentByPaymentMethodForPeriod(mixed, period, paymentMethods);
    expect(methodRows.map((row) => [row.key, row.amount, row.status])).toEqual([
      ['cash', 40.33, 'available'],
      ['online', 0.1, 'available'],
      ['custom:pm-card', 66.67, 'available'],
      ['custom:pm-wallet', 0, 'available'],
      ['custom:pm-gone', 40.1, 'deleted'],
      ['custom:pm-old', 0.2, 'locked'],
    ]);
    expect(methodRows.find((row) => row.key === 'custom:pm-gone').label).toBe('Gone Wallet');
  });

  it('does not call a method deleted while the list is unknown', () => {
    const { rows: methodRows } = computeSpentByPaymentMethodForPeriod(mixed, period, null);
    expect(methodRows.find((row) => row.key === 'custom:pm-gone').status).toBe('available');
  });

  it('a malformed Multiple still sums to its amount (remainder to Cash)', () => {
    const broken = [{ id: 'b', txnDate: '2026-11-02', type: 'expense', amount: 10, paymentMode: 'multiple', paymentAllocations: [] }];
    const { rows: methodRows } = computeSpentByPaymentMethodForPeriod(broken, period, []);
    expect(methodRows[0]).toMatchObject({ key: 'cash', amount: 10 });
  });
});

test('split feed groups by day; day total counts live split expenses only', () => {
  const { groupSplitFeedByDay } = require('../transactionDayGroups');
  const sections = groupSplitFeedByDay([
    { itemType: 'split_expense', id: 'e1', occurredOn: '2026-11-04', splitExpense: { amount: 900 } },
    { itemType: 'settlement', id: 's1', occurredOn: '2026-11-04', settlement: { amount: 400 } },
    { itemType: 'split_expense', id: 'e2', occurredOn: '2026-11-04', splitExpense: { amount: 50, deletedAt: 'x' } },
    { itemType: 'split_expense', id: 'e3', occurredOn: '2026-10-31', splitExpense: { amount: 120 } },
  ]);
  expect(sections.map((s) => [s.date, s.expenseTotal, s.incomeTotal, s.data.length])).toEqual([
    ['2026-11-04', 900, 0, 3],
    ['2026-10-31', 120, 0, 1],
  ]);
});
