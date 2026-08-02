/**
 * Outbox migrator v1 -> v2 for queued transaction ops —
 * docs/decisions/0029-custom-payment-methods.md §6.2.
 *
 * ADR 0029 removed `paymentMode: 'both'` and the `cashAmount`/`onlineAmount`
 * pair from the contract (a body carrying either key is now a `400`). An op
 * queued by the previous build can still carry them, and the outbox is never
 * disposable (constitution §14), so every such op is rewritten in place, once,
 * when the outbox loads:
 *
 * - both portions `> 0` -> `paymentMode: 'multiple'` and
 *   `paymentAllocations: [{ cash }, { online }]`;
 * - cash portion `0` -> `'online'`; online portion `0` -> `'cash'`;
 * - `cashAmount` and `onlineAmount` are deleted;
 * - the same mapping is applied to `preview.row` (create) and
 *   `preview.patch` (update), which the overlay renders.
 *
 * "Carries `'both'`" means `paymentMode === 'both'` **or** a non-null
 * `cashAmount`/`onlineAmount`: the old update builder sent the two portions
 * without `paymentMode` when the mode stayed `'both'`. The result always names
 * `paymentMode` explicitly, which is correct whichever way the server's own
 * V20 migration mapped the stored row.
 *
 * The same `opId` (= `Idempotency-Key`) is kept, so replay semantics are
 * unchanged. Every other op passes through with only `v` changed.
 *
 * Its own module, re-exported from `operations/transactions.js` (where the ADR
 * names it), so `outbox.js` can import it without importing the op builders —
 * which import the outbox themselves. Pure; imports nothing.
 */

const MIGRATED_OP_TYPES = new Set(['transaction.create', 'transaction.update']);

/**
 * @param {object | null | undefined} fields
 * @returns {boolean}
 */
function carriesBoth(fields) {
  return Boolean(
    fields &&
      (fields.paymentMode === 'both' || fields.cashAmount != null || fields.onlineAmount != null),
  );
}

/**
 * @param {object | null | undefined} fields
 * @returns {boolean}
 */
function hasLegacyKeys(fields) {
  return Boolean(fields && ('cashAmount' in fields || 'onlineAmount' in fields));
}

/**
 * Rewrites one body/row/patch object. Returns the input unchanged when it has
 * nothing legacy in it.
 *
 * @param {object} fields
 * @param {{ isRow: boolean }} options `isRow` adds the response-shape keys a
 *   preview row renders from (`paymentMethodId`, `paymentMethodName`, and
 *   allocation names), so the overlay row matches `TransactionResponse`.
 * @returns {object}
 */
function migrateFields(fields, { isRow }) {
  if (!fields || typeof fields !== 'object' || (!carriesBoth(fields) && !hasLegacyKeys(fields))) {
    return fields;
  }
  const next = { ...fields };
  delete next.cashAmount;
  delete next.onlineAmount;

  if (carriesBoth(fields)) {
    const cash = Number(fields.cashAmount ?? 0);
    const online = Number(fields.onlineAmount ?? 0);
    if (cash > 0 && online > 0) {
      next.paymentMode = 'multiple';
      next.paymentAllocations = isRow
        ? [
            { paymentMode: 'cash', paymentMethodId: null, paymentMethodName: null, amount: cash },
            { paymentMode: 'online', paymentMethodId: null, paymentMethodName: null, amount: online },
          ]
        : [
            { paymentMode: 'cash', amount: cash },
            { paymentMode: 'online', amount: online },
          ];
    } else {
      next.paymentMode = cash > 0 ? 'cash' : 'online';
      if (isRow) {
        next.paymentAllocations = [];
      }
    }
  } else if (isRow && !Array.isArray(next.paymentAllocations)) {
    next.paymentAllocations = [];
  }

  if (isRow) {
    next.paymentMethodId = null;
    next.paymentMethodName = null;
  }
  return next;
}

/**
 * @param {object} op A v1 outbox op.
 * @returns {object} The same op at v2.
 */
export function migrateOpV1ToV2(op) {
  if (!MIGRATED_OP_TYPES.has(op.type)) {
    return { ...op, v: 2 };
  }
  const next = { ...op, v: 2 };
  if (op.body) {
    next.body = migrateFields(op.body, { isRow: false });
  }
  if (op.preview) {
    next.preview = { ...op.preview };
    if (op.preview.row) {
      next.preview.row = migrateFields(op.preview.row, { isRow: true });
    }
    if (op.preview.patch) {
      // A patch is spread over a held row, so it gets the row-shape keys only
      // when it actually changes the payment (`carriesBoth`); otherwise only
      // the dead keys go.
      next.preview.patch = migrateFields(op.preview.patch, {
        isRow: carriesBoth(op.preview.patch),
      });
    }
  }
  return next;
}
