/**
 * Budget-period business logic — docs/decisions/0010-budget-settings.md §2/
 * §5. Kept separate from dateDisplay.js, which is scoped to transaction
 * date/time *display* formatting per its own docstring; this file is
 * budget-period-specific business logic, matching the precedent
 * splitCalculations.js/activityLogEntries.js already set of giving each
 * feature domain its own utility file.
 */

import { getTodayIsoDate, toIsoDateString, parseIsoDate } from './dateDisplay';
import { toPaise } from './currency';
import {
  BUILT_IN_PAYMENT_METHOD_LABELS,
  UNKNOWN_CUSTOM_METHOD_LABEL,
  toMethodKey,
} from './paymentMethods';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * The "Automatic" period definition, exact per ADR 0010 §2: a rolling
 * calendar month — startDate is the 1st of the current calendar month,
 * endDate is the last day of the current calendar month, both computed from
 * *today* at the moment the period is saved.
 * @returns {{ startDate: string, endDate: string }} both YYYY-MM-DD
 */
export function getCurrentMonthRange() {
  const now = new Date();
  const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  // Day 0 of the following month is the last day of the current month.
  const lastDayOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);

  return {
    startDate: toIsoDateString(firstDayOfMonth),
    endDate: toIsoDateString(lastDayOfMonth),
  };
}

/**
 * The single shared "is this period over" comparison — reused by
 * getPostAuthDestination (docs/decisions/0011-post-auth-budget-gate.md),
 * Budget Settings' own save-time validation (ADR 0010 §5), and the
 * mid-session re-check hooked at Profile's "Budget Settings" row (ADR
 * 0011's second same-day amendment, Part D) — never three independently
 * authored copies of the same `endDate < today` comparison.
 *
 * ISO `YYYY-MM-DD` strings compare correctly with plain string comparison
 * (zero-padded, most-significant component first), so no Date parsing is
 * needed here.
 *
 * @param {{ endDate: string } | null} period
 * @returns {boolean} false when period is null/undefined — nothing to have
 *   "ended" if no period exists at all.
 */
export function isPeriodEnded(period) {
  if (!period) {
    return false;
  }
  return period.endDate < getTodayIsoDate();
}

/**
 * `dailyAverage`'s denominator — docs/decisions/0010-budget-settings.md
 * §8.4, exact formula:
 *
 *   daysElapsedInPeriod = max(1, wholeCalendarDaysBetween(startDate,
 *                              min(today, endDate)) + 1)
 *
 * `+ 1` makes the range inclusive of both the start day and today (or the
 * period's end, whichever is earlier) — day one of a period should compute
 * against `1` day elapsed, not `0`. `max(1, ...)` is a defensive floor
 * against a same-day period start producing a zero denominator.
 *
 * @param {{ startDate: string, endDate: string }} period
 * @param {string} [todayIso] today's ISO date; defaults to the device clock.
 *   Callers that hold "today" in state (useTodayIsoDate) pass it so their
 *   memoized result tracks day rollover.
 * @returns {number}
 */
export function getDaysElapsedInPeriod(period, todayIso = getTodayIsoDate()) {
  // min(today, endDate) — plain string comparison is correct here since
  // both are zero-padded YYYY-MM-DD strings, sorting identically to their
  // chronological order.
  const effectiveEndIso = period.endDate < todayIso ? period.endDate : todayIso;

  const startMs = parseIsoDate(period.startDate).getTime();
  const endMs = parseIsoDate(effectiveEndIso).getTime();
  const wholeCalendarDaysBetween = Math.round((endMs - startMs) / MS_PER_DAY);

  return Math.max(1, wholeCalendarDaysBetween + 1);
}

/**
 * `spent` — docs/decisions/0010-budget-settings.md §8.2's exact formula:
 * sum of expense transactions whose `date` falls within
 * `[period.startDate, period.endDate]`. No scope/viewMode filtering — sums
 * every expense transaction (personal and group) within the range, per the
 * ADR's explicit "the summary card is intentionally NOT scoped by
 * viewMode" convention.
 *
 * Shared between DashboardScreen (a live figure, recomputed on every
 * render) and BudgetSummaryScreen (the same formula, evaluated once over a
 * closed, now-past period — ADR 0010's second same-day amendment, Part B)
 * so both read one implementation of the correctness-critical `spent`
 * calculation, never two independently-authored copies.
 *
 * **Reads `txnDate`, not `date`, as of Domain 4's wiring step** — the
 * transactions store now holds `TransactionResponse` verbatim
 * (docs/api/api-overview.md §4.1), with the API's own field names and nothing
 * renamed (constitution §15/§30). The formula itself is unchanged.
 *
 * **It sums the transactions it is GIVEN, which is now a loaded subset.**
 * `GET /transactions` is paginated (§4.1) and there is no aggregate endpoint
 * anywhere in §4/§5, so with more rows than are currently loaded this figure
 * is understated until the remaining pages have been read. That is recorded on
 * `useTransactionsStore` and flagged in Domain 4's wiring report rather than
 * hidden here; this function has no way to know and must not guess.
 *
 * **Summed in integer paise** (ADR 0029 §7.3), the same way
 * computeSpentByPaymentMethodForPeriod sums its rows, so SPENT BY MODE adds up
 * to this figure exactly rather than to within a floating-point error.
 *
 * @param {Array<{ type: string, txnDate: string, amount: number }>} transactions
 * @param {{ startDate: string, endDate: string } | null} period
 * @returns {number}
 */
