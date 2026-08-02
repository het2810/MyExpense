import {
  belongsToBudget,
  computeSpentForPeriod,
  getBudgetIdOf,
} from '../budgetPeriod';
import { buildHistoryPeriods } from '../transactionHistory';
import { buildTransactionCreateRequest } from '../transactionRequests';
import {
  overlayBudget,
  overlayNamedBudgets,
  upsertNamedBudget,
} from '../../offline/overlays/budget';

// docs/decisions/0032-multiple-budgets-per-period.md

const DEFAULT_PERIOD = { id: 'p-nov', startDate: '2026-11-01', endDate: '2026-11-30', amount: 1000 };
const HOUSE = {
  id: 'b-house',
  name: 'House',
  startDate: '2026-11-05',
  endDate: '2026-12-04',
  amount: 500,
};

function expense(id, txnDate, amount, budgetPeriodId) {
  return { id, type: 'expense', txnDate, amount, budgetPeriodId };
}

describe('budget membership', () => {
  it('a default period owns rows without a budget id; a named budget owns its own', () => {
    expect(getBudgetIdOf(DEFAULT_PERIOD)).toBeNull();
    expect(getBudgetIdOf(HOUSE)).toBe('b-house');
    expect(belongsToBudget({}, null)).toBe(true);
    expect(belongsToBudget({ budgetPeriodId: 'b-house' }, null)).toBe(false);
    expect(belongsToBudget({ budgetPeriodId: 'b-house' }, 'b-house')).toBe(true);
  });

  it('spend never mixes budgets', () => {
    const rows = [
      expense('t1', '2026-11-10', 100, null),
      expense('t2', '2026-11-10', 40, 'b-house'),
      expense('t3', '2026-11-11', 60),
    ];
    expect(computeSpentForPeriod(rows, DEFAULT_PERIOD)).toBe(160);
    expect(computeSpentForPeriod(rows, HOUSE)).toBe(40);
  });
});

describe('history with named budgets', () => {
  it('lists ended named budgets by name and keeps them out of the default chain', () => {
    const periods = buildHistoryPeriods(
      [
        { id: 'p-oct', startDate: '2026-10-01', endDate: '2026-10-31' },
        { id: 'b-trip', name: 'Trip', startDate: '2026-10-10', endDate: '2026-10-20' },
        { id: 'b-live', name: 'House', startDate: '2026-11-05', endDate: '2026-12-04' },
      ],
      null,
      '2026-11-30',
    );
    expect(periods.map((period) => period.label)).toEqual(['October 2026', 'Trip']);
    expect(periods[1].budgetPeriodId).toBe('b-trip');
  });
});

describe('create request', () => {
  it('carries budgetPeriodId only for a named budget', () => {
    const base = {
      title: 'Rent',
      txnDate: '2026-11-10',
      txnTime: '10:00',
      amount: 10,
      type: 'expense',
      scope: 'personal',
      paymentMode: 'cash',
    };
    expect(buildTransactionCreateRequest(base)).not.toHaveProperty('budgetPeriodId');
    expect(buildTransactionCreateRequest({ ...base, budgetPeriodId: 'b-house' }).budgetPeriodId).toBe(
      'b-house',
    );
  });
});

describe('budget overlays', () => {
  const namedOp = {
    type: 'budget.save',
    preview: { period: { ...HOUSE, amount: '700', receivesSplitShares: true } },
  };

  it('a queued named-budget save never replaces the default period', () => {
    expect(overlayBudget(DEFAULT_PERIOD, [namedOp])).toBe(DEFAULT_PERIOD);
  });

  it('a queued named-budget save upserts the named list', () => {
    const result = overlayNamedBudgets([], [namedOp]);
    expect(result).toHaveLength(1);
    expect(result[0].amount).toBe(700);
  });

  it('only one budget keeps the split-share flag', () => {
    const office = { id: 'b-office', name: 'Office', receivesSplitShares: true };
    const result = upsertNamedBudget([office], { ...HOUSE, receivesSplitShares: true });
    expect(result.find((budget) => budget.id === 'b-office').receivesSplitShares).toBe(false);
    expect(result.find((budget) => budget.id === 'b-house').receivesSplitShares).toBe(true);
  });
});
