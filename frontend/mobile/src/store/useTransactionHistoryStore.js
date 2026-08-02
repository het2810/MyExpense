import { create } from 'zustand';
import * as budgetApi from '../api/budgetApi';
import * as transactionsApi from '../api/transactionsApi';
import { getErrorMessage, isSessionTerminalError } from '../api/errorMessages';
import { getSessionEpoch, registerSignOutReset } from './signOutReset';
import { toTransactionPage } from './useTransactionsStore';
import { parseIsoDate, toIsoDateString } from '../utils/dateDisplay';

/**
 * Transaction History (Profile -> Transaction History, Project Owner request
 * 2026-11-30). Two reads, both online-only:
 *
 * 1. The period list: `GET /budget/periods` (api-overview.md §5.4) plus, when
 *    transactions exist before the first saved period, the oldest such
 *    `txnDate`, so `utils/transactionHistory.js` can fill that stretch with
 *    calendar months.
 * 2. One period's transactions: `GET /transactions?dateFrom=&dateTo=` (§4.1),
 *    every page. The history screen lists a period oldest first, and the
 *    server sorts newest first, so the whole range must be held before it can
 *    be shown in order.
 *
 * **Not `useTransactionsStore` or `useCategoryTransactionsStore`** for the
 * reason the latter records: those hold their own screens' queries, and a
 * different filter would change what those screens show.
 *
 * Layering: stores may import `src/api/*`; screens may not (ADR 0016 §1).
 */

/** §4.1's maximum `size` (ListTransactionsQuery.MAX_PAGE_SIZE). */
const HISTORY_PAGE_SIZE = 100;

/**
 * Upper bound on pages read for one period (5,000 rows). A period is usually a
 * month, so this is never reached in normal use; it stops a runaway loop if a
 * response's `totalPages` is wrong.
 */
const MAX_PAGES = 50;

const INITIAL_STATE = {
  /** @type {object[]} `BudgetPeriodResponse[]` as the server sent them. */
  savedPeriods: [],
  /** @type {string | null} Oldest `txnDate` before the first saved period. */
  earliestTransactionDate: null,
  periodsLoading: false,
  periodsLoaded: false,
  /** @type {string | null} User-facing copy for a failed period-list read. */
  periodsError: null,

  /** @type {string | null} Inclusive bounds of the held transactions. */
  dateFrom: null,
  dateTo: null,
  /** @type {object[]} Every transaction in `[dateFrom, dateTo]`, server order. */
  transactions: [],
  transactionsLoading: false,
  transactionsLoaded: false,
  /** @type {string | null} User-facing copy for a failed transactions read. */
  transactionsError: null,
};

function dayBefore(isoDate) {
  const date = parseIsoDate(isoDate);
  date.setDate(date.getDate() - 1);
  return toIsoDateString(date);
}

/**
 * The oldest `txnDate` on or before `dateTo`, or null. The server sorts newest
 * first, so the oldest row is the last one: read the count with `size: 1`,
 * then read that last row. At most two small requests.
 */
async function findEarliestTransactionDate(dateTo) {
  const first = toTransactionPage(await transactionsApi.listTransactions({ dateTo, page: 0, size: 1 }));
  if (!first) {
    throw new Error('The transactions response did not match the contract.');
  }
  if (first.totalElements === 0) {
    return null;
  }
  if (first.totalElements === 1) {
    return first.content[0]?.txnDate ?? null;
  }
  const last = toTransactionPage(
    await transactionsApi.listTransactions({ dateTo, page: first.totalElements - 1, size: 1 }),
  );
  return last?.content[0]?.txnDate ?? null;
}

function isPeriodRow(entry) {
  return (
    Boolean(entry) &&
    typeof entry.id === 'string' &&
    typeof entry.startDate === 'string' &&
    typeof entry.endDate === 'string'
  );
}

export const useTransactionHistoryStore = create((set, get) => ({
  ...INITIAL_STATE,

  /**
   * Reads the saved periods, then the oldest transaction before the first of
   * them. Cache-first for the session; `{ force: true }` is the retry.
   *
   * @param {{ todayIso: string, force?: boolean }} options
   */
  loadPeriods: async ({ todayIso, force = false }) => {
    const state = get();
    if (state.periodsLoading || (state.periodsLoaded && !force)) {
      return;
    }
    const epochAtStart = getSessionEpoch();
    set({ periodsLoading: true, periodsError: null });

    try {
      const response = await budgetApi.listPeriods();
      if (!Array.isArray(response) || !response.every(isPeriodRow)) {
        throw new Error('The budget periods response did not match the contract.');
      }
      const firstStart = response.reduce(
        (earliest, period) => (period.startDate < earliest ? period.startDate : earliest),
        todayIso,
      );
      const earliestTransactionDate = await findEarliestTransactionDate(dayBefore(firstStart));
      if (getSessionEpoch() !== epochAtStart) {
        return;
      }
      set({
        savedPeriods: response,
        earliestTransactionDate,
        periodsLoading: false,
        periodsLoaded: true,
      });
    } catch (error) {
      if (getSessionEpoch() !== epochAtStart) {
        return;
      }
      set({
        periodsLoading: false,
        periodsError: isSessionTerminalError(error) ? null : getErrorMessage(error),
      });
    }
  },

  /**
   * Reads every transaction in `[dateFrom, dateTo]`. A different range clears
   * the held rows first; the same range is served from memory unless forced.
   *
   * @param {{ dateFrom: string, dateTo: string, force?: boolean }} options
   */
  loadPeriodTransactions: async ({ dateFrom, dateTo, force = false }) => {
    const state = get();
    const isSameRange = state.dateFrom === dateFrom && state.dateTo === dateTo;
    if (isSameRange && (state.transactionsLoading || (state.transactionsLoaded && !force))) {
      return;
    }
    const epochAtStart = getSessionEpoch();
    set({
      dateFrom,
      dateTo,
      transactions: isSameRange ? state.transactions : [],
      transactionsLoaded: isSameRange ? state.transactionsLoaded : false,
      transactionsLoading: true,
      transactionsError: null,
    });

    // A newer request for another range supersedes this one.
    const isStale = () =>
      getSessionEpoch() !== epochAtStart || get().dateFrom !== dateFrom || get().dateTo !== dateTo;

    try {
      const rows = [];
      const seen = new Set();
      let page = 0;
      let totalPages = 1;
      while (page < totalPages && page < MAX_PAGES) {
        const parsed = toTransactionPage(
          await transactionsApi.listTransactions({ dateFrom, dateTo, page, size: HISTORY_PAGE_SIZE }),
        );
        if (isStale()) {
          return;
        }
        if (!parsed) {
          throw new Error('The transactions response did not match the contract.');
        }
        parsed.content.forEach((row) => {
          if (!seen.has(row.id)) {
            seen.add(row.id);
            rows.push(row);
          }
        });
        totalPages = parsed.totalPages;
        page += 1;
      }
      set({ transactions: rows, transactionsLoading: false, transactionsLoaded: true });
    } catch (error) {
      if (isStale()) {
        return;
      }
      set({
        transactionsLoading: false,
        transactionsError: isSessionTerminalError(error) ? null : getErrorMessage(error),
      });
    }
  },

  /** Drops this account's history — see signOutReset.js. */
  resetTransactionHistory: () => set({ ...INITIAL_STATE }),
}));

registerSignOutReset(() => {
  useTransactionHistoryStore.getState().resetTransactionHistory();
});
