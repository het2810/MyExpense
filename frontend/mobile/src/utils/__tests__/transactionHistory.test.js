import { buildHistoryPeriods, formatHistoryPeriodLabel, toOrdinal } from '../transactionHistory';
import { groupTransactionsByDay } from '../transactionDayGroups';

test('ordinals', () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(toOrdinal)).toEqual([
    '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st',
  ]);
});

test('labels: whole month, custom range, other year, crossing years', () => {
  expect(formatHistoryPeriodLabel({ startDate: '2026-10-01', endDate: '2026-10-31' }, 2026)).toBe('October 2026');
  expect(formatHistoryPeriodLabel({ startDate: '2026-11-05', endDate: '2026-12-05' }, 2026)).toBe('5th Nov to 5th Dec');
  expect(formatHistoryPeriodLabel({ startDate: '2025-11-05', endDate: '2025-12-05' }, 2026)).toBe('5th Nov to 5th Dec 2025');
  expect(formatHistoryPeriodLabel({ startDate: '2026-12-28', endDate: '2027-01-27' }, 2026)).toBe('28th Dec 2026 to 27th Jan 2027');
});

test('ended periods only, oldest first, gaps filled with calendar months', () => {
  const saved = [
    { id: 'p2', startDate: '2026-11-05', endDate: '2026-12-05' },
    { id: 'p1', startDate: '2026-10-01', endDate: '2026-10-31' },
  ];
  const periods = buildHistoryPeriods(saved, '2026-09-14', '2026-12-20');
  expect(periods.map((p) => [p.startDate, p.endDate, p.label, p.budgetPeriodId])).toEqual([
    ['2026-09-14', '2026-09-30', '14th Sep to 30th Sep', null],
    ['2026-10-01', '2026-10-31', 'October 2026', 'p1'],
    ['2026-11-01', '2026-11-04', '1st Nov to 4th Nov', null],
    ['2026-11-05', '2026-12-05', '5th Nov to 5th Dec', 'p2'],
  ]);
});

test('the active period and the in-progress stretch are left out', () => {
  const saved = [
    { id: 'p1', startDate: '2026-10-01', endDate: '2026-10-31' },
    { id: 'p2', startDate: '2026-11-01', endDate: '2026-11-30' },
  ];
  expect(buildHistoryPeriods(saved, null, '2026-11-30').map((p) => p.label)).toEqual(['October 2026']);
});

test('no saved periods: past months from the first transaction', () => {
  const periods = buildHistoryPeriods([], '2026-10-01', '2026-11-30');
  expect(periods.map((p) => p.label)).toEqual(['October 2026']);
});

test('nothing at all: empty', () => {
  expect(buildHistoryPeriods([], null, '2026-11-30')).toEqual([]);
});

test('ascending day groups: oldest day first, rows oldest first within a day', () => {
  const rows = [
    { id: 'a', txnDate: '2026-11-10', type: 'expense', amount: 100 },
    { id: 'b', txnDate: '2026-11-10', type: 'income', amount: 50 },
    { id: 'c', txnDate: '2026-11-08', type: 'expense', amount: 20 },
  ];
  const sections = groupTransactionsByDay(rows, { ascending: true });
  expect(sections.map((s) => s.date)).toEqual(['2026-11-08', '2026-11-10']);
  expect(sections[1].data.map((r) => r.id)).toEqual(['b', 'a']);
  expect(sections[1]).toMatchObject({ incomeTotal: 50, expenseTotal: 100 });
});
