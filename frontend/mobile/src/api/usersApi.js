import { authorizedRequest } from './apiClient';
import { USER_PATHS } from './config';

/**
 * User & Settings (Domain 2) — one thin function per wired endpoint, exactly
 * the shape authApi.js established (docs/decisions/0016-frontend-api-integration.md
 * §3.4). Contract: docs/api/api-overview.md §2.1–§2.5.
 *
 * **Every call here goes through `apiClient.authorizedRequest`.** This is the
 * first module to use it: all five of these endpoints require
 * `Authorization: Bearer <accessToken>` (`api-overview.md` §2), unlike Domain
 * 1 where six of the seven wired endpoints were `permitAll` and `logout`
 * deliberately bypassed the interceptor (ADR 0016 §3.2/§6.4). Using it is
 * what gets the bearer attached, the single-flight refresh-on-401, the
 * stale-token comparison, and the forced logout on a terminal 401 — none of
 * which may be re-implemented or worked around here.
 *
 * These functions return the parsed response and throw `ApiError` on any
 * failure. They hold no state and touch no store: that is what lets React
 * Query wrap them as `queryFn`s/`mutationFn`s later without this layer
 * changing (ADR 0016 §10).
 *
 * Layer rule (ADR 0016 §1): may import `apiClient` and `config`. Never
 * React, never a store.
 *
 * **`PATCH /users/me` (§2.2 — profile update) is deliberately not exposed
 * here.** It is live on the backend, but nothing in the app can call it yet:
 * there is no profile-edit screen, and the Currency row is still badged and
 * destination-less, so `defaultCurrencyCode` must not be sent at all. ADR
 * 0016 §3.4's rule applies — an endpoint wrapper nothing can call is dead
 * code (constitution §3.5), and it lands with the screen that needs it
 * (profile editing / currency selection), where its `null`-clears-`phone`
 * semantics (`backend/README.md` §11.7) can be exercised rather than
 * guessed at.
 */

/**
 * `GET /api/v1/users/me` -> `200 UserProfileResponse`:
 * `{ id, email, phone, firstName, lastName, emailVerified, isPremium,
 *    defaultCurrencyCode, timeZone, createdAt }` (api-overview.md §2.1;
 *    `timeZone` since V26, `null` until the app first reports one).
 *
 * Note this is a different, richer shape than the `UserResponse` carried in
 * the stored session (`authentication-api.md`) — it adds `phone`,
 * `isPremium` and `defaultCurrencyCode` and drops `roles`. Neither is
 * reshaped client-side (constitution §15/§30).
 *
 * @returns {Promise<object>} UserProfileResponse
 */
export function getCurrentUser() {
  return authorizedRequest(USER_PATHS.me);
}

/**
 * `PATCH /api/v1/users/me` with `{ phone }` -> `200 UserProfileResponse`.
 * The number is required (ruling 2026-11-29): it can be changed, never
 * cleared. Claiming it also links friends' existing contacts with that number.
 * A number another account holds is `409 PHONE_ALREADY_EXISTS`.
 *
 * @param {string} phone E.164
 * @returns {Promise<object>} UserProfileResponse
 */
export function updatePhone(phone) {
  return authorizedRequest(USER_PATHS.me, {
    method: 'PATCH',
    body: { phone },
  });
}

/**
 * `POST /api/v1/users/me/email` with `{ email, currentPassword }` -> `200
 * AuthResponse` (ADR 0033 amendment 1). Every session is revoked (ruling
 * 2026-12-01: log out from all devices) and this device gets the fresh token
 * pair in the response. The new address starts unverified. Errors:
 * `403 CURRENT_PASSWORD_INCORRECT`, `409 EMAIL_ALREADY_EXISTS`,
 * `429 RATE_LIMIT_EXCEEDED`.
 *
 * @param {string} email trimmed; the server lowercases it
 * @param {string} currentPassword
 * @returns {Promise<object>} AuthResponse
 */
export function changeEmail(email, currentPassword) {
  return authorizedRequest(USER_PATHS.email, {
    method: 'POST',
    body: { email, currentPassword },
  });
}

/**
 * `PATCH /api/v1/users/me` with `{ timeZone }` -> `200 UserProfileResponse`.
 * Reports the device's IANA zone (V26) so the server stamps wall-clock values
 * it writes for this user — split share transactions — on the user's own
 * clock. Device metadata: the server records no activity for it. An id the
 * server does not recognize is `400 VALIDATION_ERROR`.
 *
 * @param {string} timeZone IANA id, e.g. 'Asia/Kolkata'
 * @returns {Promise<object>} UserProfileResponse
 */
export function updateTimeZone(timeZone) {
  return authorizedRequest(USER_PATHS.me, {
    method: 'PATCH',
    body: { timeZone },
  });
}

/**
 * `GET /api/v1/users/me/settings` -> `200 UserSettingsResponse`:
 * `{ overspendingAlertsEnabled, paymentModeEnabled, subcategoriesEnabled,
 * autoAddSplitSharesEnabled }` (api-overview.md §2.3; the last since
 * docs/decisions/0030-auto-add-split-shares-setting.md §1).
 *
 * Side-effect-free server-side: a brand-new account has no `user_settings`
 * row and the documented defaults are returned without one being written
 * (`backend/README.md` §11.5), so this may be called freely.
 *
 * @returns {Promise<object>} UserSettingsResponse
 */
export function getUserSettings() {
  return authorizedRequest(USER_PATHS.settings);
}

/**
 * `PATCH /api/v1/users/me/settings` -> `200 UserSettingsResponse` (updated).
 *
 * Partial update (api-overview.md §2.4): send only the field being changed.
 * The response always carries **every** field, so it — not the requested
 * value — is what callers should write into state.
 *
 * @param {{
 *   overspendingAlertsEnabled?: boolean,
 *   paymentModeEnabled?: boolean,
 *   subcategoriesEnabled?: boolean,
 *   autoAddSplitSharesEnabled?: boolean,
 * }} changes
 * @returns {Promise<object>} UserSettingsResponse
 */
export function updateUserSettings(changes) {
  return authorizedRequest(USER_PATHS.settings, {
    method: 'PATCH',
    body: changes,
  });
}

/**
 * `PATCH /api/v1/users/me/premium` -> `200 UserProfileResponse` (updated).
 *
 * `isPremium` is required: an empty body is `400 VALIDATION_ERROR` and must
 * never be read as "switch premium off" (`backend/README.md` §11.6), which
 * is why this takes an explicit target value rather than meaning "flip".
 *
 * A boolean stub with no billing provider behind it (api-overview.md §2.5).
 *
 * @param {boolean} isPremium
 * @returns {Promise<object>} UserProfileResponse
 */
export function updatePremium(isPremium) {
  return authorizedRequest(USER_PATHS.premium, {
    method: 'PATCH',
    body: { isPremium },
  });
}
