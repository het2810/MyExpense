/**
 * Transaction History (Profile -> Transaction History, Project Owner request
 * 2026-11-30): the list of periods a user can open to see that period's
 * transactions.
 *
 * The periods are the user's saved budget periods (`GET /budget/periods`,
 * api-overview.md §5.4). Any day from the first transaction up to today that no
 * saved period covers is filled with calendar-month entries, so no transaction
 * is left out of the history. Saved periods never overlap (V14's exclusion
 * constraint), which is what lets this walk them in order.
 */

import { parseIsoDate, toIsoDateString } from './dateDisplay';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function addDays(isoDate, days) {
  const date = parseIsoDate(isoDate);
  date.setDate(date.getDate() + days);
  return toIsoDateString(date);
}

/** Last day of `isoDate`'s calendar month. */
function endOfMonth(isoDate) {
  const date = parseIsoDate(isoDate);
  return toIsoDateString(new Date(date.getFullYear(), date.getMonth() + 1, 0));
}

function minIso(a, b) {
  return a < b ? a : b;
}

/** 1 -> '1st', 2 -> '2nd', 11 -> '11th', 23 -> '23rd'. */
export function toOrdinal(day) {
  const lastTwo = day % 100;
  if (lastTwo >= 11 && lastTwo <= 13) {
    return `${day}th`;
  }
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] ?? 'th';
  return `${day}${suffix}`;
}

/** True when the range is exactly one whole calendar month. */
function isWholeMonth(startDate, endDate) {
  return startDate.endsWith('-01') && endDate === endOfMonth(startDate);
}

/**
 * The period's display name:
 * - a whole calendar month -> 'November 2026';
 * - anything else -> '5th Nov to 5th Dec'. The year is added only when it is
 *   not the current year, or when the range crosses a year end:
 *   '5th Nov to 5th Dec 2025', '28th Dec 2026 to 27th Jan 2027'.
 *
 * @param {{ startDate: string, endDate: string }} period `YYYY-MM-DD` bounds.
 * @param {number} [currentYear]
 * @returns {string}
 */
export function formatHistoryPeriodLabel({ startDate, endDate }, currentYear = new Date().getFullYear()) {
  const [startYear, startMonth, startDay] = startDate.split('-').map(Number);
  const [endYear, endMonth, endDay] = endDate.split('-').map(Number);

  if (isWholeMonth(startDate, endDate)) {
    return `${MONTHS_LONG[startMonth - 1]} ${startYear}`;
  }

  const start = `${toOrdinal(startDay)} ${MONTHS_SHORT[startMonth - 1]}`;
  const end = `${toOrdinal(endDay)} ${MONTHS_SHORT[endMonth - 1]}`;
  if (startYear !== endYear) {
    return `${start} ${startYear} to ${end} ${endYear}`;
  }
  if (startYear !== currentYear) {
    return `${start} to ${end} ${endYear}`;
  }
  return `${start} to ${end}`;
}

/**
 * Splits `[from, to]` into calendar-month pieces, each a history entry with no
 * saved period behind it.
 */
function monthChunks(from, to) {
  const chunks = [];
  let cursor = from;
  while (cursor <= to) {
    const chunkEnd = minIso(endOfMonth(cursor), to);
    chunks.push({ key: `gap-${cursor}`, budgetPeriodId: null, startDate: cursor, endDate: chunkEnd });
    cursor = addDays(chunkEnd, 1);
  }
  return chunks;
}

/**
 * Builds the history list of ENDED periods only (`endDate` before today), oldest
 * first. The active period, and the in-progress stretch up to today when no
 * period covers it, belong to the Dashboard, not to history (Project Owner,
 * 2026-11-30). Oldest period first (the order the Project Owner's
 * example reads in: "October 2026", "November 2026").
 *
 * @param {object[]} savedPeriods `BudgetPeriodResponse[]`, any order.
 * @param {string | null} earliestTransactionDate Oldest `txnDate` that falls
 *   before the first saved period, or null when there is none.
 * @param {string} todayIso
 * @returns {Array<{ key: string, budgetPeriodId: string | null,
 *   startDate: string, endDate: string, label: string }>}
 */
export function buildHistoryPeriods(savedPeriods, earliestTransactionDate, todayIso) {
  // ADR 0032: only the default budget line (no name) forms the gap-filled
  // chain; named budgets are listed on their own once ended.
  const saved = savedPeriods
    .filter((period) => !period.name)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const namedEntries = savedPeriods
    .filter((period) => period.name)
    .map((period) => ({
      key: period.id,
      budgetPeriodId: period.id,
      name: period.name,
      startDate: period.startDate,
      endDate: period.endDate,
    }));
  const windowStart = [earliestTransactionDate, saved[0]?.startDate]
    .filter(Boolean)
    .reduce(minIso, todayIso);

  const entries = [];
  let cursor = windowStart;
  saved.forEach((period) => {
    if (period.startDate > cursor) {
      entries.push(...monthChunks(cursor, addDays(period.startDate, -1)));
    }
    entries.push({
      key: period.id,
      budgetPeriodId: period.id,
      startDate: period.startDate,
      endDate: period.endDate,
    });
    const next = addDays(period.endDate, 1);
    cursor = next > cursor ? next : cursor;
  });
  if (cursor <= todayIso) {
    entries.push(...monthChunks(cursor, todayIso));
  }

  entries.push(...namedEntries);
  // Stable: a default entry stays ahead of a named one starting the same day.
  entries.sort((a, b) => a.startDate.localeCompare(b.startDate));

  const currentYear = parseIsoDate(todayIso).getFullYear();
  return entries.filter((entry) => entry.endDate < todayIso).map((entry) => ({ ...entry, label: entry.name ?? formatHistoryPeriodLabel(entry, currentYear) }));
}
