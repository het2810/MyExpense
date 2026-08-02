import { useCallback, useEffect, useMemo } from 'react';
import { useTransactionHistoryStore } from '../store/useTransactionHistoryStore';
import { useTodayIsoDate } from './useTodayIsoDate';
import { buildHistoryPeriods } from '../utils/transactionHistory';
import { groupTransactionsByDay } from '../utils/transactionDayGroups';
import { belongsToBudget } from '../utils/budgetPeriod';

/**
 * Transaction History's period list. Re-read on every visit so a period saved
 * since the last visit appears; the held list stays on screen meanwhile.
 */
export function useTransactionHistoryPeriods() {
  const todayIso = useTodayIsoDate();
  const savedPeriods = useTransactionHistoryStore((state) => state.savedPeriods);
  const earliestTransactionDate = useTransactionHistoryStore((state) => state.earliestTransactionDate);
  const isLoading = useTransactionHistoryStore((state) => state.periodsLoading);
  const hasLoaded = useTransactionHistoryStore((state) => state.periodsLoaded);
  const loadError = useTransactionHistoryStore((state) => state.periodsError);
  const loadPeriods = useTransactionHistoryStore((state) => state.loadPeriods);

  useEffect(() => {
    loadPeriods({ todayIso, force: true });
  }, [loadPeriods, todayIso]);

  const reload = useCallback(() => {
    loadPeriods({ todayIso, force: true });
  }, [loadPeriods, todayIso]);

  const periods = useMemo(
    () => (hasLoaded ? buildHistoryPeriods(savedPeriods, earliestTransactionDate, todayIso) : []),
    [hasLoaded, savedPeriods, earliestTransactionDate, todayIso],
  );

  return { periods, isLoading, hasLoaded, loadError, reload };
}

/**
 * One period's transactions as day sections, oldest day first (the Dashboard's
 * day headers and rows, in ascending order).
 *
 * @param {{ dateFrom: string, dateTo: string, budgetPeriodId?: string | null }} range
 *   `budgetPeriodId` null = the default budget's rows; otherwise that named
 *   budget's rows (ADR 0032 §5).
 */
export function useTransactionHistoryPeriod({ dateFrom, dateTo, budgetPeriodId = null }) {
  const heldFrom = useTransactionHistoryStore((state) => state.dateFrom);
  const heldTo = useTransactionHistoryStore((state) => state.dateTo);
  const transactions = useTransactionHistoryStore((state) => state.transactions);
  const isLoading = useTransactionHistoryStore((state) => state.transactionsLoading);
  const hasLoaded = useTransactionHistoryStore((state) => state.transactionsLoaded);
  const loadError = useTransactionHistoryStore((state) => state.transactionsError);
  const loadPeriodTransactions = useTransactionHistoryStore((state) => state.loadPeriodTransactions);

  useEffect(() => {
    if (dateFrom && dateTo) {
      loadPeriodTransactions({ dateFrom, dateTo, force: true });
    }
  }, [loadPeriodTransactions, dateFrom, dateTo]);

  const reload = useCallback(() => {
    loadPeriodTransactions({ dateFrom, dateTo, force: true });
  }, [loadPeriodTransactions, dateFrom, dateTo]);

  // Rows held for another range are never shown under this period's title.
  const isThisRange = heldFrom === dateFrom && heldTo === dateTo;
  const budgetRows = useMemo(
    () => transactions.filter((row) => belongsToBudget(row, budgetPeriodId)),
    [transactions, budgetPeriodId],
  );
  const daySections = useMemo(
    () => (isThisRange ? groupTransactionsByDay(budgetRows, { ascending: true }) : []),
    [isThisRange, budgetRows],
  );

  return {
    daySections,
    transactionCount: isThisRange ? budgetRows.length : 0,
    isLoading: isLoading || !isThisRange,
    hasLoaded: hasLoaded && isThisRange,
    loadError: isThisRange ? loadError : null,
    reload,
  };
}
