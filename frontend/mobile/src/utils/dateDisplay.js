/**
 * Shared date-display formatting for transactions — the single pure
 * function described in docs/ui/design-system.md Section 7.5 /
 * docs/decisions/0003-payment-mode-and-date-tracking.md Section 3. Used by
 * every screen that renders a transaction's `date` field (a stored
 * `YYYY-MM-DD` string, see useTransactionsStore.js) and by Add Expense's
 * date-picker trigger field. Written once here per constitution Section 8
 * (formatting/business logic doesn't belong inline in components) and
 * Section 25 (extract on second+ duplication).
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Boundary for the "N days ago" bucket (design-system.md Section 7.5, steps
// 2-4): 2 through 6 days ago render as "N days ago"; 7+ (or a negative,
// clock-skew/future-date diff) renders as an actual formatted date.
const N_DAYS_AGO_MAX = 6;

/**
 * Builds a local-midnight timestamp for a given calendar day, so day-diffing
 * compares whole calendar days rather than raw instants — avoids the
 * timezone/DST off-by-one bugs that come from diffing arbitrary times of day
 * or from parsing a date-only string as UTC (`new Date('2026-08-10')`).
 */
function toLocalMidnight(year, month, day) {
  return new Date(year, month - 1, day).getTime();
}

/**
 * Parses a stored `YYYY-MM-DD` string into a local `Date` (local midnight,
 * not UTC midnight) — used to seed the native date picker's `value` from
 * Add Expense's `selectedDate` state.
 * @param {string} isoDate
 * @returns {Date}
 */
export function parseIsoDate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Formats a `Date` (as returned by the native date picker) back into the
 * stored `YYYY-MM-DD` shape, using the date's local calendar components —
 * not `toISOString()`, which converts to UTC first and can shift the date
 * by a day near midnight in timezones ahead of UTC.
 * @param {Date} date
 * @returns {string}
 */
export function toIsoDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Today's date as a `YYYY-MM-DD` string — the date picker's default value
 * and Add Expense's initial `selectedDate` state.
 * @returns {string}
 */
export function getTodayIsoDate() {
  return toIsoDateString(new Date());
}

/**
 * Computes the display label for a transaction's stored `YYYY-MM-DD` date:
 * "Today" / "Yesterday" / "N days ago" (2-6) / an actual formatted date
 * (7+ days, or a negative diff as a defensive fallback for clock skew).
 *
 * @param {string} isoDate - date-only string, e.g. '2026-08-10'
 * @returns {string} the computed display label
 */
