import { toPaise } from './currency';

/**
 * Payment-method vocabulary and pure helpers —
 * docs/decisions/0029-custom-payment-methods.md §1, §5.3, §5.4, §7.1/§7.2.
 *
 * `paymentMode` is a closed set (§1):
 *
 * | Value      | Label                      | Carries                    |
 * |------------|----------------------------|----------------------------|
 * | `cash`     | "Cash"                     | nothing                    |
 * | `online`   | "Account" (was "Online")   | nothing                    |
 * | `custom`   | the method's current name  | `paymentMethodId`          |
 * | `multiple` | "Multiple"                 | `paymentAllocations[]` (≥2)|
 *
 * **The built-in labels live here and nowhere else in the app** (§1). The
 * stored value for Account stays `online` (ruling 1) — only the label changed,
 * so nothing that compares on `'online'` is renamed.
 *
 * Lock and deleted state are **never** read from a transaction row (§5.3):
 * they depend on the account's current premium status and would go stale in
 * the offline cache. They are always derived from the cached
 * `GET /payment-methods` list through `getMethodStatus` (§7.2).
 *
 * Pure: no React, no store, no `src/api/` import.
 */

export const BUILT_IN_PAYMENT_METHOD_LABELS = { cash: 'Cash', online: 'Account' };

export const MULTIPLE_PAYMENT_LABEL = 'Multiple';

/** Defensive label for a custom method whose name is not known on the device. */
export const UNKNOWN_CUSTOM_METHOD_LABEL = 'Custom method';

/** api-overview.md §16.2 — 1–30 characters after trim. */
export const PAYMENT_METHOD_NAME_MAX_LENGTH = 30;

/** §4.1 rule 3 — reserved case-insensitively; "Online"/"Multiple" are not. */
const RESERVED_PAYMENT_METHOD_NAMES = new Set(['cash', 'account']);

/**
 * @param {string | null | undefined} paymentMode
 * @returns {boolean}
 */
export function isBuiltInPaymentMode(paymentMode) {
  return paymentMode === 'cash' || paymentMode === 'online';
}

/**
 * The label a transaction's payment reads as: "Cash", "Account", the custom
 * method's current name, or "Multiple". An absent or unknown mode reads as
 * Cash — the value Add Expense sends when the Payment Mode setting is off, and
 * the same defensive default the Dashboard has always used (constitution §22).
 *
 * @param {{ paymentMode?: string | null, paymentMethodName?: string | null } | null | undefined} transaction
 * @returns {string}
 */
export function getPaymentLabel(transaction) {
  switch (transaction?.paymentMode) {
    case 'online':
      return BUILT_IN_PAYMENT_METHOD_LABELS.online;
    case 'custom':
      return transaction.paymentMethodName || UNKNOWN_CUSTOM_METHOD_LABEL;
    case 'multiple':
      return MULTIPLE_PAYMENT_LABEL;
    default:
      return BUILT_IN_PAYMENT_METHOD_LABELS.cash;
  }
}

/**
 * One allocation's label (§5.3's `PaymentAllocationResponse`).
 *
 * @param {{ paymentMode: string, paymentMethodName?: string | null }} allocation
 * @returns {string}
 */
export function getAllocationLabel(allocation) {
  if (isBuiltInPaymentMode(allocation?.paymentMode)) {
    return BUILT_IN_PAYMENT_METHOD_LABELS[allocation.paymentMode];
  }
  return allocation?.paymentMethodName || UNKNOWN_CUSTOM_METHOD_LABEL;
}

/**
 * A stable key for one method: `'cash'`, `'online'` or `'custom:{id}'` — the
 * key ADR 0029 §7.3 gives Dashboard rows, reused by the Add Expense picker so
 * both surfaces name a method the same way.
 *
 * @param {string} paymentMode `'cash' | 'online' | 'custom'`
 * @param {string | null | undefined} paymentMethodId
 * @returns {string}
 */
export function toMethodKey(paymentMode, paymentMethodId) {
  return paymentMode === 'custom' ? `custom:${paymentMethodId}` : paymentMode;
}

/**
 * The custom method ids the transaction currently references — §5.4's `S`.
 * `custom` -> its one id; `multiple` -> every custom allocation's id; anything
 * else -> none. The server allows exactly these to stay on the expense even
 * when they are locked or deleted, and the Add Expense edit form mirrors it.
 *
 * @param {object | null | undefined} transaction
 * @returns {string[]} Unique ids, in first-seen order.
 */
