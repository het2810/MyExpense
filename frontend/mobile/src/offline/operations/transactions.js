import { TRANSACTION_PATHS } from '../../api/config';
import {
  buildTransactionCreateRequest,
  buildTransactionUpdateRequest,
} from '../../utils/transactionRequests';
import { INCOME_CATEGORY_SNAPSHOT } from '../../utils/incomeCategorySnapshot';
import { buildOp } from './buildOp';
import { newId } from '../ids';

// docs/decisions/0029-custom-payment-methods.md §6.2 names this module as the
// migrator's home; it lives in its own file so outbox.js can import it without
// importing these builders (which import the outbox). See that file.
export { migrateOpV1ToV2 } from './transactionMigrations';

/**
 * Transaction op builders — ADR 0027 §3.2/§8.5. The request bodies come from
 * the same `utils/transactionRequests.js` builders the direct-call path uses,
 * plus the client-supplied `id` on create (§3.1).
 *
 * `preview` carries the display fields the overlay needs to render the row
 * before the server has answered (§8.8): the category snapshot resolved from
 * the cached category by the caller, and the label for notices.
 */

/** Server constant: `categoryTone` follows `type`, never the category (ADR 0018 §3.3). */
const EXPENSE_TONE = 'neutral';

/**
 * The five category snapshot fields a row renders from, as the server will
 * freeze them (§8.8: "snapshot fields resolved from the cached category;
 * income constants for income"). Display only — never sent (ADR 0018 §3.1).
 *
 * @param {object} values Intended values; for an expense, the caller passes
 *   the selected category's `categoryName`, `parentCategoryName`,
 *   `categoryIconName` and `categoryGlyph`.
 * @returns {object}
 */
export function buildTransactionSnapshot(values) {
  if (values.type === 'income') {
    return {
      categoryName: INCOME_CATEGORY_SNAPSHOT.category,
      parentCategoryName: null,
      categoryIconName: INCOME_CATEGORY_SNAPSHOT.iconName,
      categoryGlyph: INCOME_CATEGORY_SNAPSHOT.glyph,
      categoryTone: INCOME_CATEGORY_SNAPSHOT.tone,
    };
  }
  const name = values.categoryName || 'Misc';
  return {
    categoryName: name,
    parentCategoryName: values.parentCategoryName ?? null,
    categoryIconName: values.categoryIconName ?? null,
    categoryGlyph: values.categoryGlyph || name.charAt(0).toUpperCase(),
    categoryTone: EXPENSE_TONE,
  };
}

/**
 * The three `TransactionResponse` payment fields a row renders from (ADR 0029
 * §5.3/§7.6), for the overlay. Names come from the caller's intended values —
 * the form resolved them from the cached method list at enqueue — because a
 * request body never carries a name (names are server-resolved, §4.3).
 * Display only.
 *
 * @param {string | null | undefined} paymentMode The effective mode.
 * @param {{ paymentMethodId?: string | null, paymentMethodName?: string | null,
 *   paymentAllocations?: object[] | null }} source
 * @returns {{ paymentMethodId: string | null, paymentMethodName: string | null,
 *   paymentAllocations: object[] }}
 */
export function buildPaymentSnapshot(paymentMode, source) {
  return {
    paymentMethodId: paymentMode === 'custom' ? (source.paymentMethodId ?? null) : null,
    paymentMethodName: paymentMode === 'custom' ? (source.paymentMethodName ?? null) : null,
    paymentAllocations:
      paymentMode === 'multiple'
        ? (source.paymentAllocations ?? []).map((allocation) => ({
            paymentMode: allocation.paymentMode,
            paymentMethodId:
              allocation.paymentMode === 'custom' ? (allocation.paymentMethodId ?? null) : null,
            paymentMethodName:
              allocation.paymentMode === 'custom' ? (allocation.paymentMethodName ?? null) : null,
            amount: allocation.amount,
          }))
        : [],
  };
}

/**
 * Every custom method id a body references — ADR 0029 §7.6 adds them to
 * `referencedIds`. Methods are never queued (management is online-only, §6.1),
 * so no queued op can create one; listing them keeps the op's own record of
 * what it points at complete.
 *
 * @param {object} body
 * @returns {Array<string | undefined>}
 */
function getPaymentReferencedIds(body) {
  return [
    body.paymentMethodId,
    ...(body.paymentAllocations ?? []).map((allocation) => allocation.paymentMethodId),
  ];
}

/**
 * @param {{ values: object }} input
 * @returns {object} op
 */
export function buildTransactionCreateOp({ values }) {
  const id = newId();
  const body = { ...buildTransactionCreateRequest(values), id };
  const snapshot = {
    ...buildTransactionSnapshot(values),
    ...buildPaymentSnapshot(body.paymentMode, values),
    categoryId: body.categoryId ?? null,
    groupId: body.groupId ?? null,
    notes: body.notes ?? null,
    splitExpenseId: null,
    receiptPublicId: null,
    version: 0,
  };
  return buildOp({
    type: 'transaction.create',
    entityType: 'transaction',
    entityId: id,
    method: 'POST',
    path: TRANSACTION_PATHS.create,
    body,
    referencedIds: [body.categoryId, body.groupId, ...getPaymentReferencedIds(body)],
    affects: ['transactions'],
    preview: { label: body.title, row: { ...body, ...snapshot } },
  });
}

/**
 * @param {{ current: object, values: object }} input
 * @returns {{ op: object | null, hasChanges: boolean }}
 */
export function buildTransactionUpdateOp({ current, values }) {
  const { body, hasChanges } = buildTransactionUpdateRequest(current, values);
  if (!hasChanges) {
    return { op: null, hasChanges: false };
  }
  const typeOrCategoryChanged = 'type' in body || 'categoryId' in body;
  const snapshot = typeOrCategoryChanged
    ? buildTransactionSnapshot({ ...current, ...values })
    : {};
  // The payment fields are re-derived as a set whenever the body touches any
  // of them, so the overlay row never shows a mode with the previous mode's
  // method or allocations still attached (ADR 0029 §7.6).
  const paymentChanged =
    'paymentMode' in body || 'paymentMethodId' in body || 'paymentAllocations' in body;
  const effectivePaymentMode = body.paymentMode ?? current.paymentMode;
  const paymentSnapshot = paymentChanged
    ? {
        paymentMode: effectivePaymentMode,
        ...buildPaymentSnapshot(effectivePaymentMode, { ...current, ...values }),
      }
    : {};
  const op = buildOp({
    type: 'transaction.update',
    entityType: 'transaction',
    entityId: current.id,
    method: 'PATCH',
    path: TRANSACTION_PATHS.byId(current.id),
    body,
    referencedIds: [body.categoryId, body.groupId, ...getPaymentReferencedIds(body)],
    affects: ['transactions'],
    preview: {
      label: values.title ?? current.title,
      patch: { ...body, ...snapshot, ...paymentSnapshot },
    },
  });
  return { op, hasChanges: true };
}

/**
 * @param {{ id: string, title: string }} input
 * @returns {object} op
 */
export function buildTransactionDeleteOp({ id, title }) {
  return buildOp({
    type: 'transaction.delete',
    entityType: 'transaction',
    entityId: id,
    method: 'DELETE',
    path: TRANSACTION_PATHS.byId(id),
    affects: ['transactions'],
    preview: { label: title },
  });
}
