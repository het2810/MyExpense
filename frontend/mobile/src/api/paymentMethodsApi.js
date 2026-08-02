import { authorizedRequest } from './apiClient';
import { PAYMENT_METHOD_PATHS } from './config';

/**
 * Payment methods — one thin function per endpoint, the shape every other
 * `src/api/*` module follows (docs/decisions/0016-frontend-api-integration.md
 * §3.4). Contract: docs/api/api-overview.md §16,
 * docs/decisions/0029-custom-payment-methods.md §5.1.
 *
 * All four are **online-only** (ADR 0029 §6.1): they are never queued, carry
 * none of the §15 write headers, and write no change-log row. The store
 * refuses them offline before they get here.
 *
 * Every call goes through `apiClient.authorizedRequest` (bearer + refresh on
 * 401). These functions return the parsed response and throw `ApiError` on any
 * failure; they hold no state and touch no store.
 *
 * Layer rule (ADR 0016 §1): may import `apiClient` and `config`. Never React,
 * never a store.
 */

/**
 * `GET /api/v1/payment-methods` -> `200 PaymentMethodListResponse`:
 * `{ paymentMethods: PaymentMethodResponse[], customMethodLimit: number | null,
 *    canCreate: boolean }`. Live custom methods only, ordered `createdAt` then
 * `id`; each `{ id, name, locked, createdAt, updatedAt }`. `locked` is derived
 * server-side per response; `canCreate` is server-derived so the client never
 * re-implements the free limit.
 *
 * @returns {Promise<object>}
 */
export function listPaymentMethods() {
  return authorizedRequest(PAYMENT_METHOD_PATHS.list);
}

/**
 * `POST /api/v1/payment-methods` -> `201 PaymentMethodResponse`.
 *
 * Errors: `400 VALIDATION_ERROR`, `403 PAYMENT_METHOD_LIMIT_REACHED`,
 * `409 PAYMENT_METHOD_NAME_ALREADY_EXISTS`.
 *
 * @param {string} name Trimmed server-side; 1–30 characters.
 * @returns {Promise<object>}
 */
export function createPaymentMethod(name) {
  return authorizedRequest(PAYMENT_METHOD_PATHS.create, {
    method: 'POST',
    body: { name },
  });
}

/**
 * `PATCH /api/v1/payment-methods/{id}` -> `200 PaymentMethodResponse`. The new
 * name shows on every past transaction using the method (resolved at read
 * time, ADR 0029 §4.3) — the store patches its held rows to match.
 *
 * Errors: `400 VALIDATION_ERROR`, `404 PAYMENT_METHOD_NOT_FOUND`,
 * `409 PAYMENT_METHOD_NAME_ALREADY_EXISTS`.
 *
 * @param {string} id
 * @param {string} name
 * @returns {Promise<object>}
 */
export function renamePaymentMethod(id, name) {
  return authorizedRequest(PAYMENT_METHOD_PATHS.byId(id), {
    method: 'PATCH',
    body: { name },
  });
}

/**
 * `DELETE /api/v1/payment-methods/{id}` -> `204`. Soft delete; past
 * transactions keep the method and its name. A second delete is
 * `404 PAYMENT_METHOD_NOT_FOUND`.
 *
 * @param {string} id
 * @returns {Promise<null>}
 */
/**
 * `POST /payment-methods/{id}/unlock` (ADR 0029 amendment 2) — a free user over
 * the limit keeps this one method usable; the others stay locked. Final while
 * free: a second unlock is `409 PAYMENT_METHOD_UNLOCK_ALREADY_USED`.
 * @param {string} id
 */
export function unlockPaymentMethod(id) {
  return authorizedRequest(PAYMENT_METHOD_PATHS.unlock(id), { method: 'POST' });
}

export function deletePaymentMethod(id) {
  return authorizedRequest(PAYMENT_METHOD_PATHS.byId(id), { method: 'DELETE' });
}