export function computeSpentForPeriod(transactions, period) {
  if (!period) {
    return 0;
  }
  const totalPaise = transactions.reduce(
    (total, transaction) =>
      isSpendInPeriod(transaction, period) ? total + toPaise(Number(transaction.amount)) : total,
    0,
  );
  return totalPaise / 100;
}

/**
 * True when a transaction counts toward a period's spend — the single rule
 * every spend figure below shares with computeSpentForPeriod: an expense
 * (personal or group scope alike) dated inside the period.
 *
 * @param {object} transaction
 * @param {{ startDate: string, endDate: string }} period
 * @returns {boolean}
 */
function isSpendInPeriod(transaction, period) {
  return (
    transaction.type === 'expense' &&
    belongsToBudget(transaction, getBudgetIdOf(period)) &&
    transaction.txnDate >= period.startDate &&
    transaction.txnDate <= period.endDate
  );
}

/**
 * The id a transaction carries when it belongs to `period`
 * (docs/decisions/0032-multiple-budgets-per-period.md §2): a named budget's
 * own id, or `null` for any period of the default budget line.
 *
 * @param {{ id?: string, name?: string | null }} period
 * @returns {string | null}
 */
export function getBudgetIdOf(period) {
  return period?.name ? period.id : null;
}

/**
 * True when a transaction belongs to the given budget — `null` is the default
 * budget line (ADR 0032 §2). Rows from before ADR 0032 carry no
 * `budgetPeriodId` and belong to the default.
 *
 * @param {{ budgetPeriodId?: string | null }} transaction
 * @param {string | null} budgetPeriodId
 * @returns {boolean}
 */
export function belongsToBudget(transaction, budgetPeriodId) {
  return (transaction.budgetPeriodId ?? null) === (budgetPeriodId ?? null);
}

/**
 * The period's spend split by payment method — Dashboard's SPENT BY MODE,
 * docs/decisions/0029-custom-payment-methods.md §7.3 (replaces the old
 * Cash/Online/Split `computeSpentByPaymentModeForPeriod`).
 *
 * Returns one row per method plus the Split total. **Accumulated in integer
 * paise and divided once at the end**, so `sum(rows) + split` equals
 * computeSpentForPeriod for the same inputs exactly — the Dashboard's rows
 * always add up to the "spent" line above them.
 *
 * Attribution, same expense-in-period filter as computeSpentForPeriod:
 * - `splitExpenseId` set -> Split, whatever its stored `paymentMode` (the
 *   server has to store some value in that NOT NULL column, and "cash" there
 *   means nothing to the user);
 * - `cash` -> Cash; `online` -> Account; `custom` -> that method's row,
 *   labelled from the row's own `paymentMethodName`;
 * - `multiple` -> each allocation to its own row. Any part of the amount the
 *   allocations do not cover (a malformed row) goes to Cash, so the rows still
 *   sum to Spent (constitution §22);
 * - absent/unknown mode -> Cash (the value Add Expense sends when the Payment
 *   Mode setting is off).
 *
 * Row inclusion and order: Cash, Account (always, even at 0); each
 * **available** custom method from `paymentMethods` in list order (always);
 * then **locked** and **deleted** methods **only when their amount > 0**,
 * ordered by label. The screen renders Split last.
 *
 * `paymentMethods === null` means the list is not known yet: custom rows then
 * appear only when they have spend, all reading `'available'` (see
 * `getMethodStatus` — nothing is called deleted on a guess).
 *
 * @param {object[]} transactions
 * @param {{ startDate: string, endDate: string } | null} period
 * @param {Array<{ id: string, name: string, locked: boolean }> | null} paymentMethods
 * @returns {{ rows: Array<{ key: string, label: string, amount: number,
 *   status: 'available' | 'locked' | 'deleted' }>, split: number }}
 */