export function getDateDisplayLabel(isoDate) {
  if (!isoDate) {
    return '';
  }

  const [year, month, day] = isoDate.split('-').map(Number);
  const transactionMs = toLocalMidnight(year, month, day);

  const now = new Date();
  const todayMs = toLocalMidnight(now.getFullYear(), now.getMonth() + 1, now.getDate());

  const diffDays = Math.round((todayMs - transactionMs) / MS_PER_DAY);

  if (diffDays === 0) {
    return 'Today';
  }
  if (diffDays === 1) {
    return 'Yesterday';
  }
  if (diffDays >= 2 && diffDays <= N_DAYS_AGO_MAX) {
    return `${diffDays} days ago`;
  }

  // diffDays >= 7, or negative (defensive — should not occur given the date
  // picker disallows future dates, per design-system.md Section 7.5).
  const transactionDate = new Date(year, month - 1, day);
  return transactionDate.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Always-formatted date label for a transaction's stored `YYYY-MM-DD` date —
 * unlike getDateDisplayLabel, never returns a relative label
 * ("Today"/"2 days ago"); Transaction Detail always wants the exact date
 * (docs/decisions/0007-transaction-detail-screen.md §1). Reuses the exact
 * same `toLocaleDateString('en-IN', {...})` call getDateDisplayLabel already
 * uses in its own 7-plus-days branch, applied unconditionally instead of
 * only past a threshold.
 * @param {string} isoDate - 'YYYY-MM-DD'
 * @returns {string} e.g. '13 Aug 2026'
 */
export function getExactDateLabel(isoDate) {
  if (!isoDate) {
    return '';
  }

  const [year, month, day] = isoDate.split('-').map(Number);
  const transactionDate = new Date(year, month - 1, day);
  return transactionDate.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * The calendar month a `YYYY-MM-DD` date falls in, named — 'September 2026'.
 *
 * Added for the Statistics tab's range stepper
 * (docs/decisions/0022-statistics-expenses-by-parent-category.md): a past
 * month's two bounds are already printed beside it, so what the label has to
 * supply is the *name* of the period being shown, not a third date. The day is
 * deliberately absent: this names a month, and '1 September 2026' would read as
 * a single date rather than a span.
 *
 * Lives here, next to `getExactDateLabel`, because it is the same
 * `toLocaleDateString('en-IN', {...})` locale decision with a different field
 * set — a second date formatter in a feature module would be the duplicate this
 * file exists to prevent.
 *
 * @param {string} isoDate - 'YYYY-MM-DD'
 * @returns {string} e.g. 'September 2026', or '' for a missing date.
 */
export function getMonthYearLabel(isoDate) {
  if (!isoDate) {
    return '';
  }

  const [year, month] = isoDate.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

/**
 * 24-hour 'HH:mm' -> 12-hour display label (ADR 0007 §1 / ADR 0003's
 * 2026-08-13 amendment). Pure formatting only — the stored value stays a
 * locale-independent 24-hour string; this is the display-only conversion,
 * mirroring the separation of concerns already established between `date`
 * and getDateDisplayLabel/getExactDateLabel.
 * @param {string} time - 'HH:mm', e.g. '14:45'
 * @returns {string} e.g. '2:45 PM'
 */
export function getTimeLabel(time) {
  if (!time) {
    return '';
  }

  const [hours, minutes] = time.split(':').map(Number);
  const period = hours >= 12 ? 'PM' : 'AM';
  const twelveHour = hours % 12 === 0 ? 12 : hours % 12;
  const paddedMinutes = String(minutes).padStart(2, '0');
  return `${twelveHour}:${paddedMinutes} ${period}`;
}

/**
 * An ISO-8601 instant as the device's local '13 Aug 2026, 2:45 PM' — for the
 * Sync Status "last synced" line and the change log's client/server times
 * (docs/decisions/0027-offline-first-local-cache-and-replay-sync.md §6.6/§8.9).
 * Composed from the two formatters above so the locale decisions stay single.
 *
 * @param {string | null | undefined} isoInstant
 * @returns {string} '' for a missing or unparseable value.
 */
export function formatDateTimeLabel(isoInstant) {
  const local = getLocalDateTimeParts(isoInstant);
  if (!local) {
    return '';
  }
  return `${getExactDateLabel(local.date)}, ${getTimeLabel(local.time)}`;
}

/**
 * An ISO-8601 instant (the server stores and sends every instant in UTC) as
 * the device's own local calendar day and wall-clock time.
 *
 * @param {string | null | undefined} isoInstant e.g. '2026-11-30T18:15:00Z'
 * @returns {{ date: string, time: string } | null} `{ date: 'YYYY-MM-DD',
 *   time: 'HH:mm' }` in the device's timezone, or `null` for a missing or
 *   unparseable value.
 */
export function getLocalDateTimeParts(isoInstant) {
  if (!isoInstant) {
    return null;
  }
  const instant = new Date(isoInstant);
  if (Number.isNaN(instant.getTime())) {
    return null;
  }
  const time = `${String(instant.getHours()).padStart(2, '0')}:${String(
    instant.getMinutes(),
  ).padStart(2, '0')}`;
  return { date: toIsoDateString(instant), time };
}

/**
 * "Today • 2:45 PM"-style label for a server event (activity, notification),
 * localized to the reader's timezone.
 *
 * The server's `…Date`/`…Time` pair is UTC wall-clock with no zone, so it is
 * wrong for every reader outside UTC; `createdAt` is the same moment as a full
 * UTC instant and is what gets converted. The pair is only the fallback for a
 * row with no `createdAt` — a device-minted entry not yet confirmed by the
 * server, whose pair is already the device's own clock.
 *
 * Computed at render time, not stored, so a cached row re-localizes when the
 * device changes timezone and "Today"/"Yesterday" stay right as the day turns.
 *
 * @param {string | null | undefined} createdAt UTC ISO-8601 instant
 * @param {string | null | undefined} fallbackDate 'YYYY-MM-DD'
 * @param {string | null | undefined} fallbackTime 'HH:mm'
 * @returns {string}
 */
export function getEventTimestampLabel(createdAt, fallbackDate, fallbackTime) {
  const local = getLocalDateTimeParts(createdAt) ?? { date: fallbackDate, time: fallbackTime };
  return `${getDateDisplayLabel(local.date)} • ${getTimeLabel(local.time)}`;
}

/**
 * Current wall-clock time as 'HH:mm' — mirrors getTodayIsoDate()'s existing
 * precedent, used to default AddExpenseScreen's new TIME field to "now" on
 * create (ADR 0007 §1).
 * @returns {string}
 */
export function getCurrentTimeString() {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}