export function getReferencedMethodIds(transaction) {
  if (!transaction) {
    return [];
  }
  if (transaction.paymentMode === 'custom') {
    return transaction.paymentMethodId ? [transaction.paymentMethodId] : [];
  }
  if (transaction.paymentMode === 'multiple') {
    const ids = (transaction.paymentAllocations ?? [])
      .filter((allocation) => allocation.paymentMode === 'custom' && allocation.paymentMethodId)
      .map((allocation) => allocation.paymentMethodId);
    return [...new Set(ids)];
  }
  return [];
}

/**
 * `'available' | 'locked' | 'deleted'` for one custom method id (§7.1/§7.2).
 * Absent from the live list means deleted: `GET /payment-methods` returns live
 * rows only, and a non-owned id can never reach a row (composite FK, §2.2).
 *
 * **`paymentMethods === null` means "the list is not known yet"** (never
 * loaded, no cache) and answers `'available'`: claiming a method was deleted
 * because a request has not finished would be a false statement on screen.
 * Callers pass `null` until the store `hasLoaded`.
 *
 * @param {string} paymentMethodId
 * @param {Array<{ id: string, locked: boolean }> | null} paymentMethods
 * @returns {'available' | 'locked' | 'deleted'}
 */
export function getMethodStatus(paymentMethodId, paymentMethods) {
  if (!Array.isArray(paymentMethods)) {
    return 'available';
  }
  const method = paymentMethods.find((candidate) => candidate.id === paymentMethodId);
  if (!method) {
    return 'deleted';
  }
  return method.locked ? 'locked' : 'available';
}

/**
 * Sums decimal amounts in whole paise — never raw decimal addition, so
 * `33.33 + 66.67` compares equal to `100` (ADR 0029 ruling 6: paise-exact).
 * Non-finite entries count as 0.
 *
 * @param {Array<number | string>} amounts
 * @returns {number} Integer paise.
 */
export function sumPaise(amounts) {
  return amounts.reduce((total, amount) => {
    const value = Number(amount);
    return Number.isFinite(value) ? total + toPaise(value) : total;
  }, 0);
}

/**
 * Client-side mirror of §4.1's name rules, for inline form errors only. The
 * server is authoritative (it re-checks under its own lock and unique index);
 * this only saves a round trip for the obvious cases.
 *
 * @param {string} name Raw input.
 * @param {Array<{ id: string, name: string }>} paymentMethods The live list.
 * @param {string | null} [excludeId] The row being renamed.
 * @returns {{ name: string, error: string | null }} `name` is the trimmed value.
 */
export function validatePaymentMethodName(name, paymentMethods, excludeId = null) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed === '') {
    return { name: trimmed, error: 'Enter a name.' };
  }
  if (trimmed.length > PAYMENT_METHOD_NAME_MAX_LENGTH) {
    return {
      name: trimmed,
      error: `Use ${PAYMENT_METHOD_NAME_MAX_LENGTH} characters or fewer.`,
    };
  }
  const lowered = trimmed.toLowerCase();
  const isTaken =
    RESERVED_PAYMENT_METHOD_NAMES.has(lowered) ||
    (paymentMethods ?? []).some(
      (method) => method.id !== excludeId && method.name.toLowerCase() === lowered,
    );
  if (isTaken) {
    return { name: trimmed, error: 'You already have a payment method with this name.' };
  }
  return { name: trimmed, error: null };
}

/**
 * Applies a confirmed rename to one held `TransactionResponse` row — the row's
 * own `paymentMethodName` and every allocation's (§7.2). Returns the same
 * object when nothing references the method, so a list `map` over it keeps
 * every untouched row's identity (no needless re-render).
 *
 * @param {object} transaction
 * @param {string} paymentMethodId
 * @param {string} name
 * @returns {object}
 */
export function applyPaymentMethodRenameToTransaction(transaction, paymentMethodId, name) {
  let next = transaction;
  if (transaction.paymentMethodId === paymentMethodId && transaction.paymentMethodName !== name) {
    next = { ...next, paymentMethodName: name };
  }
  const allocations = transaction.paymentAllocations;
  if (
    Array.isArray(allocations) &&
    allocations.some(
      (allocation) =>
        allocation.paymentMethodId === paymentMethodId && allocation.paymentMethodName !== name,
    )
  ) {
    next = {
      ...next,
      paymentAllocations: allocations.map((allocation) =>
        allocation.paymentMethodId === paymentMethodId
          ? { ...allocation, paymentMethodName: name }
          : allocation,
      ),
    };
  }
  return next;
}