export function computeSpentByPaymentMethodForPeriod(transactions, period, paymentMethods) {
  const paiseByKey = new Map([
    ['cash', 0],
    ['online', 0],
  ]);
  const labelByKey = new Map();
  let splitPaise = 0;

  function add(key, paise, label) {
    paiseByKey.set(key, (paiseByKey.get(key) ?? 0) + paise);
    if (label && !labelByKey.has(key)) {
      labelByKey.set(key, label);
    }
  }

  (period ? transactions : []).forEach((transaction) => {
    if (!isSpendInPeriod(transaction, period)) {
      return;
    }
    const amountPaise = toPaise(Number(transaction.amount));
    if (transaction.splitExpenseId) {
      splitPaise += amountPaise;
      return;
    }
    switch (transaction.paymentMode) {
      case 'online':
        add('online', amountPaise);
        return;
      case 'custom':
        if (transaction.paymentMethodId) {
          add(
            toMethodKey('custom', transaction.paymentMethodId),
            amountPaise,
            transaction.paymentMethodName,
          );
        } else {
          add('cash', amountPaise);
        }
        return;
      case 'multiple': {
        let allocatedPaise = 0;
        (transaction.paymentAllocations ?? []).forEach((allocation) => {
          const allocationPaise = toPaise(Number(allocation.amount));
          if (!Number.isFinite(allocationPaise)) {
            return;
          }
          allocatedPaise += allocationPaise;
          if (allocation.paymentMode === 'custom' && allocation.paymentMethodId) {
            add(
              toMethodKey('custom', allocation.paymentMethodId),
              allocationPaise,
              allocation.paymentMethodName,
            );
          } else if (allocation.paymentMode === 'online') {
            add('online', allocationPaise);
          } else {
            add('cash', allocationPaise);
          }
        });
        if (allocatedPaise !== amountPaise) {
          add('cash', amountPaise - allocatedPaise);
        }
        return;
      }
      default:
        add('cash', amountPaise);
    }
  });

  const rows = [
    { key: 'cash', label: BUILT_IN_PAYMENT_METHOD_LABELS.cash, paise: paiseByKey.get('cash'), status: 'available' },
    { key: 'online', label: BUILT_IN_PAYMENT_METHOD_LABELS.online, paise: paiseByKey.get('online'), status: 'available' },
  ];
  const listedKeys = new Set();
  const trailing = [];

  (paymentMethods ?? []).forEach((method) => {
    const key = toMethodKey('custom', method.id);
    listedKeys.add(key);
    const paise = paiseByKey.get(key) ?? 0;
    if (!method.locked) {
      rows.push({ key, label: method.name, paise, status: 'available' });
    } else if (paise > 0) {
      trailing.push({ key, label: method.name, paise, status: 'locked' });
    }
  });

  paiseByKey.forEach((paise, key) => {
    if (key === 'cash' || key === 'online' || listedKeys.has(key) || paise <= 0) {
      return;
    }
    trailing.push({
      key,
      label: labelByKey.get(key) || UNKNOWN_CUSTOM_METHOD_LABEL,
      paise,
      status: Array.isArray(paymentMethods) ? 'deleted' : 'available',
    });
  });

  trailing.sort((left, right) => left.label.localeCompare(right.label));

  return {
    rows: [...rows, ...trailing].map(({ paise, ...row }) => ({ ...row, amount: paise / 100 })),
    split: splitPaise / 100,
  };
}

/**
 * Spend against each live category cap of the period. A cap on a parent is
 * evaluated INCLUSIVE of its subcategories' spend (api-overview.md §5.2), so
 * `categories` (the top-level tree with `subcategories[]`) is needed to roll a
 * child-tagged transaction up to its capped parent. Caps whose category was
 * deleted (`categoryId: null`) are skipped — nothing can be tagged to them.
 *
 * @param {object[]} transactions
 * @param {{ startDate: string, endDate: string,
 *           categoryCaps: Array<{ categoryId: string | null, categoryName: string, monthlyCap: number }> } | null} period
 * @param {object[]} categories Top-level categories, each with `subcategories`.
 * @returns {Array<{ categoryId: string, categoryName: string, monthlyCap: number, spent: number }>}
 */
export function computeCategoryCapUsage(transactions, period, categories) {
  if (!period || !period.categoryCaps || period.categoryCaps.length === 0) {
    return [];
  }
  const parentIdByChildId = new Map();
  categories.forEach((category) => {
    (category.subcategories ?? []).forEach((child) => {
      parentIdByChildId.set(child.id, category.id);
    });
  });

  const spentByTopLevelId = new Map();
  transactions.forEach((transaction) => {
    if (!isSpendInPeriod(transaction, period) || !transaction.categoryId) {
      return;
    }
    const topLevelId = parentIdByChildId.get(transaction.categoryId) ?? transaction.categoryId;
    spentByTopLevelId.set(topLevelId, (spentByTopLevelId.get(topLevelId) ?? 0) + transaction.amount);
  });

  return period.categoryCaps
    .filter((cap) => cap.categoryId != null && cap.monthlyCap > 0)
    .map((cap) => ({
      categoryId: cap.categoryId,
      categoryName: cap.categoryName,
      monthlyCap: cap.monthlyCap,
      spent: spentByTopLevelId.get(cap.categoryId) ?? 0,
    }));
}
