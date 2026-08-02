import { authorizedRequest } from './apiClient';
import { VERIFICATION_PATHS } from './config';

/**
 * Email/phone OTP verification — docs/api/api-overview.md §17,
 * docs/decisions/0033-email-and-phone-otp-verification.md.
 *
 * Provider-agnostic by design: the server decides how a code is delivered
 * (mock log today, MSG91 later), so nothing here changes when it does.
 *
 * Layer rule (ADR 0016 §1): may import `apiClient` and `config`. Never React,
 * never a store. Online-only: these calls are never queued offline.
 */

/**
 * `POST /verification/{channel}/send` -> `200 OtpChallengeResponse`:
 * `{ channel, destination (masked), expiresAt, resendAvailableAt,
 *    expiresInSeconds, resendAvailableInSeconds, codeLength, maxAttempts }`.
 * The code goes to the email/phone already on the account.
 *
 * @param {'email' | 'phone'} channel
 * @returns {Promise<object>}
 */
export function sendVerificationCode(channel) {
  return authorizedRequest(VERIFICATION_PATHS.send(channel), { method: 'POST' });
}

/**
 * `POST /verification/{channel}/verify` with `{ code }` -> `200
 * UserProfileResponse` with the channel's verified flag now true.
 *
 * @param {'email' | 'phone'} channel
 * @param {string} code 6 digits
 * @returns {Promise<object>} UserProfileResponse
 */
export function verifyCode(channel, code) {
  return authorizedRequest(VERIFICATION_PATHS.verify(channel), {
    method: 'POST',
    body: { code },
  });
}
